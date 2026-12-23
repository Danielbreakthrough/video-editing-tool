'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { Check, Clapperboard, Copy, Download, FileText, ImageIcon, Loader2, Play, Square } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cancelJob, fetchJob, fileUrl, startRender, stepJob, type Connection, type JobStatus } from '@/lib/studio-api'
import { estimateSeconds, formatTime, projectNotices, sceneNotices } from '@/lib/studio-estimate'
import type { Studio } from '@/hooks/use-studio'
import { NoticeList } from './fields'

const JOB_KEY = 'wbs-active-job'

function Chapters({ job }: { job: JobStatus }) {
  const [copied, setCopied] = useState(false)
  const chapters = job.report?.chapters ?? []
  if (!chapters.length) return null
  const text = chapters.map((c) => `${c.stamp} ${c.label}`).join('\n')
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <h3 className="text-sm font-semibold">YouTube chapters</h3>
        <Button
          variant="ghost"
          size="xs"
          onClick={async () => {
            await navigator.clipboard.writeText(text)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          {copied ? <Check aria-hidden /> : <Copy aria-hidden />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className="max-h-40 overflow-auto rounded-md bg-muted p-3 font-mono text-xs leading-relaxed">{text}</pre>
      {chapters.length < 3 && <p className="text-xs text-muted-foreground">YouTube needs at least 3 chapters starting at 0:00 to show them.</p>}
    </div>
  )
}

export function RenderPanel({ studio, connection, onNeedConnection }: { studio: Studio; connection: Connection; onNeedConnection: () => void }) {
  const { project, assets } = studio
  const [job, setJob] = useState<JobStatus | null>(null)
  const [starting, setStarting] = useState(false)
  const [stepping, setStepping] = useState(false)
  const [interrupted, setInterrupted] = useState(false)
  const activeRef = useRef(false)
  const cancelRef = useRef(false)

  const remember = useCallback((id: string | null) => {
    try {
      if (id) localStorage.setItem(JOB_KEY, id)
      else localStorage.removeItem(JOB_KEY)
    } catch {
      // Storage can be unavailable in private browsing; the job still works in this tab.
    }
  }, [])

  useEffect(() => {
    let saved: string | null = null
    try {
      saved = localStorage.getItem(JOB_KEY)
    } catch {
      saved = null
    }
    if (!saved) return
    let alive = true
    fetchJob(connection, saved)
      .then((st) => {
        if (!alive) return
        if (st.status === 'cancelled') {
          remember(null)
          return
        }
        setJob(st)
        setInterrupted(st.status === 'running' || st.status === 'queued')
      })
      .catch(() => {
        if (alive) remember(null)
      })
    return () => {
      alive = false
    }
  }, [connection, remember])

  const drive = useCallback(
    async (id: string, version?: number) => {
      if (activeRef.current) return
      activeRef.current = true
      cancelRef.current = false
      setInterrupted(false)
      setStepping(true)
      let v = version
      try {
        for (;;) {
          let res: JobStatus
          try {
            res = await stepJob(connection, id, v)
          } catch (err) {
            const e = err as Error & { status?: number }
            if (e.status === 404) {
              toast.error(e.message)
              remember(null)
              setJob(null)
              break
            }
            if (e.status === 409) {
              // Another step for this job is still finishing on the server.
              await new Promise((r) => setTimeout(r, 1500))
              continue
            }
            // A dropped request or a function timeout: refresh once and let the user continue.
            const latest = await fetchJob(connection, id).catch(() => null)
            if (latest) {
              setJob(latest)
              v = latest.version
              if (latest.status === 'done' || latest.status === 'error' || latest.status === 'cancelled') break
              if (latest.status === 'running' || latest.status === 'queued') setInterrupted(true)
            }
            toast.error('The render paused before it finished. Your progress is saved.')
            break
          }
          if (cancelRef.current) {
            // The cancel handler already shows the final state; keep it unless the job truly finished.
            if (res.status === 'done' || res.status === 'cancelled') setJob(res)
            break
          }
          setJob(res)
          v = res.version
          if (res.status === 'done' || res.status === 'cancelled' || res.status === 'error' || !res.hasMore) break
        }
      } finally {
        activeRef.current = false
        setStepping(false)
      }
    },
    [connection, remember],
  )

  useEffect(() => {
    if (!stepping || !job?.id) return
    const id = job.id
    const timer = setInterval(async () => {
      const latest = await fetchJob(connection, id).catch(() => null)
      if (!latest) return
      setJob((current) =>
        current && current.id === id && latest.version > current.version && (latest.status === 'running' || latest.status === 'queued')
          ? latest
          : current,
      )
    }, 2500)
    return () => clearInterval(timer)
  }, [stepping, job?.id, connection])

  const missingImages = project.scenes.filter((s) => (s.type === 'image' || s.type === 'sketch') && !(s.imageKey && assets.images[s.imageKey])).length
  const notices = projectNotices(project, missingImages)
  const sceneErrors = project.scenes.filter((s) => sceneNotices(project, s, !!(s.imageKey && assets.images[s.imageKey])).some((n) => n.severity === 'error'))
  const blocked = sceneErrors.length > 0
  const busy = job && (job.status === 'queued' || job.status === 'running')
  const showProgress = !!busy || stepping

  const render = async () => {
    setStarting(true)
    try {
      const { id } = await startRender(connection, project, assets)
      remember(id)
      setJob({
        id,
        status: 'queued',
        stage: 'tts',
        progress: 0,
        message: 'Starting',
        warnings: [],
        title: '',
        version: 0,
        hasMore: true,
      })
      void drive(id)
    } catch (e) {
      const err = e as Error & { status?: number }
      toast.error(err.message)
      if (err.status === 0 || err.status === 401) onNeedConnection()
    } finally {
      setStarting(false)
    }
  }

  const resume = () => {
    if (job) void drive(job.id, job.version)
  }

  const cancel = async () => {
    if (!job) return
    cancelRef.current = true
    const res = await cancelJob(connection, job.id).catch(() => null)
    if (res) setJob(res)
    remember(null)
  }

  return (
    <section aria-labelledby="render-heading" className="flex flex-col gap-4 rounded-xl border bg-card p-4">
      <div className="flex items-baseline justify-between">
        <h2 id="render-heading" className="font-hand text-2xl font-bold">
          Render
        </h2>
        <span className="text-sm text-muted-foreground">{`about ${formatTime(estimateSeconds(project))}`}</span>
      </div>

      <NoticeList notices={notices} />
      {blocked && (
        <p className="text-sm text-destructive">
          {`Fix scene${sceneErrors.length > 1 ? 's' : ''} ${sceneErrors.map((s) => project.scenes.indexOf(s) + 1).join(', ')} before rendering.`}
        </p>
      )}

      {showProgress && job ? (
        <div className="flex flex-col gap-3" aria-live="polite">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2">
              {stepping && <Loader2 className="size-4 animate-spin" aria-hidden />}
              {job.message}
            </span>
            <span className="tabular-nums text-muted-foreground">{`${Math.round(job.progress)}%`}</span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(job.progress)} aria-valuemin={0} aria-valuemax={100} aria-label="Render progress">
            <div className="h-full rounded-full bg-marker transition-[width] duration-500" style={{ width: `${job.progress}%` }} />
          </div>
          {stepping ? (
            <Button variant="outline" onClick={cancel}>
              <Square aria-hidden />
              Cancel
            </Button>
          ) : (
            <div className="flex flex-col gap-2">
              <p className="text-sm text-muted-foreground">
                {interrupted ? 'Rendering paused before it finished. Your progress is saved.' : 'This render has more work queued.'}
              </p>
              <Button className="h-10 bg-marker text-marker-foreground hover:bg-marker/90" onClick={resume}>
                <Play aria-hidden />
                Continue rendering
              </Button>
              <Button variant="outline" onClick={cancel}>
                <Square aria-hidden />
                Cancel
              </Button>
            </div>
          )}
        </div>
      ) : (
        <Button size="lg" className="h-11 bg-marker text-marker-foreground hover:bg-marker/90" onClick={render} disabled={starting || blocked}>
          {starting ? <Loader2 className="animate-spin" aria-hidden /> : <Clapperboard aria-hidden />}
          {starting ? 'Uploading…' : job?.status === 'done' ? 'Render again' : 'Render video'}
        </Button>
      )}

      {job?.status === 'error' && (
        <div className="flex flex-col gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          <p className="font-medium">{job.message}</p>
          {job.log && <pre className="max-h-40 overflow-auto whitespace-pre-wrap font-mono text-xs">{job.log}</pre>}
          <Button variant="outline" className="self-start" onClick={resume}>
            <Play aria-hidden />
            Continue from checkpoint
          </Button>
          <p className="text-xs text-destructive/80">Your finished boards are saved. Continuing retries from the last checkpoint.</p>
        </div>
      )}

      {job && job.warnings?.length > 0 && <NoticeList notices={job.warnings.map((w) => ({ severity: 'warn' as const, message: w }))} />}

      {job?.status === 'done' && (
        <div className="flex flex-col gap-4">
          <video key={job.id} controls className="w-full rounded-lg bg-foreground" src={fileUrl(connection, job.id, 'video')}>
            <track kind="captions" src={fileUrl(connection, job.id, 'srt')} />
          </video>
          <p className="text-xs text-muted-foreground">
            {`${formatTime(job.report?.duration ?? 0)} long · ${job.report?.boards ?? 0} boards · ${job.report?.width}×${job.report?.height} · rendered in ${formatTime(job.elapsed ?? 0)}`}
          </p>
          <div className="grid grid-cols-3 gap-2">
            <Button render={<a href={fileUrl(connection, job.id, 'video', true)} download />} nativeButton={false}>
              <Download aria-hidden />
              MP4
            </Button>
            <Button variant="outline" render={<a href={fileUrl(connection, job.id, 'srt', true)} download />} nativeButton={false} disabled={!job.files?.includes('srt')}>
              <FileText aria-hidden />
              SRT
            </Button>
            <Button variant="outline" render={<a href={fileUrl(connection, job.id, 'thumb', true)} download />} nativeButton={false} disabled={!job.files?.includes('thumb')}>
              <ImageIcon aria-hidden />
              Thumb
            </Button>
          </div>
          {job.files?.includes('thumb') && (
            <img src={fileUrl(connection, job.id, 'thumb') || '/placeholder.svg'} alt="Generated YouTube thumbnail" className="w-full rounded-md border" />
          )}
          <Chapters job={job} />
        </div>
      )}
    </section>
  )
}
