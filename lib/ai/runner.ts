import fsp from 'node:fs/promises'
import path from 'node:path'
import {
  AiError,
  imageModel,
  requireProvider,
  requireTextProvider,
  textModelFor,
} from './config'
import { generateSceneImage, parseImageRequest } from './image'
import {
  acquireAiStepLock,
  aiJobFilesDir,
  cleanOldAiJobs,
  clearAiCancelFlag,
  isAiCancelRequested,
  newAiItemId,
  newAiJobId,
  readAiJob,
  releaseAiStepLock,
  requestAiCancel,
  writeAiJob,
} from './store'
import { generateOutline, parseScriptInput, scriptTargets, writeScene, type ScriptInput } from './text'
import {
  IMAGE_PROVIDER,
  type AiAspect,
  type AiImageItem,
  type AiImageJob,
  type AiJob,
  type AiProvider,
  type AiScriptJob,
  type AiScriptOutline,
  type AiScriptScene,
  type PublicAiJob,
} from './types'

// Keep each serverless step well under the route's 60 second limit. The client
// automatically calls the next step, and a timed-out step can be resumed with Continue.
const STEP_BUDGET_MS = 30_000
const STEP_RESERVE_MS = 8_000
const MAX_IMAGE_ITEMS = 60
const ASPECTS: AiAspect[] = ['16:9', '9:16', '1:1']
const ITEM_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/

export function publicAiJob(job: AiJob): PublicAiJob {
  const hasMore = job.status === 'queued' || job.status === 'running' || job.status === 'error'
  return { ...job, hasMore }
}

function doneCount(job: AiImageJob) {
  return job.items.filter((item) => item.status === 'done').length
}

function textModelRequired(provider: AiProvider) {
  requireTextProvider(provider)
  return textModelFor(provider)
}

function imageModelRequired() {
  requireProvider(IMAGE_PROVIDER)
  return imageModel()
}

function clearCurrent(job: AiJob) {
  if (job.kind === 'script') job.currentScene = null
  else job.currentItem = null
}

export async function createScriptJob(raw: unknown): Promise<PublicAiJob> {
  await cleanOldAiJobs()
  const input = parseScriptInput(raw)
  const model = textModelRequired(input.provider)
  const { targetWords, sceneCount } = scriptTargets(input.durationMinutes)
  const id = newAiJobId()
  const now = Date.now()
  const job: AiScriptJob = {
    id,
    kind: 'script',
    status: 'queued',
    provider: input.provider,
    model,
    progress: 0,
    message: 'Waiting to start the script',
    error: '',
    version: 0,
    created: now,
    updated: now,
    input: {
      title: input.title,
      description: input.description,
      durationMinutes: input.durationMinutes,
      language: input.language,
      voice: input.voice,
    },
    sceneCount,
    targetWords,
    outline: null,
    scenes: [],
    completed: 0,
    currentScene: null,
  }
  await writeAiJob(job, false)
  return publicAiJob(job)
}

export async function createImageJob(raw: unknown): Promise<PublicAiJob> {
  await cleanOldAiJobs()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new AiError('Check the image generation request.', 400, 'bad_request')
  }
  const body = raw as Record<string, unknown>
  const provider = IMAGE_PROVIDER
  const model = imageModelRequired()
  const aspect: AiAspect =
    typeof body.aspect === 'string' && (ASPECTS as string[]).includes(body.aspect) ? (body.aspect as AiAspect) : '16:9'
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > MAX_IMAGE_ITEMS) {
    throw new AiError(`Choose between 1 and ${MAX_IMAGE_ITEMS} scenes to generate.`, 400, 'bad_request')
  }
  const seen = new Set<string>()
  const items: AiImageItem[] = []
  for (const entry of body.items) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
      throw new AiError('Check the scene image request.', 400, 'bad_request')
    }
    const item = entry as Record<string, unknown>
    const id = typeof item.id === 'string' ? item.id : ''
    if (!ITEM_ID_PATTERN.test(id)) throw new AiError('Invalid scene id for image generation.', 400, 'bad_request')
    if (seen.has(id)) throw new AiError('Each scene can only appear once in an image batch.', 400, 'bad_request')
    seen.add(id)
    const prompt = typeof item.prompt === 'string' ? item.prompt.trim() : ''
    if (!prompt) throw new AiError('Every selected scene needs an image prompt.', 400, 'bad_request')
    if (prompt.length > 2000) throw new AiError("Image prompts are limited to 2000 characters (FLUX.1 schnell's maximum).", 400, 'bad_request')
    const title = typeof item.title === 'string' && item.title.trim() ? item.title.trim().slice(0, 80) : 'Scene'
    parseImageRequest({ prompt, aspect })
    items.push({ id, title, prompt, status: 'pending' })
  }
  const id = newAiJobId()
  const now = Date.now()
  const job: AiImageJob = {
    id,
    kind: 'images',
    status: 'queued',
    provider,
    model,
    progress: 0,
    message: 'Waiting to start the images',
    error: '',
    version: 0,
    created: now,
    updated: now,
    aspect,
    items,
    currentItem: null,
  }
  await writeAiJob(job, false)
  return publicAiJob(job)
}

