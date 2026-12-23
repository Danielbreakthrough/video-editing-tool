'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Textarea } from '@/components/ui/textarea'
import { newScene, type Scene } from '@/lib/studio-types'

const EXAMPLE = `# Top 3 Matches This Weekend
Predictions & scores

## Match 1
Arsenal vs Chelsea
*Prediction: Arsenal win
> First up, Arsenal against Chelsea.

## Background
Long paragraphs become story boards and are split across pages automatically when they are too long to fit.

" A light is never wasted. — The Keeper`

export function parseScript(src: string): Scene[] {
  const blocks = src.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean)
  const scenes: Scene[] = []
  for (const block of blocks) {
    const rows = block.split('\n').map((r) => r.trim())
    const say = rows.filter((r) => r.startsWith('>')).map((r) => r.slice(1).trim()).join(' ')
    let body = rows.filter((r) => !r.startsWith('>'))
    let title = ''
    if (body[0]?.startsWith('## ')) {
      title = body[0].slice(3).trim()
      body = body.slice(1)
    }
    if (body[0]?.startsWith('# ')) {
      scenes.push(newScene('title', { text: body[0].slice(2).trim(), lines: body.slice(1).join('\n'), say, title }))
      continue
    }
    if (body[0]?.startsWith('"')) {
      const [quote, author = ''] = body.join(' ').slice(1).split(/\s+[—-]\s+/)
      scenes.push(newScene('quote', { text: quote.replace(/"$/, '').trim(), author: author.trim(), say, title }))
      continue
    }
    const joined = body.join(' ')
    const isStory = body.length <= 2 && joined.length > 120
    scenes.push(
      isStory ? newScene('story', { text: joined, title, say }) : newScene('lines', { lines: body.join('\n'), title, say }),
    )
  }
  return scenes
}

export function QuickScriptDialog({ open, onOpenChange, onApply }: { open: boolean; onOpenChange: (v: boolean) => void; onApply: (scenes: Scene[], replace: boolean) => void }) {
  const [text, setText] = useState('')
  const scenes = text.trim() ? parseScript(text) : []

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Paste a script</DialogTitle>
          <DialogDescription>
            Blank lines separate scenes. <code># Title</code> makes a title card, <code>## Name</code> sets the scene banner, <code>{'>'} text</code> is narration, a line starting with <code>&quot;</code> is a quote, and long paragraphs become story boards.
          </DialogDescription>
        </DialogHeader>
        <Textarea aria-label="Script" rows={14} value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} className="font-mono text-sm" />
        <DialogFooter className="items-center gap-2 sm:justify-between">
          <span className="text-sm text-muted-foreground">{`${scenes.length} scene${scenes.length === 1 ? '' : 's'} found`}</span>
          <div className="flex gap-2">
            <Button variant="outline" disabled={!scenes.length} onClick={() => { onApply(scenes, false); setText(''); onOpenChange(false) }}>
              Append
            </Button>
            <Button disabled={!scenes.length} onClick={() => { onApply(scenes, true); setText(''); onOpenChange(false) }}>
              Replace all scenes
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
