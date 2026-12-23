'use client'

import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cleanLine, estimateBoards, splitLines } from '@/lib/studio-estimate'
import { THEMES, TRANSITIONS, type Project, type Scene, type Transition } from '@/lib/studio-types'

function LineText({ raw, theme }: { raw: string; theme: (typeof THEMES)['whiteboard'] }) {
  const flags = raw.match(/^[*~!+-]+/)?.[0] ?? ''
  const text = cleanLine(raw)
  const color = flags.includes('*') ? theme.accent : flags.includes('~') ? theme.alt : theme.ink
  return (
    <p className="flex items-center gap-[0.3em] leading-tight" style={{ color }}>
      {flags.includes('-') && <span aria-hidden className="inline-block size-[0.22em] rounded-full" style={{ background: color }} />}
      {flags.includes('+') && <span aria-hidden style={{ color: theme.alt }}>{'✓'}</span>}
      <span
        className="px-[0.1em]"
        style={{
          background: flags.includes('!') ? `${theme.highlight}99` : undefined,
          textDecoration: flags.includes('*') ? 'underline' : undefined,
          textDecorationThickness: '0.06em',
          textUnderlineOffset: '0.15em',
        }}
      >
        {text}
      </span>
    </p>
  )
}

function Board({ project, scene, imageUrl, index }: { project: Project; scene: Scene; imageUrl?: string; index: number }) {
  const t = THEMES[project.theme]
  const lines = splitLines(scene.lines)
  const vertical = project.aspect === '9:16'
  const banner = project.banner.trim()
  const center = scene.align ? scene.align === 'center' : scene.type === 'title' || scene.type === 'outro'

  return (
    <div
      className="wb-board-surface absolute inset-0 overflow-hidden font-hand"
      style={{ background: `linear-gradient(${t.bgTop}, ${t.bgBot})`, fontSize: vertical ? '5.2cqw' : '3.4cqw' }}
    >
      {scene.type === 'image' && imageUrl && (
        <img src={imageUrl || '/placeholder.svg'} alt="" className="wb-kenburns absolute inset-0 size-full object-cover" />
      )}
      {banner && (
        <div className="wb-pop relative z-10 flex justify-center pt-[3%]">
          {project.bannerStyle === 'ribbon' && (
            <div
              className="wb-banner-copy w-full border-b-[0.25em] py-[0.25em] text-center text-[1.5em] font-bold tracking-wide"
              style={{ background: t.bannerBg, color: t.bannerFg, borderColor: t.accent }}
            >
              {banner}
            </div>
          )}
          {project.bannerStyle === 'tag' && (
            <div
              className="flex items-center gap-[0.4em] rounded-full px-[1em] py-[0.2em] text-[1.5em] font-bold shadow-lg"
              style={{ background: t.bannerBg, color: t.bannerFg }}
            >
              <span className="size-[0.35em] rounded-full" style={{ background: t.accent }} />
              <span className="wb-banner-copy">{banner}</span>
            </div>
          )}
          {project.bannerStyle === 'marker' && (
            <div
              className="wb-banner-copy -rotate-1 px-[1em] py-[0.15em] text-[1.5em] font-bold"
              style={{ background: t.highlight, color: '#1e1e1e', borderBottom: `0.18em solid ${t.accent}` }}
            >
              {banner}
            </div>
          )}
        </div>
      )}
      {scene.title && (
        <div className="relative z-10 ml-[5.5%] mt-[2%] inline-flex items-center gap-[0.3em]">
          <span
            className="wb-pop rounded-[0.4em] px-[0.5em] py-[0.05em] text-[1.05em] shadow-md"
            style={{ background: t.bannerBg, color: t.bannerFg }}
          >
            {scene.title}
          </span>
        </div>
      )}

      <div
        className={`relative z-10 flex h-[72%] flex-col justify-center gap-[0.25em] px-[6%] ${center ? 'items-center text-center' : ''}`}
      >
        {scene.type === 'title' && (
          <>
            <h3 className="text-balance text-[2.8em] font-bold leading-none" style={{ color: t.ink }}>
              {scene.text || lines[0]}
            </h3>
            <span aria-hidden className="mt-[0.1em] h-[0.18em] w-[55%] rounded-full" style={{ background: t.accent }} />
            {(scene.text ? lines : lines.slice(1)).map((l, i) => (
              <p key={i} className="text-[1.4em]" style={{ color: t.alt }}>
                {cleanLine(l)}
              </p>
            ))}
          </>
        )}
        {(scene.type === 'lines' || scene.type === 'outro') && (
          <div className="flex flex-col gap-[0.2em] text-[1.7em]">
            {(lines.length ? lines : ['Thanks for watching!']).slice(0, 6).map((l, i) => (
              <LineText key={i} raw={l} theme={t} />
            ))}
            {scene.type === 'outro' && (
              <span className="mt-[0.4em] self-center rounded-[0.3em] px-[0.8em] py-[0.15em] font-sans text-[0.6em] font-bold text-primary-foreground" style={{ background: '#CC0000' }}>
                SUBSCRIBE
              </span>
            )}
          </div>
        )}
        {scene.type === 'story' && (
          <p className="line-clamp-6 text-pretty text-[1.2em] leading-snug" style={{ color: t.ink }}>
            {scene.text}
          </p>
        )}
        {scene.type === 'quote' && (
          <div className="flex gap-[0.3em]">
            <span className="text-[4em] leading-none" style={{ color: t.accent }}>
              {'“'}
            </span>
            <div className="flex flex-col gap-[0.3em] pt-[0.5em]">
              <p className="line-clamp-4 text-[1.5em] leading-tight" style={{ color: t.ink }}>
                {scene.text}
              </p>
              {scene.author && (
                <p className="self-end text-[1.1em]" style={{ color: t.alt }}>
                  {'— '}
                  {scene.author}
                </p>
              )}
            </div>
          </div>
        )}
        {scene.type === 'compare' && (
          <div className="grid w-full grid-cols-[1fr_auto_1fr] gap-[0.6em] text-[1.3em]">
            {[splitLines(scene.lines), null, splitLines(scene.right)].map((col, ci) =>
              col === null ? (
                <div key="vs" className="flex flex-col items-center">
                  <span
                    className="flex size-[1.8em] items-center justify-center rounded-full text-[0.8em] font-bold"
                    style={{ background: t.accent, color: '#fff' }}
                  >
                    VS
                  </span>
                  <span className="w-[0.1em] flex-1" style={{ background: t.ink }} />
                </div>
              ) : (
                <div key={ci} className="flex flex-col gap-[0.15em]">
                  <p className="text-[1.25em] font-bold underline" style={{ color: ci === 0 ? t.accent : t.alt }}>
                    {cleanLine(col[0] || '')}
                  </p>
                  {col.slice(1, 5).map((l, i) => (
                    <LineText key={i} raw={l} theme={t} />
                  ))}
                </div>
              ),
            )}
          </div>
        )}
        {scene.type === 'sketch' && (
          <div className="flex h-full flex-col items-center justify-center gap-[0.3em]">
            <div className="flex h-[70%] items-center justify-center rounded-[0.5em] bg-card p-[0.4em] shadow-sm">
              {imageUrl ? (
                <img src={imageUrl || '/placeholder.svg'} alt="" className="wb-sketch h-full w-auto object-contain" />
              ) : (
                <span className="px-[1em] font-sans text-[0.7em] text-muted-foreground">Upload a picture</span>
              )}
            </div>
            {lines.map((l, i) => (
              <LineText key={i} raw={l} theme={t} />
            ))}
          </div>
        )}
        {scene.type === 'image' && (
          <div className="mt-auto w-full rounded-[0.4em] bg-foreground/50 py-[0.3em] text-center text-[1.4em]">
            {imageUrl ? (
              lines.map((l, i) => (
                <p key={i} style={{ color: l.startsWith('*') ? t.highlight : '#fff' }}>
                  {cleanLine(l)}
                </p>
              ))
            ) : (
              <p className="font-sans text-[0.6em] text-primary-foreground">Upload a photo</p>
            )}
          </div>
        )}
      </div>
      {project.handle && (
        <span className="absolute bottom-[3%] right-[2.5%] z-10 rounded-full bg-foreground/40 px-[0.6em] font-sans text-[0.55em] text-primary-foreground">
          {project.handle}
        </span>
      )}
      <span className="sr-only">{`Preview of scene ${index + 1}`}</span>
    </div>
  )
}

