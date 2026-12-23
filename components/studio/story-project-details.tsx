'use client'

import { Sparkles } from 'lucide-react'
import { Field, SelectField } from '@/components/studio/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { IMAGE_PROVIDER, aiProviderLabel } from '@/lib/ai/types'
import { VOICES, type Project } from '@/lib/studio-types'
import type { AiState } from '@/hooks/use-ai-settings'

const durationOptions: Project['durationMinutes'][] = [2, 5, 10, 15, 20, 30]
const languageOptions = [
  { label: 'English (US)', prefix: 'en-US' },
  { label: 'English (UK)', prefix: 'en-GB' },
  { label: 'English (Australia)', prefix: 'en-AU' },
  { label: 'English (Nigeria)', prefix: 'en-NG' },
  { label: 'English (India)', prefix: 'en-IN' },
  { label: 'French', prefix: 'fr-FR' },
  { label: 'Spanish', prefix: 'es-ES' },
  { label: 'Portuguese (Brazil)', prefix: 'pt-BR' },
  { label: 'German', prefix: 'de-DE' },
]

export interface StoryDetails {
  title: string
  description: string
  durationMinutes: Project['durationMinutes']
  language: string
  voice: string
}

export function StoryProjectDetails({
  value,
  onChange,
  onContinue,
  ai,
  onOpenAiSettings,
}: {
  value: StoryDetails
  onChange: (next: StoryDetails) => void
  onContinue: () => void
  ai: AiState
  onOpenAiSettings: () => void
}) {
  const selectedLanguage = languageOptions.find((option) => option.label === value.language) ?? languageOptions[0]
  const voices = VOICES.filter((voice) => voice.id.startsWith(selectedLanguage.prefix))
  const targetWords = value.durationMinutes * 130
  const textInfo = ai.config?.ai.text.providers[ai.settings.text]
  const textFallback = ai.config?.ai.text.fallback
  const textFallbackInfo = ai.settings.text === 'cloudflare' && textFallback ? ai.config?.ai.text.providers[textFallback] : undefined
  const imageInfo = ai.config?.ai.image.providers[IMAGE_PROVIDER]
  const missing = [
    textInfo && !textInfo.available && !textFallbackInfo?.available ? textInfo.envVars : null,
    imageInfo && !imageInfo.available ? imageInfo.envVars : null,
  ].flatMap((vars) => vars ?? [])
  const uniqueMissing = Array.from(new Set(missing))

  return (
    <section aria-labelledby="story-details-heading" className="flex flex-col gap-6 rounded-2xl border bg-card p-5 shadow-sm md:p-8">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-marker">Plan an image-led video</p>
        <h2 id="story-details-heading" className="text-balance text-2xl font-semibold tracking-tight md:text-3xl">Start with the idea</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">Set the topic, runtime, language, and narrator. The runtime and spoken-word target determine how many scenes and image uploads are needed.</p>
      </div>

      <div className="flex flex-col gap-5">
        <Field label="Working title" htmlFor="story-title" hint="A temporary title is fine; the script writer can polish it.">
          <Input id="story-title" value={value.title} maxLength={100} placeholder="The day the moon came to tea" onChange={(event) => onChange({ ...value, title: event.target.value })} />
        </Field>
        <Field label="Story idea or topic" htmlFor="story-description" hint="Include the audience, tone, and any must-have details.">
          <Textarea id="story-description" value={value.description} maxLength={500} rows={4} placeholder="A curious child finds a tiny door in a garden wall. Make it gentle, funny, and hopeful." onChange={(event) => onChange({ ...value, description: event.target.value })} />
        </Field>
      </div>

      <div className="grid gap-5 md:grid-cols-3">
        <SelectField
          label="Target runtime"
          value={String(value.durationMinutes)}
          onChange={(runtime) => onChange({ ...value, durationMinutes: Number(runtime) as Project['durationMinutes'] })}
          options={durationOptions.map((minutes) => ({ value: String(minutes), label: `${minutes} minutes` }))}
          hint={`About ${targetWords.toLocaleString()} spoken words at a relaxed 130 words per minute.`}
        />
        <SelectField
          label="Narration language"
          value={value.language}
          onChange={(language) => {
            const option = languageOptions.find((candidate) => candidate.label === language) ?? languageOptions[0]
            const nextVoice = VOICES.find((voice) => voice.id.startsWith(option.prefix))?.id ?? value.voice
            onChange({ ...value, language, voice: nextVoice })
          }}
          options={languageOptions.map(({ label }) => ({ value: label, label }))}
          hint="Languages reflect voices available in the current renderer."
        />
        <SelectField
          label="Narrator voice"
          value={voices.some((voice) => voice.id === value.voice) ? value.voice : voices[0]?.id ?? value.voice}
          onChange={(voice) => onChange({ ...value, voice })}
          options={voices.map(({ id, label }) => ({ value: id, label }))}
          hint="The selected voice is used for the generated narration."
        />
      </div>

      <div className="flex flex-col gap-4 border-t pt-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex max-w-xl flex-col gap-2">
          <p className="text-xs leading-relaxed text-muted-foreground">
            Script drafting uses {aiProviderLabel(ai.settings.text)}
            {ai.settings.text === 'cloudflare' ? ' (falling back to free OpenRouter text when configured)' : ''}, and scene images always use Cloudflare Workers AI. Manual writing and image uploads work without keys.
          </p>
          {uniqueMissing.length > 0 && (
            <p className="text-xs leading-relaxed text-destructive">
              A required AI provider is not configured. Add {uniqueMissing.join(', ')} to the project environment variables.
            </p>
          )}
          <Button type="button" variant="outline" size="sm" className="self-start" onClick={onOpenAiSettings}>
            <Sparkles aria-hidden />
            AI provider settings
          </Button>
        </div>
        <Button size="lg" onClick={onContinue} disabled={!value.title.trim() || !value.description.trim()}>Continue to script <span aria-hidden>→</span></Button>
      </div>
    </section>
  )
}
