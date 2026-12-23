import { aiProviderLabel, type AiCapabilityConfig, type AiProvider } from './types'

export type AiErrorCode =
  | 'not_configured'
  | 'invalid_credentials'
  | 'rate_limit'
  | 'limit'
  | 'provider_error'
  | 'invalid_response'
  | 'bad_request'
  | 'timeout'

export class AiError extends Error {
  status: number
  code: AiErrorCode

  constructor(message: string, status = 502, code: AiErrorCode = 'provider_error') {
    super(message)
    this.name = 'AiError'
    this.status = status
    this.code = code
  }
}

const CLOUDFLARE_ENV = ['CLOUDFLARE_ACCOUNT_ID', 'CLOUDFLARE_API_TOKEN']
const OPENROUTER_ENV = ['OPENROUTER_API_KEY']

// Models verified against Cloudflare's Workers AI catalog and OpenRouter's free model router.
// The text model supports Workers AI JSON mode; FLUX.1 schnell is text-to-image only.
// OpenRouter is text-only here because its image models are paid.
const DEFAULT_CLOUDFLARE_TEXT_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast'
const DEFAULT_CLOUDFLARE_IMAGE_MODEL = '@cf/black-forest-labs/flux-1-schnell'
const DEFAULT_OPENROUTER_TEXT_MODEL = 'openrouter/free'

function env(name: string) {
  return process.env[name]?.trim() ?? ''
}

export function cloudflareSettings() {
  return {
    accountId: env('CLOUDFLARE_ACCOUNT_ID'),
    apiToken: env('CLOUDFLARE_API_TOKEN'),
    textModel: env('CLOUDFLARE_TEXT_MODEL') || DEFAULT_CLOUDFLARE_TEXT_MODEL,
    imageModel: env('CLOUDFLARE_IMAGE_MODEL') || DEFAULT_CLOUDFLARE_IMAGE_MODEL,
  }
}

export function openRouterSettings() {
  return {
    apiKey: env('OPENROUTER_API_KEY'),
    textModel: env('OPENROUTER_TEXT_MODEL') || DEFAULT_OPENROUTER_TEXT_MODEL,
  }
}

export function textModelFor(provider: AiProvider) {
  return provider === 'cloudflare' ? cloudflareSettings().textModel : openRouterSettings().textModel
}

export function imageModel() {
  return cloudflareSettings().imageModel
}

export function providerEnvVars(provider: AiProvider) {
  return provider === 'cloudflare' ? [...CLOUDFLARE_ENV] : [...OPENROUTER_ENV]
}

export function isProviderConfigured(provider: AiProvider) {
  if (provider === 'cloudflare') {
    const cf = cloudflareSettings()
    return Boolean(cf.accountId && cf.apiToken)
  }
  return Boolean(openRouterSettings().apiKey)
}

function notConfiguredError(provider: AiProvider) {
  if (provider === 'cloudflare') {
    return new AiError(
      'Cloudflare Workers AI is not configured. Add CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to the project environment variables.',
      503,
      'not_configured',
    )
  }
  return new AiError(
    'OpenRouter is not configured. Add OPENROUTER_API_KEY to the project environment variables.',
    503,
    'not_configured',
  )
}

export function requireProvider(provider: AiProvider) {
  if (isProviderConfigured(provider)) return
  throw notConfiguredError(provider)
}

// Workers AI is the text primary; OpenRouter is the optional fallback when it is configured.
export function textFallbackFor(provider: AiProvider): AiProvider | null {
  if (provider === 'cloudflare' && isProviderConfigured('openrouter')) return 'openrouter'
  return null
}

export function requireTextProvider(provider: AiProvider) {
  if (isProviderConfigured(provider) || textFallbackFor(provider)) return
  throw notConfiguredError(provider)
}

export function parseProvider(value: unknown, fallback: AiProvider = 'cloudflare'): AiProvider {
  if (value === undefined || value === null || value === '') return fallback
  if (value === 'cloudflare' || value === 'openrouter') return value
  throw new AiError('Unknown AI provider. Choose Cloudflare Workers AI or OpenRouter.', 400, 'bad_request')
}

