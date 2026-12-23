'use client'

import { useId, useState } from 'react'
import { Loader2, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Separator } from '@/components/ui/separator'
import { IMAGE_PROVIDER, aiProviderLabel } from '@/lib/ai/types'
import { sceneNotices } from '@/lib/studio-estimate'
import { generateSceneImage, type Connection } from '@/lib/studio-api'
import { SCENE_TYPES, TRANSITION_LABELS, TRANSITIONS, type Scene, type SceneType } from '@/lib/studio-types'
import type { AiState } from '@/hooks/use-ai-settings'
import type { Studio } from '@/hooks/use-studio'
import { Field, FilePick, NoticeList, SelectField, SliderField, SwitchField } from './fields'

const MARKUP_HELP = (
  <>
    {'Start a line with '}
    <code className="rounded bg-muted px-1">*</code>
    {' red underline, '}
    <code className="rounded bg-muted px-1">~</code>
    {' blue, '}
    <code className="rounded bg-muted px-1">!</code>
    {' highlighter, '}
    <code className="rounded bg-muted px-1">-</code>
    {' bullet, '}
    <code className="rounded bg-muted px-1">+</code>
    {' check mark.'}
  </>
)

function TextArea({ label, value, onChange, rows = 4, hint, placeholder }: { label: string; value: string; onChange: (v: string) => void; rows?: number; hint?: React.ReactNode; placeholder?: string }) {
  const id = useId()
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <Textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} className="font-hand text-lg leading-snug" />
    </Field>
  )
}

function TextInput({ label, value, onChange, placeholder, hint }: { label: string; value: string; onChange: (v: string) => void; placeholder?: string; hint?: string }) {
  const id = useId()
  return (
    <Field label={label} hint={hint} htmlFor={id}>
      <Input id={id} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </Field>
  )
}

