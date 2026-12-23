import crypto from 'node:crypto'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

export const JOBS_ROOT = path.join(os.tmpdir(), 'whiteboard-studio-jobs')
const JOB_TTL_MS = 24 * 3600 * 1000

export type JobStatusName = 'queued' | 'running' | 'done' | 'error' | 'cancelled'
export type JobStage = 'tts' | 'audio' | 'render' | 'finalize' | 'done'

export interface Chapter {
  t: number
  label: string
  stamp: string
}

export interface JobReport {
  duration: number
  warnings: string[]
  chapters: Chapter[]
  boards: number
  width: number
  height: number
}

export interface JobState {
  id: string
  status: JobStatusName
  stage: JobStage
  progress: number
  message: string
  log: string
  warnings: string[]
  created: number
  updated: number
  started: number | null
  elapsed: number | null
  title: string
  story_mode: boolean
  noVoice: boolean
  version: number
  cancelRequested: boolean
  files?: string[]
  report?: JobReport
}

export interface PublicJob {
  id: string
  status: JobStatusName
  stage: JobStage
  progress: number
  message: string
  log: string
  warnings: string[]
  title: string
  elapsed?: number
  files?: string[]
  report?: JobReport
  version: number
  hasMore: boolean
  created: number
  updated: number
}

export function isValidJobId(id: string) {
  return /^[a-f0-9]{12}$/.test(id)
}

export function newJobId() {
  return crypto.randomBytes(6).toString('hex')
}

export function jobDir(id: string) {
  return path.join(JOBS_ROOT, id)
}

export function ensureRoot() {
  fs.mkdirSync(JOBS_ROOT, { recursive: true })
}

function statePath(id: string) {
  return path.join(jobDir(id), 'state.json')
}

export function cancelFlagPath(id: string) {
  return path.join(jobDir(id), 'cancel')
}

function stepLockPath(id: string) {
  return path.join(jobDir(id), 'step.lock')
}

const STEP_LOCK_TTL_MS = 120_000

// Only one execution may advance a job at a time. A lock left behind by a
// killed function goes stale and can be taken over by the next execution.
export function acquireStepLock(id: string): boolean {
  const file = stepLockPath(id)
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, 'wx')
      fs.writeSync(fd, String(Date.now()))
      fs.closeSync(fd)
      return true
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'EEXIST') return true
      try {
        const st = fs.statSync(file)
        if (Date.now() - st.mtimeMs > STEP_LOCK_TTL_MS) {
          fs.unlinkSync(file)
          continue
        }
      } catch {
        continue
      }
      return false
    }
  }
  return false
}

export function releaseStepLock(id: string) {
  try {
    fs.unlinkSync(stepLockPath(id))
  } catch {
    // Already released or the job folder was cleaned up.
  }
}

export function isCancelRequested(id: string, state?: JobState | null) {
  if (state?.cancelRequested) return true
  try {
    return fs.existsSync(cancelFlagPath(id))
  } catch {
    return false
  }
}

export async function requestCancel(id: string, state: JobState | null): Promise<JobState | null> {
  if (!state) return null
  if (state.status === 'done') return state
  try {
    fs.writeFileSync(cancelFlagPath(id), '1')
  } catch {
    // Job folder missing; state update below still reports cancellation.
  }
  state.cancelRequested = true
  state.status = 'cancelled'
  state.message = 'Cancelled'
  await writeState(id, state, false)
  return state
}

export async function writeState(id: string, state: JobState, bump = true) {
  ensureRoot()
  state.updated = Date.now()
  if (bump) state.version = (state.version ?? 0) + 1
  const file = statePath(id)
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`
  await fsp.writeFile(tmp, JSON.stringify(state, null, 2), 'utf8')
  await fsp.rename(tmp, file)
}

export async function readState(id: string): Promise<JobState | null> {
  try {
    const raw = await fsp.readFile(statePath(id), 'utf8')
    return JSON.parse(raw) as JobState
  } catch {
    return null
  }
}

export async function writeJobJson(id: string, name: string, value: unknown) {
  await fsp.writeFile(path.join(jobDir(id), name), JSON.stringify(value, null, 2), 'utf8')
}

export async function readJobJson<T>(id: string, name: string): Promise<T> {
  const raw = await fsp.readFile(path.join(jobDir(id), name), 'utf8')
  return JSON.parse(raw) as T
}

export function publicJob(state: JobState): PublicJob {
  const terminal = state.status === 'done' || state.status === 'cancelled'
  return {
    id: state.id,
    status: state.status,
    stage: state.stage,
    progress: state.progress,
    message: state.message,
    log: state.log,
    warnings: state.warnings ?? [],
    title: state.title,
    elapsed: state.elapsed ?? undefined,
    files: state.files,
    report: state.report,
    version: state.version,
    hasMore: !terminal,
    created: state.created,
    updated: state.updated,
  }
}

export async function cleanOldJobs() {
  ensureRoot()
  const now = Date.now()
  let entries: fs.Dirent[] = []
  try {
    entries = await fsp.readdir(JOBS_ROOT, { withFileTypes: true })
  } catch {
    return
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) continue
    const full = path.join(JOBS_ROOT, entry.name)
    try {
      const st = await fsp.stat(full)
      if (now - st.mtimeMs > JOB_TTL_MS) await fsp.rm(full, { recursive: true, force: true })
    } catch {
      // Another cleanup or request may have removed it.
    }
  }
}
