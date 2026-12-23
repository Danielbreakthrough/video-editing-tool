import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { NextResponse } from 'next/server'
import { isValidJobId, jobDir } from '@/lib/jobs/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const OUTPUTS: Record<string, { name: string; mime: string; ext: string }> = {
  video: { name: 'out.mp4', mime: 'video/mp4', ext: '.mp4' },
  srt: { name: 'out.srt', mime: 'application/x-subrip', ext: '.srt' },
  thumb: { name: 'out_thumb.jpg', mime: 'image/jpeg', ext: '.jpg' },
}

export async function GET(request: Request, { params }: { params: Promise<{ id: string; kind: string }> }) {
  const { id, kind } = await params
  const output = OUTPUTS[kind]
  if (!isValidJobId(id) || !output) return NextResponse.json({ error: 'Not found' }, { status: 404 })
  const filePath = path.join(/*turbopackIgnore: true*/ jobDir(id), output.name)
  let stat: fs.Stats
  try {
    stat = await fsp.stat(/*turbopackIgnore: true*/ filePath)
    if (!stat.isFile()) throw new Error('not a file')
  } catch {
    return NextResponse.json({ error: 'Not found' }, { status: 404 })
  }
  const headers = new Headers({
    'Content-Type': output.mime,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, no-cache',
    'X-Content-Type-Options': 'nosniff',
  })
  const url = new URL(request.url)
  if (url.searchParams.get('download') === '1') {
    const label =
      kind === 'video' ? `whiteboard-video${output.ext}` : `whiteboard-video-${kind}${output.ext}`
    headers.set('Content-Disposition', `attachment; filename="${label}"`)
  }
  const range = request.headers.get('range')
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim())
    if (match) {
      const start = match[1] ? Number.parseInt(match[1], 10) : 0
      const end = match[2] ? Math.min(Number.parseInt(match[2], 10), stat.size - 1) : stat.size - 1
      if (Number.isFinite(start) && start <= end && start >= 0) {
        headers.set('Content-Range', `bytes ${start}-${end}/${stat.size}`)
        headers.set('Content-Length', String(end - start + 1))
        const stream = fs.createReadStream(/*turbopackIgnore: true*/ filePath, { start, end })
        return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: 206, headers })
      }
      headers.set('Content-Range', `bytes */${stat.size}`)
      return new Response(null, { status: 416, headers })
    }
  }
  headers.set('Content-Length', String(stat.size))
  const stream = fs.createReadStream(/*turbopackIgnore: true*/ filePath)
  return new Response(Readable.toWeb(stream) as ReadableStream<Uint8Array>, { status: 200, headers })
}
