'use client'

import { useEffect, useState } from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { fetchHealth, type Connection, type Health } from '@/lib/studio-api'

export function ConnectionDialog({
  open,
  onOpenChange,
  connection,
}: {
  open: boolean
  onOpenChange: (v: boolean) => void
  connection: Connection
  onSave: (c: Connection) => void
}) {
  const [health, setHealth] = useState<Health | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)

  useEffect(() => {
    if (!open) return
    let alive = true
    setChecking(true)
    setError('')
    fetchHealth(connection)
      .then((h) => alive && setHealth(h))
      .catch((e) => alive && setError((e as Error).message))
      .finally(() => alive && setChecking(false))
    return () => {
      alive = false
    }
  }, [open, connection])

  const recheck = async () => {
    setChecking(true)
    setError('')
    try {
      setHealth(await fetchHealth(connection))
    } catch (e) {
      setHealth(null)
      setError((e as Error).message)
    } finally {
      setChecking(false)
    }
  }

  const rows = [
    { label: 'Video encoder (ffmpeg)', ok: health?.ffmpeg, text: health?.ffmpeg ? 'Ready' : 'Missing' },
    { label: 'Fonts loaded', ok: (health?.fonts ?? 0) > 0, text: `${health?.fonts ?? 0} fonts` },
    { label: 'Transitions', ok: true, text: `${health?.transitions?.length ?? 11} available` },
  ]

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Renderer</DialogTitle>
          <DialogDescription>
            Rendering runs inside this app, so there is no separate server to configure. Each step saves a checkpoint, so a render that
            times out or is interrupted can continue from where it stopped.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-3">
          {error && <p className="text-sm text-destructive">{error}</p>}
          <dl className="flex flex-col gap-2 rounded-lg border bg-muted/40 p-3 text-sm">
            {rows.map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3">
                <dt>{row.label}</dt>
                <dd className="flex items-center gap-2 font-medium">
                  <span aria-hidden className={row.ok ? 'size-2 rounded-full bg-chart-ok' : 'size-2 rounded-full bg-marker'} />
                  {row.text}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={recheck} disabled={checking}>
            {checking ? <Loader2 className="animate-spin" aria-hidden /> : <RefreshCw aria-hidden />}
            Check again
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
