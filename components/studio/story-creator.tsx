'use client'

import { useCallback, useState } from 'react'
import { Clapperboard, PenLine } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { AiState } from '@/hooks/use-ai-settings'
import type { Studio } from '@/hooks/use-studio'
import type { Connection } from '@/lib/studio-api'
import { newScene, type Project, type StoryDraftScene } from '@/lib/studio-types'
import { RenderPanel } from './render-panel'
import { StoryProjectDetails, type StoryDetails } from './story-project-details'
import { StoryScriptReview } from './story-script-review'

const steps = ['Idea', 'Script & images', 'Render'] as const

function savedStoryDraft(project: Project): StoryDraftScene[] {
  return project.scenes.filter((scene) => scene.type === 'image').map((scene, index) => ({
    id: scene.id,
    title: scene.title || `Scene ${index + 1}`,
    narration: scene.say || scene.text || '',
    visualCue: scene.visualCue || scene.imagePrompt || '',
    imagePrompt: scene.imagePrompt || scene.visualCue || '',
    imageKey: scene.imageKey || '',
    zoom: scene.zoom || (index % 2 === 0 ? 'in' : 'out'),
  }))
}

export function StoryCreator({
  studio,
  connection,
  ai,
  onNeedConnection,
  onOpenEditor,
  onOpenAiSettings,
}: {
  studio: Studio
  connection: Connection
  ai: AiState
  onNeedConnection: () => void
  onOpenEditor: () => void
  onOpenAiSettings: () => void
}) {
  const { project, assets, update } = studio
  const [step, setStep] = useState<0 | 1 | 2>(() => project.scenes.some((scene) => scene.type === 'image') ? 2 : 0)
  const [details, setDetails] = useState<StoryDetails>(() => ({
    title: project.storyMode ? project.banner : '',
    description: project.description || '',
    durationMinutes: project.durationMinutes || 5,
    language: project.language || 'English (US)',
    voice: project.voice || 'en-US-GuyNeural',
  }))
  const [draftScenes, setDraftScenesState] = useState<StoryDraftScene[]>(() =>
    project.storyDraft?.length ? project.storyDraft : savedStoryDraft(project),
  )
  const [stepError, setStepError] = useState('')

  // Every draft change (including each AI-completed scene) is saved into the project.
  const setDraftScenes = useCallback(
    (next: StoryDraftScene[]) => {
      setDraftScenesState(next)
      update({ storyDraft: next })
    },
    [update],
  )

  const updateDetails = (next: StoryDetails) => {
    setDetails(next)
    studio.update({
      banner: next.title,
      description: next.description,
      durationMinutes: next.durationMinutes,
      language: next.language,
      voice: next.voice,
    })
  }

  const continueToScript = () => {
    if (!details.title.trim() || !details.description.trim()) {
      setStepError('Add a working title and a short topic before continuing.')
      return
    }
    updateDetails(details)
    setStepError('')
    setStep(1)
  }

  const continueToRender = () => {
    if (!draftScenes.length || !draftScenes.every((scene) => scene.narration.trim() && scene.imagePrompt.trim() && scene.imageKey && assets.images[scene.imageKey])) {
      setStepError('Every scene needs narration, an image prompt, and an uploaded or reused image.')
      return
    }

    const scenes = draftScenes.map((scene, index) => newScene('image', {
      id: scene.id,
      title: scene.title,
      say: scene.narration,
      text: '',
      lines: scene.title,
      visualCue: scene.imagePrompt,
      imagePrompt: scene.imagePrompt,
      imageKey: scene.imageKey,
      zoom: scene.zoom,
      thumbnail: index === 0,
    }))

    studio.replaceProject({
      ...project,
      storyMode: false,
      description: details.description,
      durationMinutes: details.durationMinutes,
      language: details.language,
      banner: details.title,
      voice: details.voice,
      captions: true,
      mode: 'together',
      hand: false,
      noVoice: false,
      scenes,
      storyDraft: draftScenes,
    }, true)
    setStepError('')
    setStep(2)
  }

  return (
    <div className="min-h-dvh bg-background">
      <header className="border-b bg-primary text-primary-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-4 md:px-8">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-primary-foreground text-primary">
              <Clapperboard className="size-5" aria-hidden />
            </span>
            <div>
              <h1 className="text-lg font-semibold tracking-tight">Cartoon Story Studio</h1>
              <p className="text-xs text-primary-foreground/70">Narration, images, and camera motion</p>
            </div>
          </div>
          <Button type="button" variant="secondary" onClick={onOpenEditor}>
            <PenLine data-icon="inline-start" aria-hidden />
            Open whiteboard editor
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-6 md:gap-8 md:px-8 md:py-10">
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed text-muted-foreground">Build an image-led video: the voiceover and runtime guide the scene count, and every scene gets its own image upload, reusable image, or copyable prompt.</p>
          <nav aria-label="Story creation steps">
            <ol className="grid grid-cols-3 gap-2">
              {steps.map((label, index) => {
                const complete = index < step
                const active = index === step
                return (
                  <li key={label}>
                    <button
                      type="button"
                      aria-current={active ? 'step' : undefined}
                      onClick={() => { if (index <= step) setStep(index as 0 | 1 | 2) }}
                      disabled={index > step}
                      className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${active ? 'border-primary bg-primary text-primary-foreground' : complete ? 'border-primary/30 bg-card text-foreground' : 'bg-card text-muted-foreground'}`}
                    >
                      <span className={`flex size-6 shrink-0 items-center justify-center rounded-full border text-xs font-semibold ${active ? 'border-primary-foreground/40' : 'border-current/30'}`}>{index + 1}</span>
                      {label}
                    </button>
                  </li>
                )
              })}
            </ol>
          </nav>
        </div>

        {stepError && <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">{stepError}</p>}

        {step === 0 && (
          <StoryProjectDetails
            value={details}
            onChange={updateDetails}
            onContinue={continueToScript}
            ai={ai}
            onOpenAiSettings={onOpenAiSettings}
          />
        )}
        {step === 1 && (
          <StoryScriptReview
            details={details}
            aspect={project.aspect}
            savedScenes={project.scenes}
            draftScenes={draftScenes}
            assets={assets}
            connection={connection}
            ai={ai}
            onOpenAiSettings={onOpenAiSettings}
            onImageChange={studio.setImage}
            onDraftChange={setDraftScenes}
            onDetailsChange={updateDetails}
            onBack={() => setStep(0)}
            onContinue={continueToRender}
          />
        )}
        {step === 2 && (
          <div className="flex flex-col gap-5">
            <section className="flex flex-col gap-3 rounded-2xl border bg-card p-5 md:flex-row md:items-center md:justify-between md:p-6">
              <div className="flex flex-col gap-1">
                <h2 className="text-xl font-semibold tracking-tight">{project.banner || 'Your image story'}</h2>
                <p className="text-sm leading-relaxed text-muted-foreground">{project.scenes.length} scenes · {project.durationMinutes} minute target · {project.voice} · {project.scenes.length} image slots</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="button" variant="outline" onClick={() => setStep(1)}>Back to script & images</Button>
                <Button type="button" variant="outline" onClick={onOpenEditor}>Open whiteboard editor</Button>
              </div>
            </section>
            <p className="rounded-lg border bg-muted px-4 py-3 text-sm leading-relaxed text-muted-foreground">The video uses your uploaded scene images with slow zoom motion. Reuse an image in multiple scenes from the script editor, or replace any scene&apos;s image in the whiteboard editor.</p>
            <RenderPanel studio={studio} connection={connection} onNeedConnection={onNeedConnection} />
          </div>
        )}
      </main>
    </div>
  )
}
