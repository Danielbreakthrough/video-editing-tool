'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Copy, ImageIcon, Loader2, Play, RotateCcw, Sparkles, Square, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { Field, FilePick, SelectField } from '@/components/studio/fields'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useAiJob } from '@/hooks/use-ai-job'
import type { AiState } from '@/hooks/use-ai-settings'
import { IMAGE_PROVIDER, aiProviderLabel } from '@/lib/ai/types'
import {
  aiJobImageUrl,
  createImageJob,
  createScriptJob,
  generateSceneImage,
  regenerateSceneText,
  type Assets,
  type Connection,
} from '@/lib/studio-api'
import { uid, type Project, type StoryDraftScene } from '@/lib/studio-types'
import type { StoryDetails } from './story-project-details'

function wordsIn(text: string) {
  return text.trim().split(/\s+/).filter(Boolean).length
}

function splitManualScript(script: string, targetWords: number) {
  const targetScenes = Math.max(2, Math.min(60, Math.ceil(targetWords / 95)))
  const chunkSize = Math.max(70, Math.ceil(targetWords / targetScenes))
  const sentences = script
    .trim()
    .split(/\n\s*\n/)
    .flatMap((paragraph) => paragraph.match(/[^.!?]+[.!?]+|[^.!?]+$/g) ?? [])
    .map((sentence) => sentence.trim())
    .filter(Boolean)
  const scenes: string[] = []
  let chunk: string[] = []
  let count = 0
  for (const sentence of sentences) {
    const sentenceWords = wordsIn(sentence)
    if (chunk.length && count + sentenceWords > chunkSize) {
      scenes.push(chunk.join(' '))
      chunk = []
      count = 0
    }
    chunk.push(sentence)
    count += sentenceWords
  }
  if (chunk.length) scenes.push(chunk.join(' '))
  return scenes
}

function sceneFromSaved(scene: Project['scenes'][number], index: number): StoryDraftScene {
  const imagePrompt = scene.imagePrompt || scene.visualCue || ''
  return {
    id: scene.id || uid(),
    title: scene.title || `Scene ${index + 1}`,
    narration: scene.say || scene.text || '',
    visualCue: scene.visualCue || imagePrompt,
    imagePrompt,
    imageKey: scene.imageKey || uid(),
    zoom: scene.zoom || (index % 2 === 0 ? 'in' : 'out'),
  }
}

function providerLabel(provider: AiState['settings']['text'], info?: { model: string }) {
  return info ? `${aiProviderLabel(provider)} · ${info.model}` : aiProviderLabel(provider)
}

