import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { THEMES, makeEnv, type Env } from '../engine/core'
import { buildSegments, type Script } from '../engine/layout'
import { buildScript } from '../engine/script'
import { planAndBuildAudio, ttsOne } from '../engine/audio'
import {
  applyPlan,
  buildPlanFile,
  renderChunk,
  totalFramesFor,
  type PlanFile,
  type RenderState,
} from '../engine/renderer'
import { runFfmpeg } from '../engine/ffmpeg'
import {
  acquireStepLock,
  cleanOldJobs,
  isCancelRequested,
  jobDir,
  newJobId,
  readJobJson,
  readState,
  releaseStepLock,
  writeJobJson,
  writeState,
  type JobReport,
  type JobState,
} from './store'

const STEP_BUDGET_MS = 35_000

export class JobError extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}

function mergeWarnings(state: JobState, warnings: string[]) {
  const set = new Set(state.warnings ?? [])
  for (const w of warnings) set.add(w)
  state.warnings = Array.from(set)
}

// Checkpoints must never revive a job the user cancelled while a step was running.
async function saveProgress(id: string, state: JobState) {
  if (isCancelRequested(id)) {
    state.cancelRequested = true
    state.status = 'cancelled'
    state.message = 'Cancelled'
  }
  await writeState(id, state)
}

function envFor(id: string, script: Script): Env {
  return makeEnv({
    aspect: script.aspect,
    quality: script.quality,
    dir: jobDir(id),
    theme: THEMES[script.theme] ?? THEMES.whiteboard,
  })
}

export async function createJob(project: Record<string, unknown>, form: FormData): Promise<JobState> {
  await cleanOldJobs()
  const id = newJobId()
  const dir = jobDir(id)
  await fsp.mkdir(dir, { recursive: true })
  let script: Script
  try {
    script = await buildScript(project, form, dir)
  } catch (err) {
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => undefined)
    throw new JobError((err as Error).message)
  }
  await writeJobJson(id, 'script.json', script)
  const now = Date.now()
  const state: JobState = {
    id,
    status: 'queued',
    stage: 'tts',
    progress: 0,
    message: 'Waiting to start',
    log: '',
    warnings: [],
    created: now,
    updated: now,
    started: null,
    elapsed: null,
    title: script.banner || 'Untitled video',
    story_mode: script.story_mode,
    noVoice: !!project.noVoice,
    version: 0,
    cancelRequested: false,
  }
  await writeState(id, state, false)
  return state
}

async function runTts(id: string, state: JobState, script: Script, e: Env, startedAt: number) {
  const dir = jobDir(id)
  const segs = await buildSegments(e, script, e.theme)
  mergeWarnings(state, e.warnings)
  if (state.noVoice) {
    state.stage = 'audio'
    state.progress = 22
    state.message = 'Preparing audio'
    return
  }
  const need = segs
    .map((sg, i) => ({ say: sg.say, file: path.join(dir, `s${i}.mp3`) }))
    .filter((x) => x.say.trim().length > 0)
  if (!need.length) {
    state.stage = 'audio'
    state.progress = 22
    state.message = 'Preparing audio'
    return
  }
  const have = () => need.filter((x) => fs.existsSync(x.file)).length
  for (const item of need) {
    if (fs.existsSync(item.file)) continue
    if (isCancelRequested(id, state)) {
      state.status = 'cancelled'
      state.message = 'Cancelled'
      return
    }
    if (Date.now() - startedAt > STEP_BUDGET_MS * 0.72) {
      const h = have()
      state.status = 'running'
      state.progress = 4 + (18 * h) / need.length
      state.message = `Recording the voice (${h}/${need.length})`
      return
    }
    await ttsOne(item.say, script.voice, script.rate, script.pitch, item.file)
    const h = have()
    state.progress = 4 + (18 * h) / need.length
    state.message = `Recording the voice (${h}/${need.length})`
    await saveProgress(id, state)
    if (state.status === 'cancelled') return
  }
  if (have() === need.length) {
    state.stage = 'audio'
    state.progress = 22
    state.message = 'Preparing audio'
  }
}