async function stepScriptJob(job: AiScriptJob, startedAt: number, id: string) {
  const input: ScriptInput = { ...job.input, provider: job.provider }
  if (!job.outline) {
    job.message = `Planning ${job.sceneCount} scenes`
    const outline = await generateOutline(input, job.sceneCount)
    if (isAiCancelRequested(id)) return
    job.outline = outline
    job.progress = 4
    job.message = `Writing scene 1 of ${job.sceneCount}`
    await writeAiJob(job)
  }
  const outline = job.outline as AiScriptOutline

  while (job.scenes.length < job.sceneCount) {
    if (isAiCancelRequested(id)) return
    if (Date.now() - startedAt > STEP_BUDGET_MS - STEP_RESERVE_MS) {
      job.status = 'running'
      job.message = job.scenes.length
        ? `Paused after scene ${job.scenes.length} of ${job.sceneCount}`
        : `Planned ${job.sceneCount} scenes`
      return
    }
    const index = job.scenes.length
    job.currentScene = index + 1
    job.message = `Writing scene ${index + 1} of ${job.sceneCount}`
    const previous = job.scenes[index - 1]?.narration ?? ''
    const draft = await writeScene(input, outline, index, previous)
    if (isAiCancelRequested(id)) return
    const scene: AiScriptScene = { id: newAiItemId(), ...draft }
    job.scenes.push(scene)
    job.completed = job.scenes.length
    job.currentScene = null
    job.progress = Math.min(97, Math.round((job.completed / job.sceneCount) * 100))
    job.message = job.completed >= job.sceneCount ? 'Script ready' : `Writing scene ${job.completed + 1} of ${job.sceneCount}`
    job.status = 'running'
    // Save every completed scene so a timeout or closed tab never loses progress.
    await writeAiJob(job)
  }

  job.status = 'done'
  job.progress = 100
  job.message = 'Script ready'
  job.error = ''
  job.currentScene = null
}

async function stepImageJob(job: AiImageJob, startedAt: number, id: string) {
  const total = job.items.length
  for (let index = 0; index < job.items.length; index++) {
    const item = job.items[index]
    if (item.status === 'done') continue
    if (isAiCancelRequested(id)) return
    if (Date.now() - startedAt > STEP_BUDGET_MS - STEP_RESERVE_MS) {
      job.status = 'running'
      job.message = `Paused after ${doneCount(job)} of ${total} images`
      return
    }
    if (item.status === 'error') {
      item.status = 'pending'
      item.error = undefined
    }
    job.currentItem = index + 1
    job.message = `Generating image ${doneCount(job) + 1} of ${total}: ${item.title}`
    try {
      const image = await generateSceneImage({ prompt: item.prompt, aspect: job.aspect })
      if (isAiCancelRequested(id)) return
      const filesDir = aiJobFilesDir(job.id)
      await fsp.mkdir(filesDir, { recursive: true })
      const ext = image.mime === 'image/jpeg' ? 'jpg' : image.mime === 'image/webp' ? 'webp' : 'png'
      const file = `img-${item.id}.${ext}`
      await fsp.writeFile(path.join(filesDir, file), image.bytes)
      item.status = 'done'
      item.file = file
      item.mime = image.mime
      item.error = undefined
      job.currentItem = null
      job.progress = Math.round((doneCount(job) / total) * 100)
      job.message = doneCount(job) >= total ? 'All scene images ready' : `Generating image ${doneCount(job) + 1} of ${total}`
      job.status = 'running'
      job.error = ''
      // Images are written to disk and recorded before moving on, so completed scenes are saved.
      await writeAiJob(job)
    } catch (err) {
      const error = err instanceof AiError ? err : new AiError(err instanceof Error ? err.message : 'Image generation failed.', 502, 'provider_error')
      item.status = 'error'
      item.error = error.message
      item.file = undefined
      item.mime = undefined
      job.currentItem = null
      job.progress = Math.round((doneCount(job) / total) * 100)
      if (error.code === 'invalid_credentials' || error.code === 'rate_limit' || error.code === 'limit' || error.code === 'not_configured') {
        // Stop immediately: every remaining request would fail the same way.
        job.status = 'error'
        job.error = error.message
        job.message = `Stopped at scene ${index + 1} of ${total}`
        await writeAiJob(job)
        return
      }
      job.status = 'running'
      job.message = `Image ${index + 1} of ${total} failed — continuing`
      await writeAiJob(job)
    }
  }

  const failed = job.items.filter((item) => item.status === 'error')
  const allDone = job.items.every((item) => item.status === 'done')
  if (allDone) {
    job.status = 'done'
    job.progress = 100
    job.message = 'All scene images ready'
    job.error = ''
    job.currentItem = null
    return
  }
  if (failed.length) {
    job.status = 'error'
    job.error = failed.length === 1
      ? `${failed[0].title}: ${failed[0].error}`
      : `${failed.length} scene images failed. ${failed[0].title}: ${failed[0].error}`
    job.message = `${failed.length} of ${total} image${failed.length === 1 ? '' : 's'} failed — retry to try again`
    job.currentItem = null
  }
}

