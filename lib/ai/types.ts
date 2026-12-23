export type AiProvider = 'cloudflare' | 'openrouter'

// OpenRouter has no free image models, so every image request stays on Workers AI.
export const IMAGE_PROVIDER: AiProvider = 'cloudflare'

export const AI_PROVIDERS: { id: AiProvider; label: string }[] = [
  { id: 'cloudflare', label: 'Cloudflare Workers AI' },
  { id: 'openrouter', label: 'OpenRouter' },
]

export function isAiProvider(value: unknown): value is AiProvider {
  return value === 'cloudflare' || value === 'openrouter'
}

export function aiProviderLabel(provider: AiProvider) {
  return provider === 'cloudflare' ? 'Cloudflare Workers AI' : 'OpenRouter'
}

export interface AiSettings {
  text: AiProvider
  image: AiProvider
}

export interface AiProviderInfo {
  available: boolean
  model: string
  envVars: string[]
}

export interface AiCapabilityConfig {
  default: AiProvider
  fallback?: AiProvider
  providers: Partial<Record<AiProvider, AiProviderInfo>>
}

export interface AiConfig {
  passwordRequired: boolean
  ai: {
    text: AiCapabilityConfig
    image: AiCapabilityConfig
  }
}

export type AiJobStatus = 'queued' | 'running' | 'done' | 'error' | 'cancelled'
export type AiAspect = '16:9' | '9:16' | '1:1'

export interface ScriptJobInput {
  title: string
  description: string
  durationMinutes: number
  language: string
  voice: string
}

export interface AiScriptOutline {
  title: string
  description: string
  scenes: { title: string; brief: string }[]
}

export interface AiScriptScene {
  id: string
  title: string
  narration: string
  visualCue: string
  imagePrompt: string
}

export interface AiScriptJob {
  id: string
  kind: 'script'
  status: AiJobStatus
  provider: AiProvider
  model: string
  progress: number
  message: string
  error: string
  version: number
  created: number
  updated: number
  input: ScriptJobInput
  sceneCount: number
  targetWords: number
  outline: AiScriptOutline | null
  scenes: AiScriptScene[]
  completed: number
  currentScene: number | null
}

export type AiImageItemStatus = 'pending' | 'done' | 'error'

export interface AiImageItem {
  id: string
  title: string
  prompt: string
  status: AiImageItemStatus
  error?: string
  file?: string
  mime?: string
}

export interface AiImageJob {
  id: string
  kind: 'images'
  status: AiJobStatus
  provider: AiProvider
  model: string
  progress: number
  message: string
  error: string
  version: number
  created: number
  updated: number
  aspect: AiAspect
  items: AiImageItem[]
  currentItem: number | null
}

export type AiJob = AiScriptJob | AiImageJob

export type PublicAiJob = (AiScriptJob & { hasMore: boolean }) | (AiImageJob & { hasMore: boolean })