async function runAudio(id: string, state: JobState, script: Script, e: Env) {
  const dir = jobDir(id)
  const segs = await buildSegments(e, script, e.theme)
  mergeWarnings(state, e.warnings)
  if (isCancelRequested(id, state)) {
    state.status = 'cancelled'
    state.message = 'Cancelled'
    return
  }
  state.progress = 22
  state.message = 'Preparing audio'
  await saveProgress(id, state)
  if (state.status === 'cancelled') return
  const result = await planAndBuildAudio(segs, script, dir, state.noVoice)
  const plan: PlanFile = buildPlanFile(
    segs,
    result.total,
    result.captions,
    result.sfx,
    path.basename(result.audioPath),
    e,
    [...e.warnings],
  )
  await writeJobJson(id, 'plan.json', plan)
  const renderState: RenderState = {
    segIndex: 0,
    frameIndex: 0,
    chunkSeq: 0,
    hp: null,
    capI: 0,
    thumbDone: false,
    framesDone: 0,
    totalFrames: totalFramesFor(segs),
  }
  await writeJobJson(id, 'render_state.json', renderState)
  mergeWarnings(state, e.warnings)
  state.stage = 'render'
  state.progress = 24
  state.message = state.story_mode ? `Rendering scene 1 of ${segs.length}` : `Drawing board 1 of ${segs.length}`
}

async function runRender(id: string, state: JobState, script: Script, e: Env, startedAt: number) {
  const dir = jobDir(id)
  const segs = await buildSegments(e, script, e.theme)
  mergeWarnings(state, e.warnings)
  const plan = await readJobJson<PlanFile>(id, 'plan.json')
  if (!plan || plan.segments.length !== segs.length) {
    throw new Error('The saved plan no longer matches the scenes. Start a new render.')
  }
  applyPlan(segs, plan)
  const saved = await readJobJson<RenderState>(id, 'render_state.json')
  const renderStarted = Date.now()
  const budget = Math.max(4000, STEP_BUDGET_MS - (renderStarted - startedAt) - 4000)
  const result = await renderChunk({
    e,
    th: e.theme,
    script,
    segs,
    plan,
    state: saved,
    dir,
    budgetMs: budget,
    startedAt: renderStarted,
    shouldCancel: () => isCancelRequested(id),
  })
  mergeWarnings(state, e.warnings)
  if (isCancelRequested(id)) {
    state.status = 'cancelled'
    state.message = 'Cancelled'
    return
  }
  await writeJobJson(id, 'render_state.json', result.state)
  const total = Math.max(1, result.state.totalFrames)
  state.progress = Math.min(98, 24 + (74 * result.state.framesDone) / total)
  if (result.finished) {
    state.stage = 'finalize'
    state.progress = 98
    state.message = 'Finishing the video'
  } else {
    const si = Math.min(result.state.segIndex + 1, segs.length)
    const stageName = state.story_mode ? 'Rendering scene' : 'Drawing board'
    state.message = `${stageName} ${si} of ${segs.length}`
  }
}

