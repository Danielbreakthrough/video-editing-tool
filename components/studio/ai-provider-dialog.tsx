'use client'

import { Loader2, RefreshCw, ShieldCheck } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { AI_PROVIDERS, type AiCapabilityConfig, type AiProvider } from '@/lib/ai/types'
import { cn } from '@/lib/utils'
import type { AiState } from '@/hooks/use-ai-settings'
import { SelectField } from './fields'

const TEXT_PROVIDER_OPTIONS: { value: AiProvider; label: string }[] = AI_PROVIDERS.map((provider) => ({
  value: provider.id,
  label: provider.id === 'cloudflare' ? `${provider.label} (primary)` : `${provider.label} (free fallback)`,
}))

function ProviderStatusList({ capability }: { capability: AiCapabilityConfig }) {
  const entries = AI_PROVIDERS.flatMap(({ id, label }) => {
    const info = capability.providers[id]
    return info ? [{ id, label, info }] : []
  })
  return (
    <ul className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
      {entries.map(({ id, label, info }) => (
        <li key={id} className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="flex items-center gap-2 font-medium">
              <span aria-hidden className={cn('size-2 shrink-0 rounded-full', info.available ? 'bg-primary' : 'bg-marker')} />
              {label}
              {capability.fallback === id && <span className="text-xs font-normal text-muted-foreground">text fallback</span>}
            </span>
            <span className="break-all font-mono text-xs text-muted-foreground">{info.model}</span>
            {!info.available && (
              <span className="text-xs leading-relaxed text-destructive">
                Not configured. Add {info.envVars.join(' and ')} to the project environment variables.
              </span>
            )}
          </div>
          <span className="shrink-0 text-xs text-muted-foreground">{info.available ? 'Ready' : 'Missing keys'}</span>
        </li>
      ))}
    </ul>
  )
}

export function AiProviderDialog({
  open,
  onOpenChange,
  ai,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  ai: AiState
}) {
  const { settings, setProvider, config, configError, configLoading, refreshConfig } = ai
  const aiConfig = config?.ai

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>AI providers</DialogTitle>
          <DialogDescription>
            Cloudflare Workers AI handles every image and is the primary text provider. OpenRouter is used only for text, as a free fallback. API keys are read on the server and never sent to the browser.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-5">
          {configError && (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
              Could not load provider status. {configError.message}
            </p>
          )}

          <section className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Text generation</h3>
              <span className="text-xs text-muted-foreground">Scripts, narration, scene descriptions</span>
            </div>
            <SelectField
              label="Text provider"
              value={settings.text}
              onChange={(value) => setProvider('text', value)}
              options={TEXT_PROVIDER_OPTIONS}
              hint="Workers AI is tried first; when it is unavailable, rate-limited, or out of its free allocation, text falls back to OpenRouter if OPENROUTER_API_KEY is configured."
            />
            {aiConfig ? (
              <ProviderStatusList capability={aiConfig.text} />
            ) : (
              <p className="text-xs text-muted-foreground">{configLoading ? 'Checking configured providers…' : 'Provider status unavailable.'}</p>
            )}
          </section>

          <section className="flex flex-col gap-3 border-t pt-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Image generation</h3>
              <span className="text-xs text-muted-foreground">Scene images · Workers AI only</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Every scene image uses Cloudflare Workers AI (FLUX.1 schnell). OpenRouter&apos;s image models are paid, so it is never used for images. Manual scripts and pasted narration use the same image generator.
            </p>
            {aiConfig ? (
              <ProviderStatusList capability={aiConfig.image} />
            ) : (
              <p className="text-xs text-muted-foreground">{configLoading ? 'Checking configured providers…' : 'Provider status unavailable.'}</p>
            )}
          </section>

          <p className="flex items-start gap-2 rounded-lg bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">
            <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
            Text only falls back to OpenRouter when it is configured; if both text providers fail (or Workers AI is missing for images), generation stops with a clear error so you can retry.
          </p>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={refreshConfig} disabled={configLoading}>
            {configLoading ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
            Check again
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
