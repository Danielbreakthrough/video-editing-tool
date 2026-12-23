'use client'

import { useEffect, useMemo, useState } from 'react'
import { Loader2 } from 'lucide-react'
import { useAiSettings } from '@/hooks/use-ai-settings'
import { useStudio } from '@/hooks/use-studio'
import { defaultApiUrl, loadConnection, saveConnection, type Connection } from '@/lib/studio-api'
import { AiProviderDialog } from './ai-provider-dialog'
import { BoardPreview } from './board-preview'
import { ConnectionDialog } from './connection-dialog'
import { ProjectSettings } from './project-settings'
import { QuickScriptDialog } from './quick-script-dialog'
import { RenderPanel } from './render-panel'
import { SceneEditor } from './scene-editor'
import { SceneList } from './scene-list'
import { StudioHeader } from './studio-header'
import { StoryCreator } from './story-creator'

export function StudioApp() {
  const studio = useStudio()
  const [connection, setConnection] = useState<Connection>({ url: defaultApiUrl(), password: '' })
  const ai = useAiSettings(connection)
  const [aiOpen, setAiOpen] = useState(false)
  const [connOpen, setConnOpen] = useState(false)
  const [scriptOpen, setScriptOpen] = useState(false)
  const [view, setView] = useState<'creator' | 'editor'>('creator')

  useEffect(() => setConnection(loadConnection()), [])

  const images = studio.assets.images
  const imageUrls = useMemo(() => Object.fromEntries(Object.entries(images).map(([k, b]) => [k, URL.createObjectURL(b)])), [images])
  useEffect(() => () => Object.values(imageUrls).forEach((u) => URL.revokeObjectURL(u)), [imageUrls])

  const { project, selected } = studio
  const index = Math.max(0, project.scenes.findIndex((s) => s.id === selected?.id))

  if (!studio.loaded || !selected) {
    return (
      <div className="flex min-h-dvh items-center justify-center gap-2 text-muted-foreground">
        <Loader2 className="size-5 animate-spin" aria-hidden />
        Opening your project…
      </div>
    )
  }

  return (
    <>
      <div hidden={view !== 'creator'}>
        <StoryCreator
          studio={studio}
          connection={connection}
          ai={ai}
          onNeedConnection={() => setConnOpen(true)}
          onOpenEditor={() => setView('editor')}
          onOpenAiSettings={() => setAiOpen(true)}
        />
      </div>
      <div hidden={view !== 'editor'}>
        <div className="flex min-h-dvh flex-col">
      <StudioHeader studio={studio} connection={connection} onOpenConnection={() => setConnOpen(true)} onOpenAiProviders={() => setAiOpen(true)} onOpenScript={() => setScriptOpen(true)} onOpenStoryCreator={() => setView('creator')} />
      <main className="grid flex-1 gap-5 p-4 md:p-6 lg:grid-cols-[280px_minmax(0,1fr)_360px]">
        <aside className="order-2 lg:order-1 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:pr-1">
          <SceneList studio={studio} />
        </aside>
        <div className="order-1 flex min-w-0 flex-col gap-5 lg:order-2">
          <BoardPreview project={project} scene={selected} prevScene={project.scenes[index - 1]} index={index} imageUrls={imageUrls} />
          <SceneEditor key={selected.id} studio={studio} scene={selected} index={index} connection={connection} ai={ai} />
        </div>
        <aside className="order-3 flex flex-col gap-5 lg:max-h-[calc(100dvh-7rem)] lg:overflow-y-auto lg:pr-1">
          <RenderPanel studio={studio} connection={connection} onNeedConnection={() => setConnOpen(true)} />
          <section aria-label="Project settings" className="rounded-xl border bg-card p-4">
            <ProjectSettings studio={studio} />
          </section>
        </aside>
      </main>
      <ConnectionDialog
        key={`${connection.url}-${connOpen}`}
        open={connOpen}
        onOpenChange={setConnOpen}
        connection={connection}
        onSave={(c) => {
          saveConnection(c)
          setConnection(c)
        }}
      />
      <AiProviderDialog open={aiOpen} onOpenChange={setAiOpen} ai={ai} />
      <QuickScriptDialog
        open={scriptOpen}
        onOpenChange={setScriptOpen}
        onApply={(scenes, replace) => {
          studio.replaceProject({ ...project, scenes: replace ? scenes : [...project.scenes, ...scenes] }, true)
        }}
      />
        </div>
      </div>
    </>
  )
}