function srtTime(t: number) {
  const ms = Math.round(t * 1000)
  const h = Math.floor(ms / 3600000)
  const m = Math.floor(ms / 60000) % 60
  const s = Math.floor(ms / 1000) % 60
  const rest = ms % 1000
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(rest).padStart(3, '0')}`
}

function stamp(t: number) {
  const pad = (v: number) => String(v).padStart(2, '0')
  return t < 3600 ? `${Math.floor(t / 60)}:${pad(t % 60)}` : `${Math.floor(t / 3600)}:${pad(Math.floor(t / 60) % 60)}:${pad(t % 60)}`
}

async function runFinalize(id: string, state: JobState, script: Script, e: Env) {
  const dir = jobDir(id)
  const plan = await readJobJson<PlanFile>(id, 'plan.json')
  const segs = await buildSegments(e, script, e.theme)
  applyPlan(segs, plan)
  const chunksDir = path.join(dir, 'chunks')
  let chunkFiles: string[] = []
  try {
    chunkFiles = (await fsp.readdir(chunksDir)).filter((f) => /^chunk-\d+\.mp4$/.test(f)).sort()
  } catch {
    chunkFiles = []
  }
  if (!chunkFiles.length) throw new Error('No video chunks were rendered. Start a new render.')
  const listPath = path.join(dir, 'chunks.txt')
  await fsp.writeFile(
    listPath,
    chunkFiles.map((f) => `file '${path.join(chunksDir, f).replace(/\\/g, '/')}'\n`).join(''),
    'utf8',
  )
  const audioPath = path.join(dir, plan.audio)
  if (!fs.existsSync(audioPath)) throw new Error('The audio track is missing. Start a new render.')
  const out = path.join(dir, 'out.mp4')
  await runFfmpeg(
    [
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      listPath,
      '-i',
      audioPath,
      '-map',
      '0:v:0',
      '-map',
      '1:a:0',
      '-c:v',
      'copy',
      '-c:a',
      'aac',
      '-b:a',
      '160k',
      '-ac',
      '2',
      '-movflags',
      '+faststart',
      '-shortest',
      out,
    ],
    600_000,
  )
  if (!fs.existsSync(out)) throw new Error('ffmpeg did not produce the final video')

  const srt = plan.captions
    .map(([s, end, text], i) => `${i + 1}\n${srtTime(s)} --> ${srtTime(end)}\n${text}\n`)
    .join('\n')
  const srtPath = path.join(dir, 'out.srt')
  if (plan.captions.length) await fsp.writeFile(srtPath, `${srt}\n`, 'utf8')

  const chapters: JobReport['chapters'] = []
  const seen = new Set<number>()
  for (const sg of segs) {
    if (seen.has(sg.scene_index)) continue
    seen.add(sg.scene_index)
    const t = Math.trunc(sg.start ?? 0)
    chapters.push({ t, label: sg.label, stamp: stamp(t) })
  }
  const warnList = Array.from(new Set([...(state.warnings ?? []), ...(plan.warnings ?? [])]))
  if (chapters.length < 3) {
    warnList.push('YouTube needs at least 3 chapters for timestamps to show. Add more scenes or titles.')
  } else if (
    chapters.some((c, i) => i < chapters.length - 1 && chapters[i + 1].t - c.t < 10) ||
    plan.total - chapters[chapters.length - 1].t < 10
  ) {
    warnList.push('Some chapters are shorter than 10 seconds; YouTube may ignore the timestamps.')
  }
  const report: JobReport = {
    duration: Math.round(plan.total * 100) / 100,
    warnings: warnList,
    chapters,
    boards: segs.length,
    width: plan.width,
    height: plan.height,
  }
  const files: string[] = ['video']
  if (fs.existsSync(srtPath)) files.push('srt')
  if (fs.existsSync(path.join(dir, 'out_thumb.jpg'))) files.push('thumb')
  state.status = 'done'
  state.stage = 'done'
  state.progress = 100
  state.message = 'Done'
  state.report = report
  state.files = files
  state.warnings = warnList
  state.elapsed = state.started ? Math.round((Date.now() - state.started) / 100) / 10 : 0
  await fsp.rm(path.join(dir, 'frames'), { recursive: true, force: true }).catch(() => undefined)
  await fsp.rm(chunksDir, { recursive: true, force: true }).catch(() => undefined)
}

export async function stepJob(id: string, fromVersion?: number): Promise<JobState> {
  if (!acquireStepLock(id)) {
    throw new JobError('A render step is already running for this job.', 409)
  }
  try {
    return await stepJobLocked(id, fromVersion)
  } finally {
    releaseStepLock(id)
  }
}

async function stepJobLocked(id: string, fromVersion?: number): Promise<JobState> {
  const state = await readState(id)
  if (!state) throw new JobError('Unknown job (it may have expired or the server restarted)', 404)
  if (state.status === 'done' || state.status === 'cancelled') return state
  if (fromVersion !== undefined && fromVersion !== state.version) return state
  if (isCancelRequested(id, state)) {
    state.status = 'cancelled'
    state.message = 'Cancelled'
    await writeState(id, state)
    return state
  }
  const script = await readJobJson<Script>(id, 'script.json')
  const e = envFor(id, script)
  const startedAt = Date.now()
  state.status = 'running'
  if (!state.started) state.started = startedAt
  state.log = ''
  let cancelled = false
  try {
    let guard = 0
    while (guard++ < 6) {
      const stageBefore = state.stage
      if (stageBefore === 'tts') await runTts(id, state, script, e, startedAt)
      else if (stageBefore === 'audio') await runAudio(id, state, script, e)
      else if (stageBefore === 'render') await runRender(id, state, script, e, startedAt)
      else if (stageBefore === 'finalize') {
        await runFinalize(id, state, script, e)
        break
      } else break
      if (isCancelRequested(id, state)) {
        cancelled = true
        break
      }
      if (state.stage === stageBefore) break
      if (state.stage === 'done') break
      if (Date.now() - startedAt > STEP_BUDGET_MS - 6000) break
    }
  } catch (err) {
    if (isCancelRequested(id)) {
      state.cancelRequested = true
      state.status = 'cancelled'
      state.message = 'Cancelled'
      await writeState(id, state)
      return state
    }
    const message = err instanceof Error ? err.message : String(err)
    state.status = 'error'
    state.message = message
    state.log = (err instanceof Error && err.stack ? err.stack : message).split('\n').slice(0, 25).join('\n')
    await writeState(id, state)
    return state
  }
  if (state.stage === 'done') {
    await writeState(id, state)
    return state
  }
  if (cancelled || isCancelRequested(id)) {
    state.cancelRequested = true
    state.status = 'cancelled'
    state.message = 'Cancelled'
    await writeState(id, state)
    return state
  }
  mergeWarnings(state, e.warnings)
  await writeState(id, state)
  return state
}