export function StoryScriptReview({
  details,
  aspect,
  savedScenes,
  draftScenes,
  assets,
  connection,
  ai,
  onOpenAiSettings,
  onImageChange,
  onDraftChange,
  onDetailsChange,
  onBack,
  onContinue,
}: {
  details: StoryDetails
  aspect: Project['aspect']
  savedScenes: Project['scenes']
  draftScenes: StoryDraftScene[]
  assets: Assets
  connection: Connection
  ai: AiState
  onOpenAiSettings: () => void
  onImageChange: (key: string, file: Blob | null) => void
  onDraftChange: (scenes: StoryDraftScene[]) => void
  onDetailsChange: (details: StoryDetails) => void
  onBack: () => void
  onContinue: () => void
}) {
  const [manualScript, setManualScript] = useState('')
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [sceneImageBusy, setSceneImageBusy] = useState<Record<string, boolean>>({})
  const [sceneTextBusy, setSceneTextBusy] = useState<Record<string, boolean>>({})
  const [sceneImageErrors, setSceneImageErrors] = useState<Record<string, string>>({})
  const [sceneTextErrors, setSceneTextErrors] = useState<Record<string, string>>({})
  const scriptJob = useAiJob('script', connection)
  const imageJob = useAiJob('images', connection)

  const draftRef = useRef(draftScenes)
  draftRef.current = draftScenes
  const detailsRef = useRef(details)
  detailsRef.current = details
  const draftMetaRef = useRef(new Map<string, { imageKey: string; zoom: 'in' | 'out' }>())
  const appliedImagesRef = useRef(new Set<string>())
  const syncedScriptJobRef = useRef('')

  const textProvider = ai.settings.text
  const imageProvider = IMAGE_PROVIDER
  const textInfo = ai.config?.ai.text.providers[textProvider]
  const textFallback = ai.config?.ai.text.fallback
  const textFallbackInfo = textProvider === 'cloudflare' && textFallback ? ai.config?.ai.text.providers[textFallback] : undefined
  const imageInfo = ai.config?.ai.image.providers[imageProvider]
  const textMissing = !!textInfo && !textInfo.available && !textFallbackInfo?.available
  const imageMissing = !!imageInfo && !imageInfo.available

  const scriptJobState = scriptJob.job && scriptJob.job.kind === 'script' ? scriptJob.job : null
  const imageJobState = imageJob.job && imageJob.job.kind === 'images' ? imageJob.job : null
  const scriptBusy = scriptJob.stepping || scriptJobState?.status === 'running' || scriptJobState?.status === 'queued'
  const imageBusy = imageJob.stepping || imageJobState?.status === 'running' || imageJobState?.status === 'queued'

  const targetWords = details.durationMinutes * 130
  const targetScenes = Math.max(2, Math.min(60, Math.ceil(targetWords / 95)))
  const currentWords = useMemo(() => draftScenes.reduce((total, scene) => total + wordsIn(scene.narration), 0), [draftScenes])
  const estimatedMinutes = currentWords / 130
  const missingImages = draftScenes.filter((scene) => !assets.images[scene.imageKey]).length
  const canContinue = draftScenes.length > 0
    && draftScenes.every((scene) => scene.narration.trim() && scene.imagePrompt.trim() && assets.images[scene.imageKey])

  // Apply each AI-completed script scene as soon as the job saves it.
  useEffect(() => {
    const job = scriptJob.job
    if (!job || job.kind !== 'script' || !job.scenes.length) return
    const meta = draftMetaRef.current
    const current = draftRef.current
    const next: StoryDraftScene[] = job.scenes.map((scene, index) => {
      let entry = meta.get(scene.id)
      if (!entry) {
        const existing = current.find((item) => item.id === scene.id)
        entry = {
          imageKey: existing?.imageKey ?? uid(),
          zoom: existing?.zoom ?? (index % 2 === 0 ? 'in' : 'out'),
        }
        meta.set(scene.id, entry)
      }
      return {
        id: scene.id,
        title: scene.title,
        narration: scene.narration,
        visualCue: scene.visualCue,
        imagePrompt: scene.imagePrompt,
        imageKey: entry.imageKey,
        zoom: entry.zoom,
      }
    })
    const same = next.length === current.length && next.every((scene, index) => {
      const prev = current[index]
      return prev.id === scene.id
        && prev.title === scene.title
        && prev.narration === scene.narration
        && prev.visualCue === scene.visualCue
        && prev.imagePrompt === scene.imagePrompt
        && prev.imageKey === scene.imageKey
    })
    if (!same) onDraftChange(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptJob.job])

  useEffect(() => {
    const job = scriptJob.job
    if (!job || job.kind !== 'script' || !job.outline || syncedScriptJobRef.current === job.id) return
    syncedScriptJobRef.current = job.id
    const currentDetails = detailsRef.current
    const title = job.outline.title || currentDetails.title
    const description = job.outline.description || currentDetails.description
    if (title !== currentDetails.title || description !== currentDetails.description) {
      onDetailsChange({ ...currentDetails, title, description })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scriptJob.job])

  // Download each completed batch image and attach it to its scene automatically.
  useEffect(() => {
    const job = imageJob.job
    if (!job || job.kind !== 'images') return
    const pending = job.items.filter((item) => item.status === 'done' && !appliedImagesRef.current.has(`${job.id}:${item.id}`))
    if (!pending.length) return
    let alive = true
    void (async () => {
      for (const item of pending) {
        const marker = `${job.id}:${item.id}`
        const scene = draftRef.current.find((entry) => entry.id === item.id)
        if (!scene) {
          appliedImagesRef.current.add(marker)
          continue
        }
        try {
          const res = await fetch(aiJobImageUrl(connection, job.id, item.id))
          if (!res.ok) throw new Error('download failed')
          const blob = await res.blob()
          if (!alive) return
          appliedImagesRef.current.add(marker)
          onImageChange(scene.imageKey, blob)
          setSceneImageErrors((prev) => {
            if (!prev[scene.id]) return prev
            const next = { ...prev }
            delete next[scene.id]
            return next
          })
        } catch {
          if (!alive) return
          setSceneImageErrors((prev) => ({
            ...prev,
            [scene.id]: 'The generated image could not be downloaded. Use Generate image to retry this scene.',
          }))
        }
      }
    })()
    return () => {
      alive = false
    }
  }, [imageJob.job, connection, onImageChange])

  const generate = async () => {
    setError('')
    if (!details.title.trim() || !details.description.trim()) {
      setError('Add a working title and a short topic before generating a script.')
      return
    }
    if (textMissing) {
      setError(`Text generation is not configured. Add ${textInfo?.envVars.join(' and ')} to the project environment variables, or add OPENROUTER_API_KEY to use the free OpenRouter text fallback.`)
      return
    }
    try {
      await scriptJob.start(() =>
        createScriptJob(connection, {
          title: details.title,
          description: details.description,
          durationMinutes: details.durationMinutes,
          language: details.language,
          voice: details.voice,
          provider: textProvider,
        }),
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Script generation could not start.')
    }
  }

  const useManualScript = () => {
    const parts = splitManualScript(manualScript, targetWords)
    if (!parts.length) {
      setError('Write some narration first, then choose Use this script.')
      return
    }
    if (parts.length > 60) {
      setError('This script creates more than 60 scenes. Add paragraph breaks or shorten the script before using it.')
      return
    }
    onDraftChange(parts.map((narration, index) => {
      const title = `Scene ${index + 1}`
      const imagePrompt = `Create a cinematic still image for this moment: ${narration}`
      return { id: uid(), title, narration, visualCue: imagePrompt, imagePrompt, imageKey: uid(), zoom: index % 2 === 0 ? 'in' : 'out' }
    }))
    setError('')
  }

  const updateScene = (id: string, patch: Partial<StoryDraftScene>) => {
    onDraftChange(draftScenes.map((scene) => scene.id === id ? { ...scene, ...patch } : scene))
  }

  const restoreSavedScript = () => {
    const imageScenes = savedScenes.filter((scene) => scene.type === 'image')
    if (imageScenes.length) onDraftChange(imageScenes.map(sceneFromSaved))
  }

  const copyText = async (text: string, successMessage: string) => {
    try {
      await navigator.clipboard.writeText(text)
      toast.success(successMessage)
      return true
    } catch {
      toast.error('Could not copy text. Check clipboard permissions and try again.')
      return false
    }
  }

  const generateOneImage = async (scene: StoryDraftScene) => {
    const prompt = scene.imagePrompt.trim()
    if (!prompt) return
    if (imageMissing) {
      setSceneImageErrors((prev) => ({
        ...prev,
        [scene.id]: `Cloudflare Workers AI is not configured. Add ${imageInfo?.envVars.join(' and ')} to the project environment variables to generate images.`,
      }))
      return
    }
    setSceneImageBusy((prev) => ({ ...prev, [scene.id]: true }))
    setSceneImageErrors((prev) => {
      if (!prev[scene.id]) return prev
      const next = { ...prev }
      delete next[scene.id]
      return next
    })
    try {
      const blob = await generateSceneImage(connection, { prompt, aspect })
      onImageChange(scene.imageKey, blob)
    } catch (cause) {
      setSceneImageErrors((prev) => ({
        ...prev,
        [scene.id]: cause instanceof Error ? cause.message : 'Image generation failed. Try again.',
      }))
    } finally {
      setSceneImageBusy((prev) => {
        const next = { ...prev }
        delete next[scene.id]
        return next
      })
    }
  }

  const regenerateOneScene = async (scene: StoryDraftScene, index: number) => {
    if (textMissing) {
      setSceneTextErrors((prev) => ({
        ...prev,
        [scene.id]: `Text generation is not configured. Add ${textInfo?.envVars.join(' and ')} to the project environment variables, or add OPENROUTER_API_KEY to use the free OpenRouter text fallback.`,
      }))
      return
    }
    setSceneTextBusy((prev) => ({ ...prev, [scene.id]: true }))
    setSceneTextErrors((prev) => {
      if (!prev[scene.id]) return prev
      const next = { ...prev }
      delete next[scene.id]
      return next
    })
    try {
      const result = await regenerateSceneText(connection, {
        provider: textProvider,
        title: details.title,
        description: details.description,
        language: details.language,
        sceneIndex: index + 1,
        sceneCount: draftScenes.length,
        sceneTitle: scene.title,
        narration: scene.narration,
        visualCue: scene.visualCue,
        imagePrompt: scene.imagePrompt,
        previousNarration: draftScenes[index - 1]?.narration ?? '',
        nextTitle: draftScenes[index + 1]?.title ?? '',
      })
      updateScene(scene.id, {
        title: result.title || scene.title,
        narration: result.narration,
        visualCue: result.visualCue,
        imagePrompt: result.imagePrompt,
      })
    } catch (cause) {
      setSceneTextErrors((prev) => ({
        ...prev,
        [scene.id]: cause instanceof Error ? cause.message : 'This scene could not be rewritten. Try again.',
      }))
    } finally {
      setSceneTextBusy((prev) => {
        const next = { ...prev }
        delete next[scene.id]
        return next
      })
    }
  }

  const missingImageScenes = draftScenes.filter((scene) => !assets.images[scene.imageKey])
  const canBatchImages = missingImageScenes.length > 0 && missingImageScenes.every((scene) => scene.imagePrompt.trim().length > 0)

  const startImageBatch = async () => {
    setError('')
    if (imageMissing) {
      setError(`Cloudflare Workers AI is not configured. Add ${imageInfo?.envVars.join(' and ')} to the project environment variables to generate images.`)
      return
    }
    if (!canBatchImages) return
    try {
      await imageJob.start(() =>
        createImageJob(connection, {
          aspect,
          items: missingImageScenes.map((scene) => ({
            id: scene.id,
            title: scene.title || 'Scene',
            prompt: scene.imagePrompt,
          })),
        }),
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Image generation could not start.')
    }
  }

  const scriptText = draftScenes.map((scene, index) => [
    `SCENE ${index + 1}: ${scene.title}`,
    `NARRATION (${details.voice}): ${scene.narration}`,
    `IMAGE PROMPT: ${scene.imagePrompt}`,
    `CAMERA: slow zoom ${scene.zoom}`,
  ].join('\n')).join('\n\n')

  const copyScript = async () => {
    const copied = await copyText(scriptText, 'Full script copied to clipboard.')
    if (copied) {
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1600)
    }
  }

  return (
    <section aria-labelledby="script-review-heading" className="flex flex-col gap-6 rounded-2xl border bg-card p-5 shadow-sm md:p-8">
      <div className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-marker">Script and storyboard</p>
        <h2 id="script-review-heading" className="text-balance text-2xl font-semibold tracking-tight md:text-3xl">Write, generate, then review</h2>
        <p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">Each scene needs one image. Generate images for every scene, reuse an image across scenes, or upload your own. AI writes the narration and image prompts scene by scene, then generates a realistic image for each scene.</p>
      </div>

      <div className="flex flex-col gap-4 rounded-xl border bg-background p-4">
        <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
          <div className="flex flex-col gap-1">
            <p className="text-sm font-semibold">Script writer · {providerLabel(textProvider, textInfo)}</p>
            <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">Writes the outline first, then each scene&apos;s narration, visual cue, and image prompt one at a time. Every completed scene is saved immediately; if a step times out or fails, Continue resumes from the last saved scene. {textProvider === 'cloudflare' && textFallbackInfo?.available ? 'If Workers AI hits a limit, text automatically falls back to OpenRouter.' : ''}</p>
            {textMissing && (
              <p className="max-w-2xl text-xs leading-relaxed text-destructive">
                Not configured. Add {textInfo?.envVars.join(' and ')} to the project environment variables, or add OPENROUTER_API_KEY to use the free OpenRouter text fallback.
              </p>
            )}
            <Button type="button" variant="outline" size="sm" className="mt-1 self-start" onClick={onOpenAiSettings}>
              <Sparkles aria-hidden />
              AI provider settings
            </Button>
          </div>
          {scriptJob.stepping ? (
            <Button type="button" variant="outline" onClick={() => void scriptJob.cancel()}>
              <Square aria-hidden />
              Stop writing
            </Button>
          ) : (
            <Button type="button" onClick={() => void generate()} disabled={scriptBusy || textMissing}>
              {scriptBusy ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
              {scriptBusy ? 'Writing scenes…' : 'Generate full script'}
            </Button>
          )}
        </div>

        {scriptJobState && (
          <div className="flex flex-col gap-3 border-t pt-4" aria-live="polite">
            {(scriptBusy || scriptJobState.status === 'done') && (
              <>
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2">
                    {scriptJob.stepping && <Loader2 className="size-4 animate-spin" aria-hidden />}
                    {scriptJobState.message}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{`${scriptJobState.scenes.length}/${scriptJobState.sceneCount} scenes`}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(scriptJobState.progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Script generation progress">
                  <div className="h-full rounded-full bg-marker transition-[width] duration-500" style={{ width: `${scriptJobState.progress}%` }} />
                </div>
              </>
            )}

            {scriptJobState.status === 'running' && !scriptJob.stepping && (
              <div className="flex flex-col gap-2 rounded-md border bg-muted p-3 text-sm">
                <p className="text-muted-foreground">
                  {scriptJob.interrupted ? 'Script generation paused before it finished. Completed scenes are saved.' : 'More scenes are queued.'}
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button className="bg-marker text-marker-foreground hover:bg-marker/90" size="sm" onClick={scriptJob.resume}>
                    <Play aria-hidden />
                    Continue from scene {Math.min(scriptJobState.scenes.length + 1, scriptJobState.sceneCount)}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={scriptJob.dismiss}>Dismiss</Button>
                </div>
              </div>
            )}

            {scriptJobState.status === 'error' && (
              <div className="flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                <p className="font-medium">{scriptJobState.error || scriptJobState.message}</p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={scriptJob.resume} disabled={scriptJob.stepping}>
                    <Play aria-hidden />
                    Retry &amp; continue from scene {Math.min(scriptJobState.scenes.length + 1, scriptJobState.sceneCount)}
                  </Button>
                  <Button variant="ghost" size="sm" onClick={scriptJob.dismiss}>Dismiss</Button>
                </div>
                <p className="text-xs text-destructive/80">Completed scenes are saved. Continuing retries the failed scene and finishes the rest. Text falls back to OpenRouter only when it is configured; images always use Workers AI.</p>
              </div>
            )}

            {scriptJobState.status === 'done' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">{`Script ready · ${scriptJobState.scenes.length} scenes written and saved to your draft.`}</p>
                <Button variant="ghost" size="sm" onClick={scriptJob.dismiss}>Dismiss</Button>
              </div>
            )}

            {scriptJobState.status === 'cancelled' && (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">Script generation stopped. Completed scenes are kept.</p>
                <Button variant="ghost" size="sm" onClick={scriptJob.dismiss}>Dismiss</Button>
              </div>
            )}
          </div>
        )}
      </div>

      {error && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm leading-relaxed text-destructive">{error}</p>}

      <div className="flex flex-col gap-3">
        <Field label="Or write the narration yourself" htmlFor="manual-story-script" hint="We split your voiceover into scenes based on the target runtime, then draft a starting image prompt for every scene.">
          <Textarea id="manual-story-script" value={manualScript} rows={5} maxLength={30000} placeholder="A full narration script…" onChange={(event) => setManualScript(event.target.value)} />
        </Field>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-muted-foreground">Target: about {targetWords.toLocaleString()} words · around {targetScenes} scenes · {details.voice}</p>
          <Button type="button" variant="outline" onClick={useManualScript} disabled={!manualScript.trim()}>Use this script</Button>
        </div>
      </div>

      {draftScenes.length > 0 && (
        <div className="flex flex-col gap-4 border-t pt-5">
          <div className="flex flex-col gap-3 rounded-xl border bg-background p-4">
            <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
              <div className="flex flex-col gap-1">
                <p className="text-sm font-semibold">Scene images · {providerLabel(imageProvider, imageInfo)}</p>
                <p className="max-w-2xl text-xs leading-relaxed text-muted-foreground">Generates one realistic image per scene with Cloudflare Workers AI (FLUX.1 schnell). This applies to AI-written scripts and to narration you paste yourself. Each finished image is saved to its scene automatically, and each scene can be generated or retried on its own.</p>
                {imageMissing && (
                  <p className="max-w-2xl text-xs leading-relaxed text-destructive">
                    Not configured. Add {imageInfo?.envVars.join(' and ')} to the project environment variables to generate images.
                  </p>
                )}
              </div>
              {imageJob.stepping ? (
                <Button type="button" variant="outline" onClick={() => void imageJob.cancel()}>
                  <Square aria-hidden />
                  Stop images
                </Button>
              ) : (
                <Button type="button" variant="outline" onClick={() => void startImageBatch()} disabled={!canBatchImages || imageBusy || imageMissing}>
                  {imageBusy ? <Loader2 className="animate-spin" aria-hidden /> : <ImageIcon aria-hidden />}
                  {missingImageScenes.length ? `Generate ${missingImageScenes.length} missing image${missingImageScenes.length === 1 ? '' : 's'}` : 'All scenes have images'}
                </Button>
              )}
            </div>

            {imageJobState && (
              <div className="flex flex-col gap-3 border-t pt-4" aria-live="polite">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="flex items-center gap-2">
                    {imageJob.stepping && <Loader2 className="size-4 animate-spin" aria-hidden />}
                    {imageJobState.message}
                  </span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">
                    {`${imageJobState.items.filter((item) => item.status === 'done').length}/${imageJobState.items.length} images`}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(imageJobState.progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Scene image generation progress">
                  <div className="h-full rounded-full bg-marker transition-[width] duration-500" style={{ width: `${imageJobState.progress}%` }} />
                </div>

                {imageJobState.status === 'running' && !imageJob.stepping && (
                  <div className="flex flex-col gap-2 rounded-md border bg-muted p-3 text-sm">
                    <p className="text-muted-foreground">
                      {imageJob.interrupted ? 'Image generation paused before it finished. Finished images are saved.' : 'More scene images are queued.'}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button className="bg-marker text-marker-foreground hover:bg-marker/90" size="sm" onClick={imageJob.resume}>
                        <Play aria-hidden />
                        Continue generating
                      </Button>
                      <Button variant="ghost" size="sm" onClick={imageJob.dismiss}>Dismiss</Button>
                    </div>
                  </div>
                )}

                {imageJobState.status === 'error' && (
                  <div className="flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
                    <p className="font-medium">{imageJobState.error || imageJobState.message}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button variant="outline" size="sm" onClick={() => void (imageJobState.items.some((item) => item.status === 'error') ? imageJob.retry() : imageJob.resume())} disabled={imageJob.stepping}>
                        <RotateCcw aria-hidden />
                        {imageJobState.items.some((item) => item.status === 'error') ? 'Retry failed images' : 'Continue generating'}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={imageJob.dismiss}>Dismiss</Button>
                    </div>
                    <p className="text-xs text-destructive/80">Finished images are saved. Retry one scene from its card, or retry all failed images to resume from the last saved scene.</p>
                  </div>
                )}

                {imageJobState.status === 'done' && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">{`All ${imageJobState.items.length} scene images generated and saved.`}</p>
                    <Button variant="ghost" size="sm" onClick={imageJob.dismiss}>Dismiss</Button>
                  </div>
                )}

                {imageJobState.status === 'cancelled' && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-muted-foreground">Image generation stopped. Finished images are saved.</p>
                    <Button variant="ghost" size="sm" onClick={imageJob.dismiss}>Dismiss</Button>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-semibold">{draftScenes.length} scenes · {draftScenes.length} image slots</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">Estimated narration runtime: {estimatedMinutes.toFixed(1)} min · {missingImages ? `${missingImages} image${missingImages === 1 ? '' : 's'} still needed` : 'all scene images generated or uploaded'} · repeated images are allowed</p>
            </div>
            <div className="flex flex-wrap gap-2">
              {savedScenes.some((scene) => scene.type === 'image') && <Button type="button" size="sm" variant="outline" onClick={restoreSavedScript}>Restore saved script</Button>}
              <Button type="button" size="sm" variant="outline" onClick={copyScript} disabled={!scriptText.trim()}>
                {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
                {copied ? 'Copied script' : 'Copy full script'}
              </Button>
            </div>
          </div>
          {Math.abs(estimatedMinutes - details.durationMinutes) > Math.max(0.5, details.durationMinutes * 0.2) && (
            <p className="rounded-lg bg-muted px-3 py-2 text-xs leading-relaxed text-muted-foreground">Narration length is outside the selected runtime. Adjust the script to get closer to the target.</p>
          )}

          {draftScenes.map((scene, index) => {
            const selectedImage = assets.images[scene.imageKey]
            const imageOptions = [
              { value: 'new', label: 'Upload a new image' },
              ...Object.keys(assets.images).map((key, imageIndex) => ({ value: key, label: (assets.images[key] as File).name || `Uploaded image ${imageIndex + 1}` })),
            ]
            const jobItemIndex = imageJobState ? imageJobState.items.findIndex((item) => item.id === scene.id) : -1
            const jobItem = jobItemIndex >= 0 ? imageJobState?.items[jobItemIndex] : undefined
            const imageError = sceneImageErrors[scene.id] || (jobItem?.status === 'error' ? jobItem.error : '')
            return (
              <article key={scene.id} className="flex flex-col gap-4 rounded-xl border bg-background p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Scene {index + 1}</p>
                    <p className="text-sm font-semibold">{scene.title || 'Untitled scene'}</p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void regenerateOneScene(scene, index)}
                      disabled={!!sceneTextBusy[scene.id] || scriptBusy || textMissing}
                    >
                      {sceneTextBusy[scene.id] ? <Loader2 className="animate-spin" aria-hidden /> : <Sparkles aria-hidden />}
                      {sceneTextBusy[scene.id] ? 'Rewriting…' : 'Rewrite scene'}
                    </Button>
                    <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove scene ${index + 1}`} onClick={() => onDraftChange(draftScenes.filter((item) => item.id !== scene.id))}><Trash2 aria-hidden /></Button>
                  </div>
                </div>
                {sceneTextErrors[scene.id] && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs leading-relaxed text-destructive">{sceneTextErrors[scene.id]}</p>}
                <Field label="Scene heading" htmlFor={`scene-title-${scene.id}`}>
                  <Input id={`scene-title-${scene.id}`} maxLength={60} value={scene.title} onChange={(event) => updateScene(scene.id, { title: event.target.value })} />
                </Field>
                <Field label="Full narration" htmlFor={`scene-narration-${scene.id}`}>
                  <Textarea id={`scene-narration-${scene.id}`} rows={5} maxLength={6000} value={scene.narration} onChange={(event) => updateScene(scene.id, { narration: event.target.value })} />
                </Field>
                <Field label="Image prompt" htmlFor={`scene-prompt-${scene.id}`}>
                  <Textarea id={`scene-prompt-${scene.id}`} rows={3} maxLength={1000} value={scene.imagePrompt} onChange={(event) => updateScene(scene.id, { imagePrompt: event.target.value, visualCue: event.target.value })} />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" onClick={() => copyText(scene.imagePrompt, `Scene ${index + 1} image prompt copied.`)} disabled={!scene.imagePrompt.trim()}>
                      <Copy aria-hidden />
                      Copy image prompt
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => void generateOneImage(scene)}
                      disabled={!scene.imagePrompt.trim() || !!sceneImageBusy[scene.id] || imageMissing || imageJob.stepping}
                    >
                      {sceneImageBusy[scene.id] ? <Loader2 className="animate-spin" aria-hidden /> : <ImageIcon aria-hidden />}
                      {sceneImageBusy[scene.id] ? 'Generating image…' : selectedImage ? 'Regenerate image' : 'Generate image'}
                    </Button>
                    {jobItem?.status === 'error' && jobItemIndex >= 0 && (
                      <Button type="button" size="sm" variant="outline" onClick={() => void imageJob.retry(jobItemIndex)} disabled={imageJob.stepping}>
                        <RotateCcw aria-hidden />
                        Retry batch image
                      </Button>
                    )}
                  </div>
                  {imageError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs leading-relaxed text-destructive">{imageError}</p>}
                </Field>
                <div className="grid gap-4 sm:grid-cols-2">
                  <SelectField label="Scene motion" value={scene.zoom} onChange={(zoom) => updateScene(scene.id, { zoom })} options={[{ value: 'in', label: 'Slow zoom in' }, { value: 'out', label: 'Slow zoom out' }]} hint="A gentle camera move runs throughout this image scene." />
                  <SelectField label="Use an existing image" value={selectedImage ? scene.imageKey : 'new'} onChange={(key) => updateScene(scene.id, { imageKey: key === 'new' ? uid() : key })} options={imageOptions} hint="Selecting an uploaded image reuses it in this scene." />
                </div>
                <FilePick
                  label={selectedImage ? 'Scene image' : 'Upload scene image'}
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  file={selectedImage}
                  onChange={(file) => file && onImageChange(scene.imageKey, file)}
                  hint="One image is required per scene. Generate one with AI above, upload your own, or reuse an existing image."
                />
              </article>
            )
          })}
          <Button type="button" variant="outline" className="self-start" onClick={() => {
            const index = draftScenes.length
            const title = `Scene ${index + 1}`
            const imagePrompt = `Create a cinematic still image for this moment in the story.`
            onDraftChange([...draftScenes, { id: uid(), title, narration: '', visualCue: imagePrompt, imagePrompt, imageKey: uid(), zoom: index % 2 === 0 ? 'in' : 'out' }])
          }}>Add scene</Button>
        </div>
      )}

      <div className="flex flex-col gap-3 border-t pt-5 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="outline" onClick={onBack}>Back to idea</Button>
        <Button type="button" size="lg" onClick={onContinue} disabled={!canContinue}>Continue to render <span aria-hidden>→</span></Button>
      </div>
    </section>
  )
}
