'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import {
  ApiError,
  cancelAiJob,
  fetchAiJob,
  retryAiJob,
  stepAiJob,
  type Connection,
  type PublicAiJob,
} from '@/lib/studio-api'

export type AiJobKind = 'script' | 'images'

const STORE_PREFIX = 'wbs-ai-job-'

// Drives a resumable server-side generation job one step at a time, mirroring the
// render pipeline: each step checkpoints completed scenes, and a dropped request or
// function timeout leaves the job resumable with Continue.
export function useAiJob(kind: AiJobKind, connection: Connection) {
  const [job, setJob] = useState<PublicAiJob | null>(null)
  const [stepping, setStepping] = useState(false)
  const [interrupted, setInterrupted] = useState(false)
  const activeRef = useRef(false)
  const cancelRef = useRef(false)
  const key = `${STORE_PREFIX}${kind}`

  const remember = useCallback(
    (id: string | null) => {
      try {
        if (id) localStorage.setItem(key, id)
        else localStorage.removeItem(key)
      } catch {
        // Storage can be unavailable in private browsing; the job still works in this tab.
      }
    },
    [key],
  )

  useEffect(() => {
    let saved: string | null = null
    try {
      saved = localStorage.getItem(key)
    } catch {
      saved = null
    }
    if (!saved) return
    let alive = true
    fetchAiJob(connection, saved)
      .then((state) => {
        if (!alive) return
        if (state.kind !== kind || state.status === 'cancelled') {
          remember(null)
          return
        }
        setJob(state)
        if (state.status === 'error' || state.status === 'running' || state.status === 'queued') setInterrupted(true)
        if (state.status === 'done') remember(null)
      })
      .catch(() => {
        if (alive) remember(null)
      })
    return () => {
      alive = false
    }
  }, [connection, kind, key, remember])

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
          let res: PublicAiJob
          try {
            res = await stepAiJob(connection, id, v)
          } catch (err) {
            const e = err as ApiError
            if (e.status === 404) {
              toast.error(e.message)
              remember(null)
              setJob(null)
              break
            }
            if (e.status === 409) {
              await new Promise((r) => setTimeout(r, 1500))
              continue
            }
            const latest = await fetchAiJob(connection, id).catch(() => null)
            if (latest) {
              setJob(latest)
              v = latest.version
            }
            setInterrupted(true)
            toast.error('Generation paused before it finished. Completed scenes are saved.')
            break
          }
          if (cancelRef.current && res.status !== 'done' && res.status !== 'cancelled') {
            setJob(res)
            break
          }
          setJob(res)
          v = res.version
          if (res.status === 'done') {
            remember(null)
            break
          }
          if (res.status === 'cancelled' || res.status === 'error' || !res.hasMore) break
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
      const latest = await fetchAiJob(connection, id).catch(() => null)
      if (!latest) return
      setJob((current) =>
        current && current.id === id && latest.version > current.version && (latest.status === 'running' || latest.status === 'queued')
          ? latest
          : current,
      )
    }, 2000)
    return () => clearInterval(timer)
  }, [stepping, job?.id, connection])

  const start = useCallback(
    async (create: () => Promise<PublicAiJob>) => {
      const created = await create()
      remember(created.id)
      setJob(created)
      setInterrupted(false)
      void drive(created.id)
      return created
    },
    [drive, remember],
  )

  const resume = useCallback(() => {
    if (!job) return
    cancelRef.current = false
    void drive(job.id, job.version)
  }, [job, drive])

  const retry = useCallback(
    async (index?: number) => {
      if (!job) return
      try {
        const next = await retryAiJob(connection, job.id, index)
        setJob(next)
        setInterrupted(false)
        void drive(next.id)
      } catch (err) {
        toast.error((err as Error).message)
      }
    },
    [job, connection, drive],
  )

  const cancel = useCallback(async () => {
    if (!job) return
    cancelRef.current = true
    const res = await cancelAiJob(connection, job.id).catch(() => null)
    if (res) setJob(res)
    remember(null)
    setInterrupted(false)
  }, [job, connection, remember])

  const dismiss = useCallback(() => {
    setJob(null)
    setInterrupted(false)
    remember(null)
  }, [remember])

  return { job, stepping, interrupted, start, resume, retry, cancel, dismiss }
}
