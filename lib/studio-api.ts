import type {
  AiAspect,
  AiConfig,
  AiProvider,
  PublicAiJob,
} from './ai/types'
import type { Project } from './studio-types'

export interface Connection {
  url: string
  password: string
}

// Rendering runs inside this Next.js app, so requests go to the same origin.
export function defaultApiUrl() {
  return ''
}

export function loadConnection(): Connection {
  return { url: defaultApiUrl(), password: '' }
}

export function saveConnection(_c: Connection) {
  // Kept for backwards compatibility; the renderer no longer needs a server URL.
}

export interface Health {
  ok: boolean
  ffmpeg: boolean
  fonts: number
  passwordRequired: boolean
  busy: number
  transitions?: string[]
  themes?: string[]
}

export interface Chapter {
  t: number
  label: string
  stamp: string
}

export type JobStage = 'tts' | 'audio' | 'render' | 'finalize' | 'done'

export interface JobStatus {
  id: string
  status: 'queued' | 'running' | 'done' | 'error' | 'cancelled'
  stage?: JobStage
  progress: number
  message: string
  log?: string
  warnings: string[]
  title: string
  elapsed?: number
  files?: string[]
  version: number
  hasMore: boolean
  report?: {
    duration: number
    chapters: Chapter[]
    boards: number
    width: number
    height: number
    warnings: string[]
  }
}

export class ApiError extends Error {
  status: number

  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

async function call<T>(
  c: Connection,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  let res: Response

  try {
    res = await fetch(`${c.url}${path}`, {
      ...init,
      headers: {
        ...(init.headers || {}),
        ...(c.password ? { 'X-Password': c.password } : {}),
      },
    })
  } catch {
    throw new ApiError(
      'Cannot reach the renderer. Check your connection and try again.',
      0,
    )
  }

  const data = await res.json().catch(() => ({}))

  if (!res.ok) {
    throw new ApiError(data.error || `Server error (${res.status})`, res.status)
  }

  return data as T
}

export const fetchHealth = (c: Connection) =>
  call<Health>(c, '/api/health')

export const checkAuth = (c: Connection) =>
  call<{ ok: boolean }>(c, '/api/auth', { method: 'POST' })

export const fetchJob = (c: Connection, id: string) =>
  call<JobStatus>(c, `/api/jobs/${id}`)

export const stepJob = (c: Connection, id: string, version?: number) =>
  call<JobStatus>(c, `/api/jobs/${id}/step`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(version === undefined ? {} : { version }),
  })

export const cancelJob = (c: Connection, id: string) =>
  call<JobStatus>(c, `/api/jobs/${id}/cancel`, { method: 'POST' })

export function fileUrl(
  c: Connection,
  id: string,
  kind: 'video' | 'srt' | 'thumb',
  download = false,
) {
  const q = new URLSearchParams()

  if (c.password) q.set('pw', c.password)
  if (download) q.set('download', '1')

  const qs = q.toString()

  return `${c.url}/api/jobs/${id}/${kind}${qs ? `?${qs}` : ''}`
}

export interface Assets {
  images: Record<string, Blob>
  characters: Record<string, Blob>
  music?: Blob
  logo?: Blob
  hand?: Blob
}

function fileFrom(blob: Blob, fallback: string) {
  const named = blob as File

  return named.name
    ? named
    : new File([blob], fallback, { type: blob.type })
}

export async function startRender(
  c: Connection,
  project: Project,
  assets: Assets,
) {
  const form = new FormData()

  form.append('project', JSON.stringify(project))

  for (const s of project.scenes) {
    if (
      (s.type === 'image' || s.type === 'sketch') &&
      s.imageKey &&
      assets.images[s.imageKey]
    ) {
      form.append(
        `img_${s.imageKey}`,
        fileFrom(assets.images[s.imageKey], `${s.imageKey}.png`),
      )
    }
  }

  for (const character of project.characters ?? []) {
    const image = assets.characters[character.id]

    if (image) {
      form.append(
        `character_${character.id}`,
        fileFrom(image, `${character.id}.png`),
      )
    }
  }

  if (assets.music) {
    form.append('music', fileFrom(assets.music, 'music.mp3'))
  }

  if (assets.logo) {
    form.append('logo', fileFrom(assets.logo, 'logo.png'))
  }

  if (assets.hand) {
    form.append('hand', fileFrom(assets.hand, 'hand.png'))
  }

  return call<{ id: string }>(c, '/api/generate', {
    method: 'POST',
    body: form,
  })
}

export const fetchAiConfig = (c: Connection) => call<AiConfig>(c, '/api/config')

function jsonPost<T>(c: Connection, path: string, body: unknown) {
  return call<T>(c, path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
}

export interface ScriptJobRequest {
  title: string
  description: string
  durationMinutes: number
  language: string
  voice: string
  provider: AiProvider
}

export const createScriptJob = (c: Connection, body: ScriptJobRequest) =>
  jsonPost<PublicAiJob>(c, '/api/ai/script', body)

export interface ImageJobRequest {
  aspect: AiAspect
  items: { id: string; title: string; prompt: string }[]
}

export const createImageJob = (c: Connection, body: ImageJobRequest) =>
  jsonPost<PublicAiJob>(c, '/api/ai/images', body)

export const fetchAiJob = (c: Connection, id: string) =>
  call<PublicAiJob>(c, `/api/ai/jobs/${id}`)

export const stepAiJob = (c: Connection, id: string, version?: number) =>
  jsonPost<PublicAiJob>(c, `/api/ai/jobs/${id}/step`, version === undefined ? {} : { version })

export const retryAiJob = (c: Connection, id: string, index?: number) =>
  jsonPost<PublicAiJob>(c, `/api/ai/jobs/${id}/retry`, index === undefined ? {} : { index })

export const cancelAiJob = (c: Connection, id: string) =>
  jsonPost<PublicAiJob>(c, `/api/ai/jobs/${id}/cancel`, {})

export function aiJobImageUrl(c: Connection, id: string, itemId: string) {
  return `${c.url}/api/ai/jobs/${id}/image/${encodeURIComponent(itemId)}`
}

export interface SceneImageRequest {
  prompt: string
  aspect: AiAspect
}

export async function generateSceneImage(c: Connection, body: SceneImageRequest): Promise<Blob> {
  let res: Response
  try {
    res = await fetch(`${c.url}/api/ai/image`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(c.password ? { 'X-Password': c.password } : {}),
      },
      body: JSON.stringify(body),
    })
  } catch {
    throw new ApiError('Cannot reach the image generator. Check your connection and try again.', 0)
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new ApiError(data.error || `Image generation failed (${res.status}).`, res.status)
  }
  const blob = await res.blob()
  if (!blob.size) throw new ApiError('The image generator returned an empty image. Try again.', 502)
  return blob
}

export interface SceneRewriteRequest {
  provider: AiProvider
  title: string
  description: string
  language: string
  sceneIndex: number
  sceneCount: number
  sceneTitle: string
  narration: string
  visualCue: string
  imagePrompt: string
  previousNarration: string
  nextTitle: string
}

export interface SceneRewriteResult {
  title: string
  narration: string
  visualCue: string
  imagePrompt: string
  provider: AiProvider
  model: string
}

export const regenerateSceneText = (c: Connection, body: SceneRewriteRequest) =>
  jsonPost<SceneRewriteResult>(c, '/api/ai/scene', body)

export type { AiConfig, AiProvider, PublicAiJob } from './ai/types'