function textCapability(): AiCapabilityConfig {
  return {
    default: 'cloudflare',
    fallback: 'openrouter',
    providers: {
      cloudflare: {
        available: isProviderConfigured('cloudflare'),
        model: cloudflareSettings().textModel,
        envVars: [...CLOUDFLARE_ENV],
      },
      openrouter: {
        available: isProviderConfigured('openrouter'),
        model: openRouterSettings().textModel,
        envVars: [...OPENROUTER_ENV],
      },
    },
  }
}

function imageCapability(): AiCapabilityConfig {
  return {
    default: 'cloudflare',
    providers: {
      cloudflare: {
        available: isProviderConfigured('cloudflare'),
        model: imageModel(),
        envVars: [...CLOUDFLARE_ENV],
      },
    },
  }
}

export function aiConfigPublic(): { text: AiCapabilityConfig; image: AiCapabilityConfig } {
  return { text: textCapability(), image: imageCapability() }
}

function errorDetail(body: unknown): string {
  if (!body || typeof body !== 'object') return typeof body === 'string' ? body.slice(0, 300) : ''
  const record = body as Record<string, unknown>
  if (Array.isArray(record.errors) && record.errors.length) {
    const first = record.errors[0] as Record<string, unknown> | undefined
    if (first && typeof first.message === 'string') return first.message.slice(0, 300)
  }
  const error = record.error
  if (typeof error === 'string') return error.slice(0, 300)
  if (error && typeof error === 'object') {
    const message = (error as Record<string, unknown>).message
    if (typeof message === 'string') return message.slice(0, 300)
  }
  if (typeof record.message === 'string') return record.message.slice(0, 300)
  if (typeof record.detail === 'string') return record.detail.slice(0, 300)
  return ''
}

export function mapProviderError(provider: AiProvider, status: number, body: unknown, op: 'text' | 'image'): AiError {
  const label = aiProviderLabel(provider)
  const detail = errorDetail(body)
  const lower = detail.toLowerCase()

  if (status === 401 || status === 403) {
    return new AiError(
      `${label} rejected the credentials. Check ${providerEnvVars(provider).join(' and ')} in the project environment variables.`,
      502,
      'invalid_credentials',
    )
  }

  if (status === 429) {
    const message = provider === 'openrouter'
      ? `OpenRouter rate limit reached${detail ? `: ${detail}` : ''}. Wait a moment and try again, or switch providers in AI settings.`
      : `Cloudflare Workers AI rate limit reached${detail ? `: ${detail}` : ''}. Wait a moment and try again.`
    return new AiError(message, 429, 'rate_limit')
  }

  if (status === 402 || (status === 400 && /(quota|daily|allocation|limit|credit|balance|neuron|exceeded)/i.test(lower))) {
    const message = provider === 'cloudflare'
      ? `Cloudflare Workers AI limit reached${detail ? `: ${detail}` : '. Your plan allocation may be used up.'} Wait and retry, or switch providers in AI settings.`
      : `OpenRouter credit or limit error${detail ? `: ${detail}` : '.'} Check your credits and rate limits.`
    return new AiError(message, 429, 'limit')
  }

  const what = op === 'text' ? 'text' : 'an image'
  return new AiError(
    `${label} could not generate ${what} (HTTP ${status})${detail ? `: ${detail}` : ''}.`,
    502,
    'provider_error',
  )
}

export async function providerFetch(
  provider: AiProvider,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  op: 'text' | 'image',
): Promise<Response> {
  const label = aiProviderLabel(provider)
  try {
    const res = await fetch(url, { ...init, cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) })
    if (!res.ok) {
      const raw = await res.text().catch(() => '')
      let body: unknown = raw.slice(0, 500)
      try {
        body = JSON.parse(raw)
      } catch {
        // Keep the raw text snippet for the error message.
      }
      throw mapProviderError(provider, res.status, body, op)
    }
    return res
  } catch (err) {
    if (err instanceof AiError) throw err
    const name = err instanceof Error ? err.name : ''
    if (name === 'TimeoutError' || name === 'AbortError') {
      throw new AiError(
        `${label} took too long to respond. Check your connection and retry, or choose another provider in AI settings.`,
        504,
        'timeout',
      )
    }
    throw new AiError(`Could not reach ${label}. Check your connection and try again.`, 502, 'provider_error')
  }
}
