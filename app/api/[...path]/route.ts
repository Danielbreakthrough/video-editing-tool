import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { NextResponse } from 'next/server'
import { JobError, stepJob } from '@/lib/jobs/runner'
import { isValidJobId, jobDir, publicJob, readState, requestCancel } from '@/lib/jobs/store'
import { aiErrorResponse } from '@/lib/ai/http'
import { cancelAiJob, publicAiJob, retryAiJob, stepAiJob } from '@/lib/ai/runner'
import { isValidAiItemId, isValidAiJobId, aiJobFilesDir, readAiJob } from '@/lib/ai/store'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

type RouteContext = { params: Promise<{ path: string[] }> }

function jsonError(message: string, status: number) {
  return NextResponse.json({ error: message }, { status })
}

async function readVersion(request: Request) {
  try {
    const body = (await request.json()) as { version?: unknown }
    return typeof body?.version === 'number' ? body.version : undefined
  } catch {
    return undefined
  }
}

async function renderJob(request: Request, parts: string[]) {
  const [, id, action] = parts
  if (!isValidJobId(id)) return jsonError('Unknown job', 404)

  if (parts.length === 2 && request.method === 'GET') {
    const state = await readState(id)
    if (!state) return jsonError('Unknown job (it may have expired or the server restarted)', 404)
    return NextResponse.json(publicJob(state), { headers: { 'Cache-Control': 'no-store' } })
  }

  if (parts.length === 3 && action === 'step' && request.method === 'POST') {
    if (crossOrigin(request)) return jsonError('Forbidden', 403)
    try {
      const state = await stepJob(id, await readVersion(request))
      return NextResponse.json(publicJob(state), { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      if (err instanceof JobError) return jsonError(err.message, err.status)
      console.error('step failed:', err)
      return jsonError('The render step failed', 500)
    }
  }

  if (parts.length === 3 && action === 'cancel' && request.method === 'POST') {
    if (crossOrigin(request)) return jsonError('Forbidden', 403)
    const state = await readState(id)
    if (!state) return jsonError('Unknown job (it may have expired or the server restarted)', 404)
    const cancelled = await requestCancel(id, state)
    return cancelled
      ? NextResponse.json(publicJob(cancelled), { headers: { 'Cache-Control': 'no-store' } })
      : jsonError('Unknown job (it may have expired or the server restarted)', 404)
  }

  if (parts.length === 3 && request.method === 'GET') {
    const outputs: Record<string, { name: string; mime: string; ext: string }> = {
      video: { name: 'out.mp4', mime: 'video/mp4', ext: '.mp4' },
      srt: { name: 'out.srt', mime: 'application/x-subrip', ext: '.srt' },
      thumb: { name: 'out_thumb.jpg', mime: 'image/jpeg', ext: '.jpg' },
    }
    const output = outputs[action]
    if (!output) return jsonError('Not found', 404)
    const filePath = path.join(/*turbopackIgnore: true*/ jobDir(id), output.name)
    let stat: fs.Stats
    try {
      stat = await fsp.stat(/*turbopackIgnore: true*/ filePath)
      if (!stat.isFile()) throw new Error('not a file')
    } catch {
      return jsonError('Not found', 404)
    }
    const headers = new Headers({
      'Content-Type': output.mime,
      'Accept-Ranges': 'bytes',
      'Cache-Control': 'private, no-cache',
      'X-Content-Type-Options': 'nosniff',
    })
    if (new URL(request.url).searchParams.get('download') === '1') {
      const label = action === 'video' ? `whiteboard-video${output.ext}` : `whiteboard-video-${action}${output.ext}`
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

  return jsonError('Not found', 404)
}

async function aiJob(request: Request, parts: string[]) {
  const [, , id, action, itemId] = parts
  if (!isValidAiJobId(id)) return jsonError('Unknown generation job', 404)

  if (parts.length === 3 && request.method === 'GET') {
    const job = await readAiJob(id)
    if (!job) {
      return jsonError('Unknown generation job (it may have expired or the server restarted)', 404)
    }
    return NextResponse.json(publicAiJob(job), { headers: { 'Cache-Control': 'no-store' } })
  }

  if (parts.length === 4 && request.method === 'POST' && ['step', 'retry', 'cancel'].includes(action)) {
    if (crossOrigin(request)) return jsonError('Forbidden', 403)
    try {
      let job
      if (action === 'step') job = await stepAiJob(id, await readVersion(request))
      else if (action === 'retry') {
        let index: number | undefined
        try {
          const body = (await request.json()) as { index?: unknown }
          if (typeof body?.index === 'number' && Number.isInteger(body.index)) index = body.index
        } catch {
          // No body retries all failed items.
        }
        job = await retryAiJob(id, index)
      } else job = await cancelAiJob(id)
      return NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } })
    } catch (err) {
      const fallback = action === 'step' ? 'The generation step failed' : action === 'retry' ? 'Could not retry the generation' : 'Could not cancel the generation'
      return aiErrorResponse(err, fallback)
    }
  }

  if (parts.length === 5 && action === 'image' && request.method === 'GET') {
    if (!isValidAiItemId(itemId)) return jsonError('Unknown generated image', 404)
    const job = await readAiJob(id)
    if (!job || job.kind !== 'images') return jsonError('Unknown generated image', 404)
    const item = job.items.find((entry) => entry.id === itemId)
    if (!item || item.status !== 'done' || !item.file) return jsonError('That image has not been generated yet', 404)
    const file = path.basename(item.file)
    if (file !== item.file || !/^img-[A-Za-z0-9_-]+\.(jpg|png|webp)$/.test(file)) return jsonError('Unknown generated image', 404)
    try {
      const bytes = await fsp.readFile(path.join(aiJobFilesDir(id), file))
      return new Response(new Uint8Array(bytes), {
        headers: { 'Content-Type': item.mime || 'image/png', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      })
    } catch {
      return jsonError('Unknown generated image', 404)
    }
  }

  return jsonError('Not found', 404)
}

async function handle(request: Request, { params }: RouteContext) {
  const { path: parts } = await params
  if (parts[0] === 'jobs' && parts.length >= 2) return renderJob(request, parts)
  if (parts[0] === 'ai' && parts[1] === 'jobs' && parts.length >= 3) return aiJob(request, parts)
  return jsonError('Not found', 404)
}

export const GET = handle
export const POST = handle