export async function stepAiJob(id: string, fromVersion?: number): Promise<PublicAiJob> {
  if (!acquireAiStepLock(id)) {
    throw new AiError('An AI generation step is already running for this job.', 409, 'bad_request')
  }
  try {
    const job = await readAiJob(id)
    if (!job) throw new AiError('Unknown generation job (it may have expired or the server restarted).', 404, 'bad_request')
    if (job.status === 'done' || job.status === 'cancelled') return publicAiJob(job)
    if (fromVersion !== undefined && fromVersion !== job.version) return publicAiJob(job)
    if (isAiCancelRequested(id)) {
      job.status = 'cancelled'
  job.message = 'Cancelled'
  job.error = ''
  clearCurrent(job)
  await writeAiJob(job)
  return publicAiJob(job)
}
    job.status = 'running'
    job.error = ''
    await writeAiJob(job)

    const startedAt = Date.now()
    try {
      if (job.kind === 'script') await stepScriptJob(job, startedAt, id)
      else await stepImageJob(job, startedAt, id)
    } catch (err) {
      if (isAiCancelRequested(id)) {
        job.status = 'cancelled'
        job.message = 'Cancelled'
      job.error = ''
      clearCurrent(job)
      await writeAiJob(job)
        return publicAiJob(job)
      }
      const message = err instanceof Error ? err.message : 'Generation failed.'
      job.status = 'error'
      job.error = message
      if (job.kind === 'script') {
        job.currentScene = null
        job.message = job.scenes.length < job.sceneCount
          ? `Scene ${job.scenes.length + 1} failed`
          : 'Script generation failed'
      } else {
        job.currentItem = null
        job.message = doneCount(job) ? 'Image generation stopped' : 'Image generation failed'
      }
      await writeAiJob(job)
      return publicAiJob(job)
    }

    if (isAiCancelRequested(id)) {
      job.status = 'cancelled'
      job.message = 'Cancelled'
      job.error = ''
      clearCurrent(job)
      await writeAiJob(job)
      return publicAiJob(job)
    }
    await writeAiJob(job)
    return publicAiJob(job)
  } finally {
    releaseAiStepLock(id)
  }
}

export async function retryAiJob(id: string, index?: number): Promise<PublicAiJob> {
  const job = await readAiJob(id)
  if (!job) throw new AiError('Unknown generation job (it may have expired or the server restarted).', 404, 'bad_request')
  if (job.status === 'done' || job.status === 'cancelled') return publicAiJob(job)

  if (job.kind === 'images') {
    if (typeof index === 'number') {
      if (!Number.isInteger(index) || index < 0 || index >= job.items.length) {
        throw new AiError('That scene is not part of this image job.', 400, 'bad_request')
      }
      const item = job.items[index]
      if (item.status === 'done') return publicAiJob(job)
      item.status = 'pending'
      item.error = undefined
    } else {
      for (const item of job.items) {
        if (item.status === 'error') {
          item.status = 'pending'
          item.error = undefined
        }
      }
    }
    if (job.items.every((item) => item.status === 'done')) return publicAiJob(job)
    job.message = 'Retrying failed scene images'
  } else {
    job.message = `Continuing from scene ${job.scenes.length + 1} of ${job.sceneCount}`
  }

  clearAiCancelFlag(id)
  job.status = 'running'
  job.error = ''
  await writeAiJob(job)
  return publicAiJob(job)
}

export async function cancelAiJob(id: string): Promise<PublicAiJob> {
  const job = await readAiJob(id)
  if (!job) throw new AiError('Unknown generation job (it may have expired or the server restarted).', 404, 'bad_request')
  if (job.status === 'done' || job.status === 'cancelled') return publicAiJob(job)
  await requestAiCancel(id)
  job.status = 'cancelled'
  job.message = 'Cancelled'
        job.error = ''
        clearCurrent(job)
        await writeAiJob(job)
  return publicAiJob(job)
}

export function newScriptSceneId() {
  return newAiItemId()
}
