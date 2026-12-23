'use client'

import { useState } from 'react'
import { AlertTriangle, ArrowDown, ArrowUp, Copy, Image as ImageIcon, Plus, Star, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { cleanLine, estimateBoards, sceneNotices, splitLines } from '@/lib/studio-estimate'
import { SCENE_TYPES, type SceneType } from '@/lib/studio-types'
import type { Studio } from '@/hooks/use-studio'

function sceneLabel(type: SceneType) {
  return SCENE_TYPES.find((t) => t.type === type)?.label ?? type
}

export function SceneList({ studio }: { studio: Studio }) {
  const { project, selected, assets } = studio
  const [adding, setAdding] = useState(false)

  return (
    <nav aria-label="Scenes" className="flex flex-col gap-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold">
          Storyboard <span className="font-normal text-muted-foreground">{`· ${project.scenes.length} scenes`}</span>
        </h2>
        <Button size="sm" onClick={() => setAdding((v) => !v)} aria-expanded={adding}>
          <Plus aria-hidden />
          Add
        </Button>
      </div>

      {adding && (
        <div className="grid grid-cols-2 gap-2 rounded-lg border bg-card p-2">
          {SCENE_TYPES.map((t) => (
            <button
              key={t.type}
              type="button"
              onClick={() => {
                studio.addScene(t.type, selected?.id)
                setAdding(false)
              }}
              className="flex flex-col items-start gap-0.5 rounded-md p-2 text-left hover:bg-muted focus-visible:outline-2"
            >
              <span className="text-sm font-medium">{t.label}</span>
              <span className="text-xs leading-snug text-muted-foreground">{t.hint}</span>
            </button>
          ))}
        </div>
      )}

      <ol className="flex flex-col gap-2">
        {project.scenes.map((s, i) => {
          const active = s.id === selected?.id
          const hasImage = !!(s.imageKey && assets.images[s.imageKey])
          const notices = sceneNotices(project, s, hasImage)
          const worst = notices.find((n) => n.severity === 'error') ?? notices.find((n) => n.severity === 'warn')
          const boards = estimateBoards(project, s)
          const preview = s.text || cleanLine(splitLines(s.lines)[0] ?? '') || sceneLabel(s.type)
          return (
            <li key={s.id}>
              <div
                className={cn(
                  'group relative flex gap-3 rounded-lg border bg-card p-2.5 transition-colors',
                  active ? 'border-primary ring-2 ring-primary/20' : 'hover:border-primary/40',
                )}
              >
                <button
                  type="button"
                  onClick={() => studio.select(s.id)}
                  aria-current={active ? 'true' : undefined}
                  className="flex min-w-0 flex-1 items-start gap-3 text-left after:absolute after:inset-0"
                >
                  <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-primary font-hand text-lg font-bold text-primary-foreground">
                    {i + 1}
                  </span>
                  <span className="flex min-w-0 flex-col">
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {sceneLabel(s.type)}
                      {s.title && <span className="truncate">{`· ${s.title}`}</span>}
                    </span>
                    <span className="truncate font-hand text-lg leading-tight">{preview}</span>
                    <span className="flex flex-wrap items-center gap-1.5 text-xs">
                      {boards > 1 && (
                        <span className="rounded bg-marker/10 px-1.5 font-medium text-marker">{`${boards} boards`}</span>
                      )}
                      {s.thumbnail && (
                        <span className="flex items-center gap-1 text-muted-foreground">
                          <Star className="size-3" aria-hidden /> Thumbnail
                        </span>
                      )}
                      {(s.type === 'image' || s.type === 'sketch') && (
                        <span className={cn('flex items-center gap-1', hasImage ? 'text-muted-foreground' : 'text-destructive')}>
                          <ImageIcon className="size-3" aria-hidden />
                          {hasImage ? 'Picture' : 'No picture'}
                        </span>
                      )}
                      {worst && (
                        <span className={cn('flex items-center gap-1', worst.severity === 'error' ? 'text-destructive' : 'text-marker')}>
                          <AlertTriangle className="size-3" aria-hidden />
                          {worst.severity === 'error' ? 'Needs fixing' : 'Check'}
                        </span>
                      )}
                    </span>
                  </span>
                </button>
                <div className="relative z-10 flex flex-col gap-0.5 opacity-100 lg:opacity-0 lg:group-focus-within:opacity-100 lg:group-hover:opacity-100">
                  <Button variant="ghost" size="icon-xs" onClick={() => studio.moveScene(s.id, -1)} disabled={i === 0} aria-label={`Move scene ${i + 1} up`}>
                    <ArrowUp />
                  </Button>
                  <Button variant="ghost" size="icon-xs" onClick={() => studio.moveScene(s.id, 1)} disabled={i === project.scenes.length - 1} aria-label={`Move scene ${i + 1} down`}>
                    <ArrowDown />
                  </Button>
                  <Button variant="ghost" size="icon-xs" onClick={() => studio.duplicateScene(s.id)} aria-label={`Duplicate scene ${i + 1}`}>
                    <Copy />
                  </Button>
                  <Button variant="ghost" size="icon-xs" onClick={() => studio.removeScene(s.id)} disabled={project.scenes.length <= 1} aria-label={`Delete scene ${i + 1}`}>
                    <Trash2 />
                  </Button>
                </div>
              </div>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