interface Props {
  project: Project
  scene: Scene
  prevScene?: Scene
  index: number
  imageUrls: Record<string, string>
}

export function BoardPreview({ project, scene, prevScene, index, imageUrls }: Props) {
  const [playKey, setPlayKey] = useState(0)
  const [playing, setPlaying] = useState(false)
  const previousSceneId = useRef<string | null>(null)
  const aspect = project.aspect === '9:16' ? '9 / 16' : project.aspect === '1:1' ? '1 / 1' : '16 / 9'
  const boardCount = estimateBoards(project, scene)

  const transition: Transition = useMemo(() => {
    if (scene.transition) return scene.transition
    if (project.transition !== 'auto') return project.transition
    const order: Transition[] = ['ink', 'page', 'iris', 'erase', 'blinds', 'zoom', 'split', 'flip', 'dissolve', 'slide']
    return order[Math.max(0, index - 1) % order.length]
  }, [scene.transition, project.transition, index])

  useEffect(() => {
    const previousId = previousSceneId.current
    previousSceneId.current = scene.id
    if (!previousId || previousId === scene.id) return
    setPlayKey((key) => key + 1)
    setPlaying(true)
  }, [scene.id])

  useEffect(() => {
    if (!playing) return
    const id = setTimeout(() => setPlaying(false), project.transitionSecs * 1000 + 150)
    return () => clearTimeout(id)
  }, [playing, playKey, project.transitionSecs])

  const play = () => {
    setPlayKey((k) => k + 1)
    setPlaying(true)
  }

  const style = { aspectRatio: aspect, '--wb-dur': `${project.transitionSecs}s` } as CSSProperties
  const img = scene.imageKey ? imageUrls[scene.imageKey] : undefined
  const previousScene = project.scenes.find((candidate) => candidate.id === previousSceneId.current) ?? prevScene
  const prevImg = previousScene?.imageKey ? imageUrls[previousScene.imageKey] : undefined

  return (
    <div className="flex flex-col gap-3">
      <div
        className={`relative mx-auto w-full overflow-hidden rounded-xl border-[6px] border-board-frame bg-card shadow-xl [container-type:inline-size] ${project.aspect === '9:16' ? 'max-w-xs' : project.aspect === '1:1' ? 'max-w-md' : ''}`}
        style={style}
      >
        {playing && previousScene && (
          <Board
            project={project}
            scene={previousScene}
            imageUrl={prevImg}
            index={Math.max(0, project.scenes.findIndex((candidate) => candidate.id === previousScene.id))}
          />
        )}
        <div key={`${playKey}-${scene.id}`} className={`absolute inset-0 ${playing ? `wb-t-${transition}` : ''}`}>
          <Board project={project} scene={scene} imageUrl={img} index={index} />
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="text-muted-foreground">
          {index === 0 ? 'Opening board' : 'Enters with '}
          {index > 0 && <span className="font-medium text-foreground">{transition}</span>}
          {' · preview is approximate'}
          {boardCount > 1 && (
            <span className="ml-2 inline-flex items-center rounded-full border border-marker/30 bg-marker/5 px-2 py-0.5 font-medium text-marker" role="status">
              {`Auto-continues across ${boardCount} boards`}
            </span>
          )}
        </p>
        <Button variant="outline" size="sm" onClick={play} disabled={index === 0}>
          <Play aria-hidden />
          Play transition
        </Button>
      </div>
    </div>
  )
}

export { TRANSITIONS }
