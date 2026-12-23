'use client'

import { useRef, useState } from 'react'
import useSWR from 'swr'
import { toast } from 'sonner'
import { Download, FileUp, LayoutTemplate, PenLine, RotateCcw, Server, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fetchHealth, type Connection } from '@/lib/studio-api'
import { TEMPLATES, defaultProject, uid, type Project } from '@/lib/studio-types'
import { cn } from '@/lib/utils'
import type { Studio } from '@/hooks/use-studio'

export function StudioHeader({
  studio,
  connection,
  onOpenConnection,
  onOpenAiProviders,
  onOpenScript,
  onOpenStoryCreator,
}: {
  studio: Studio
  connection: Connection
  onOpenConnection: () => void
  onOpenAiProviders: () => void
  onOpenScript: () => void
  onOpenStoryCreator: () => void
}) {
  const [templatesOpen, setTemplatesOpen] = useState(false)
  const fileRef = useRef<HTMLInputElement>(null)
  const { data, error, isLoading } = useSWR(['health', connection.url], () => fetchHealth(connection), {
    refreshInterval: 30000,
    shouldRetryOnError: true,
    errorRetryInterval: 15000,
  })
  const status = error ? 'offline' : isLoading ? 'checking' : data?.ffmpeg ? 'online' : 'degraded'
  const statusLabel = { offline: 'Renderer offline', checking: 'Checking renderer…', online: 'Renderer ready', degraded: 'ffmpeg missing' }[status]

  const exportProject = () => {
    const blob = new Blob([JSON.stringify(studio.project, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `${(studio.project.banner || 'whiteboard').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  const importProject = async (file: File) => {
    try {
      const p = JSON.parse(await file.text()) as Project
      if (!Array.isArray(p.scenes)) throw new Error()
      studio.replaceProject({ ...p, scenes: p.scenes.map((s) => ({ ...s, id: s.id || uid() })) })
      toast.success('Project imported. Re-upload any pictures.')
    } catch {
      toast.error('That file is not a Whiteboard Studio project.')
    }
  }

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-primary px-4 py-3 text-primary-foreground md:px-6">
      <div className="flex items-center gap-3">
        <span aria-hidden className="flex size-9 items-center justify-center rounded-lg bg-primary-foreground text-primary">
          <PenLine className="size-5" />
        </span>
        <div className="flex flex-col leading-none">
          <h1 className="font-hand text-2xl font-bold">Whiteboard Studio</h1>
          <span className="text-xs text-primary-foreground/70">Write · draw · speak</span>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        <Button variant="ghost" size="sm" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={onOpenStoryCreator}>
          <PenLine aria-hidden />
          Cartoon creator
        </Button>
        <Button variant="ghost" size="sm" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={onOpenAiProviders}>
          <Sparkles aria-hidden />
          AI providers
        </Button>
        <Button variant="ghost" size="sm" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={() => setTemplatesOpen(true)}>
          <LayoutTemplate aria-hidden />
          Templates
        </Button>
        <Button variant="ghost" size="sm" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={onOpenScript}>
          <PenLine aria-hidden />
          Paste script
        </Button>
        <Button variant="ghost" size="sm" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={exportProject}>
          <Download aria-hidden />
          Export
        </Button>
        <Button variant="ghost" size="sm" className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground" onClick={() => fileRef.current?.click()}>
          <FileUp aria-hidden />
          Import
        </Button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          className="sr-only"
          tabIndex={-1}
          aria-label="Import project file"
          onChange={(e) => {
            const f = e.target.files?.[0]
            if (f) importProject(f)
            e.target.value = ''
          }}
        />
        <Button
          variant="ghost"
          size="icon-sm"
          className="text-primary-foreground hover:bg-primary-foreground/10 hover:text-primary-foreground"
          aria-label="Start over with the sample project"
          onClick={() => {
            if (confirm('Start over? Your current scenes and uploads will be cleared.')) studio.reset()
          }}
        >
          <RotateCcw />
        </Button>
        <Button variant="secondary" size="sm" onClick={onOpenConnection}>
          <span
            aria-hidden
            className={cn('size-2 rounded-full', status === 'online' ? 'bg-chart-ok' : status === 'checking' ? 'animate-pulse bg-muted-foreground' : 'bg-marker')}
            style={status === 'online' ? { background: '#2f9e5b' } : undefined}
          />
          <Server aria-hidden />
          {statusLabel}
        </Button>
      </div>

      <Dialog open={templatesOpen} onOpenChange={setTemplatesOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Start from a template</DialogTitle>
            <DialogDescription>
              Templates are editable starting points, not fixed scripts. After choosing one, select any scene to change its text and narration, or edit the main banner in Project settings. Choosing a template replaces the current scenes; export first if you want to keep them.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-2 sm:grid-cols-2">
            {[{ id: 'sample', name: 'Football predictions', description: 'The sample project with a VS comparison', build: defaultProject }, ...TEMPLATES].map((t) => (
              <button
                key={t.id}
                type="button"
                className="flex flex-col gap-1 rounded-lg border p-3 text-left hover:border-primary hover:bg-muted"
                onClick={() => {
                  studio.replaceProject({ ...defaultProject(), ...t.build() })
                  setTemplatesOpen(false)
                }}
              >
                <span className="font-hand text-xl font-bold">{t.name}</span>
                <span className="text-sm text-muted-foreground">{t.description}</span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </header>
  )
}