export function SceneEditor({
  studio,
  scene,
  index,
  connection,
  ai,
}: {
  studio: Studio
  scene: Scene
  index: number
  connection: Connection
  ai: AiState
}) {
  const { project, assets } = studio
  const set = (patch: Partial<Scene>) => studio.updateScene(scene.id, patch)
  const hasImage = !!(scene.imageKey && assets.images[scene.imageKey])
  const notices = sceneNotices(project, scene, hasImage)
  const [generatingImage, setGeneratingImage] = useState(false)
  const [imageError, setImageError] = useState('')
  const imageInfo = ai.config?.ai.image.providers[IMAGE_PROVIDER]
  const imageMissing = !!imageInfo && !imageInfo.available
  const imageProviderLabel = imageInfo ? `${aiProviderLabel(IMAGE_PROVIDER)} · ${imageInfo.model}` : aiProviderLabel(IMAGE_PROVIDER)

  const changeType = (type: SceneType) => {
    set({ type, imageKey: type === 'image' || type === 'sketch' ? scene.imageKey || Math.random().toString(36).slice(2, 10) : scene.imageKey })
  }

  const generateImage = async () => {
    const prompt = (scene.imagePrompt || '').trim()
    if (!prompt) {
      setImageError('Write an image prompt first, then generate the image.')
      return
    }
    if (imageMissing) {
      setImageError(`Cloudflare Workers AI is not configured. Add ${imageInfo?.envVars.join(' and ')} to the project environment variables to generate images.`)
      return
    }
    const key = scene.imageKey || Math.random().toString(36).slice(2, 10)
    if (!scene.imageKey) set({ imageKey: key })
    setGeneratingImage(true)
    setImageError('')
    try {
      const blob = await generateSceneImage(connection, { prompt, aspect: project.aspect })
      studio.setImage(key, blob)
    } catch (cause) {
      setImageError(cause instanceof Error ? cause.message : 'Image generation failed. Try again.')
    } finally {
      setGeneratingImage(false)
    }
  }

  return (
    <section aria-labelledby="scene-editor-heading" className="flex flex-col gap-5 rounded-xl border bg-card p-4 md:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 id="scene-editor-heading" className="font-hand text-2xl font-bold">{`Scene ${index + 1}`}</h2>
        <div className="w-48">
          <SelectField label="Scene type" value={scene.type} onChange={changeType} options={SCENE_TYPES.map((t) => ({ value: t.type, label: t.label }))} hint="Choose a layout that fits the content. Changing type keeps the scene text where possible." />
        </div>
      </div>

      <p className="rounded-md bg-muted px-3 py-2 text-sm leading-relaxed text-muted-foreground">
        Template wording is only a starting point. Every field below can be edited for your own video.
      </p>
      <NoticeList notices={notices} />

      <TextInput
        label="Scene banner"
        value={scene.title}
        onChange={(v) => set({ title: v })}
        placeholder="e.g. Chapter 1, The main idea (optional)"
        hint="A short label that appears above this scene. It helps viewers follow sections and is used for YouTube chapters."
      />

      {scene.type === 'title' && (
        <>
          <TextInput label="Title" value={scene.text} onChange={(v) => set({ text: v })} placeholder="The main subject of your video" hint="Use a short, clear headline to tell viewers what this video is about." />
          <TextArea label="Subtitle lines" rows={2} value={scene.lines} onChange={(v) => set({ lines: v })} placeholder="A brief promise, context, or takeaway" hint="Adds context under the title. Keep it short so it stays readable." />
        </>
      )}
      {(scene.type === 'lines' || scene.type === 'outro') && (
        <TextArea label="Board lines (one per line)" rows={6} value={scene.lines} onChange={(v) => set({ lines: v })} placeholder={scene.type === 'outro' ? 'Thanks for watching!\nFollow for more' : 'One clear point per line\nA supporting detail\nA useful takeaway'} hint={<>{'Put one short idea on each line so the handwriting stays large. Use '} {MARKUP_HELP}</>} />
      )}
      {scene.type === 'story' && (
        <TextArea label="Story text" rows={8} value={scene.text} onChange={(v) => set({ text: v })} placeholder="Write the story or report in natural paragraphs…" hint="Write the full passage here. Long text automatically continues onto extra boards, split between sentences, so viewers can read along." />
      )}
      {scene.type === 'quote' && (
        <>
          <TextArea label="Quote" rows={3} value={scene.text} onChange={(v) => set({ text: v })} placeholder="The exact words you want to highlight" hint="Keep this to one memorable statement; it is displayed prominently." />
          <TextInput label="Author" value={scene.author} onChange={(v) => set({ author: v })} placeholder="Person or source to credit" hint="Credits the speaker or source beneath the quote." />
        </>
      )}
      {scene.type === 'compare' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <TextArea label="Left column" rows={5} value={scene.lines} onChange={(v) => set({ lines: v })} placeholder="Option A\nFirst point\nSecond point" hint="First line is the heading; following lines are the facts or points for the left side." />
          <TextArea label="Right column" rows={5} value={scene.right} onChange={(v) => set({ right: v })} placeholder="Option B\nFirst point\nSecond point" hint="First line is the heading; following lines are the matching points for the right side." />
        </div>
      )}
      {(scene.type === 'image' || scene.type === 'sketch') && (
        <>
          {scene.type === 'image' && (
            <>
              <TextArea
                label="AI image prompt"
                rows={3}
                value={scene.imagePrompt || ''}
                onChange={(v) => set({ imagePrompt: v })}
                placeholder="Describe the realistic image you want for this scene…"
                hint={`Used by Generate image. Each image is generated for this scene only and saved to it automatically.`}
              />
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void generateImage()}
                  disabled={generatingImage || imageMissing || !(scene.imagePrompt || '').trim()}
                >
                  {generatingImage ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
                  {generatingImage ? 'Generating image…' : hasImage ? 'Regenerate image' : 'Generate image'}
                </Button>
                <span className="text-xs text-muted-foreground">{imageProviderLabel}</span>
              </div>
              {imageMissing && (
                <p className="text-xs leading-relaxed text-destructive">
                  Not configured. Add {imageInfo?.envVars.join(' and ')} to the project environment variables, or choose another provider in AI settings.
                </p>
              )}
              {imageError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs leading-relaxed text-destructive">{imageError}</p>}
            </>
          )}
          <FilePick
            label={scene.type === 'image' ? 'Photo' : 'Picture to sketch'}
            accept="image/png,image/jpeg,image/webp,image/gif"
            file={hasImage ? assets.images[scene.imageKey!] : undefined}
            onChange={(f) => scene.imageKey && studio.setImage(scene.imageKey, f)}
            hint={scene.type === 'sketch' ? 'Clear pictures with simple shapes look best when hand-drawn.' : 'Generated above, or upload your own photo. Shown full screen with a slow zoom.'}
          />
          {scene.type === 'image' && <SelectField label="Camera motion" value={scene.zoom || (index % 2 === 0 ? 'in' : 'out')} onChange={(zoom) => set({ zoom })} options={[{ value: 'in', label: 'Slow zoom in' }, { value: 'out', label: 'Slow zoom out' }]} hint="The image slowly zooms in or out while its scene plays." />}
          <TextArea label="Caption" rows={2} value={scene.lines} onChange={(v) => set({ lines: v })} placeholder="A short label or explanation for the image" hint={<>Describe what viewers should notice. {MARKUP_HELP}</>} />
        </>
      )}

      <TextArea
        label="Narration (what the voice says)"
        rows={3}
        value={scene.say}
        onChange={(v) => set({ say: v })}
        placeholder="Write the words you want the narrator to say…"
        hint="This is the voiceover script. Write naturally and add context that is not on the board; leave it blank to narrate the board text. Long scenes share narration across their continuation boards."
      />

      <Separator />

      <div className="grid gap-4 sm:grid-cols-3">
        <SelectField
          label="Enter transition"
          value={scene.transition || 'default'}
          onChange={(v) => set({ transition: v === 'default' ? '' : (v as Scene['transition']) })}
          options={[{ value: 'default', label: 'Project default' }, ...TRANSITIONS.map((t) => ({ value: t, label: TRANSITION_LABELS[t] }))]}
          hint="Choose how this scene enters. Project default follows the setting in Motion."
        />
        <SelectField
          label="Timing"
          value={scene.mode || 'default'}
          onChange={(v) => set({ mode: v === 'default' ? '' : (v as Scene['mode']) })}
          options={[
            { value: 'default', label: 'Project default' },
            { value: 'then', label: 'Write, then speak' },
            { value: 'together', label: 'Write while speaking' },
          ]}
          hint="Controls whether the board is written before narration or while it plays."
        />
        <SelectField
          label="Alignment"
          value={scene.align || 'default'}
          onChange={(v) => set({ align: v === 'default' ? '' : (v as Scene['align']) })}
          options={[
            { value: 'default', label: 'Automatic' },
            { value: 'left', label: 'Left' },
            { value: 'center', label: 'Centre' },
          ]}
          hint="Choose where written content sits on the board. Automatic uses the layout best suited to this scene."
        />
      </div>
      <SliderField label="Extra pause at the end" value={scene.hold} min={0} max={10} step={0.5} onChange={(v) => set({ hold: v })} format={(v) => `${v}s`} hint="Adds reading time after writing finishes, useful for dense boards or an important point." />
      <SwitchField
        label="Use as YouTube thumbnail"
        hint="Exports a 1280×720 JPG of this board with the text finished, so you can use it as your YouTube thumbnail."
        checked={scene.thumbnail}
        onChange={(v) => set({ thumbnail: v })}
      />
    </section>
  )
}
