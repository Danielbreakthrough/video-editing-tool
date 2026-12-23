import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { Readable } from 'node:stream'
import { NextResponse } from 'next/server'
import { JobError, createJob, stepJob } from '@/lib/jobs/runner'
import { THEMES, TRANSITIONS } from '@/lib/engine/core'
import { ffmpegAvailable } from '@/lib/engine/ffmpeg'
import { aiConfigPublic, textModelFor } from '@/lib/ai/config'
import { generateSceneImage, parseImageRequest } from '@/lib/ai/image'
import { cancelAiJob, createImageJob, createScriptJob, publicAiJob, retryAiJob, stepAiJob } from '@/lib/ai/runner'
import { generateFullScript, parseSceneRewrite, parseScriptInput, rewriteScene } from '@/lib/ai/text'
import { aiErrorResponse, readJsonBody } from '@/lib/ai/http'
import { isValidJobId, jobDir, publicJob, readState, requestCancel } from '@/lib/jobs/store'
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

async function renderCreation(request: Request) {
  if (crossOrigin(request)) return jsonError('Forbidden', 403)
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return jsonError('Expected multipart form data', 400)
  }
  let project: unknown
  try {
    project = JSON.parse(String(form.get('project') ?? '{}'))
  } catch {
    return jsonError('Bad project data', 400)
  }
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    return jsonError('Project data must be an object', 400)
  }
  try {
    const state = await createJob(project as Record<string, unknown>, form)
    return NextResponse.json({ id: state.id })
  } catch (err) {
    if (err instanceof JobError) return jsonError(err.message, err.status)
    console.error('generate failed:', err)
    return jsonError('Could not start the render', 500)
  }
}

async function aiCreation(request: Request, route: string) {
  if (crossOrigin(request)) return jsonError('Forbidden', 403)
  try {
    const body = await readJsonBody(request)
    if (route === 'ai/image') {
      const imageRequest = parseImageRequest(body)
      const image = await generateSceneImage(imageRequest)
      return new Response(new Uint8Array(image.bytes), {
        headers: {
          'Content-Type': image.mime,
          'Cache-Control': 'no-store',
          'X-AI-Provider': image.provider,
          'X-AI-Model': image.model,
        },
      })
    }
    if (route === 'ai/images') {
      const job = await createImageJob(body)
      return NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (route === 'ai/script') {
      const job = await createScriptJob(body)
      return NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } })
    }
    if (route === 'ai/scene') {
      const input = parseSceneRewrite(body)
      const scene = await rewriteScene(input)
      return NextResponse.json(
        { ...scene, provider: input.provider, model: textModelFor(input.provider) },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    if (route === 'generate-script') {
      const input = parseScriptInput(body)
      const result = await generateFullScript(input)
      return NextResponse.json(
        { ...result, provider: input.provider, model: textModelFor(input.provider) },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    return jsonError('Not found', 404)
  } catch (err) {
    const fallback = route === 'ai/image'
      ? 'Could not generate the image'
      : route === 'ai/images'
        ? 'Could not start image generation'
        : route === 'ai/script'
          ? 'Could not start script generation'
          : route === 'ai/scene'
            ? 'Could not regenerate the scene'
            : 'Could not generate the script'
    return aiErrorResponse(err, fallback)
  }
}

async function health() {
  let fonts = 0
  try {
    fonts = fs.readdirSync(path.join(process.cwd(), 'lib', 'engine', 'fonts')).filter((file) => file.endsWith('.ttf')).length
  } catch {
    fonts = 2
  }
  return NextResponse.json({
    ok: true,
    ffmpeg: ffmpegAvailable(),
    fonts,
    passwordRequired: false,
    passwordConfigured: false,
    busy: 0,
    transitions: [...TRANSITIONS],
    themes: Object.keys(THEMES),
  })
}

async function handle(request: Request, { params }: RouteContext) {
  const { path: parts } = await params
  const route = parts.join('/')
  if (request.method === 'GET') {
    if (route === 'health') return health()
    if (route === 'config') {
      return NextResponse.json(
        { passwordRequired: false, ai: aiConfigPublic() },
        { headers: { 'Cache-Control': 'no-store' } },
      )
    }
    if (parts[0] === 'jobs' && parts.length >= 2) return renderJob(request, parts)
    if (parts[0] === 'ai' && parts[1] === 'jobs' && parts.length >= 3) return aiJob(request, parts)
  }
  if (request.method === 'POST') {
    if (route === 'auth') return NextResponse.json({ ok: true })
    if (route === 'generate') return renderCreation(request)
    if (['generate-script', 'ai/image', 'ai/images', 'ai/scene', 'ai/script'].includes(route)) {
      return aiCreation(request, route)
    }
    if (parts[0] === 'jobs' && parts.length >= 2) return renderJob(request, parts)
    if (parts[0] === 'ai' && parts[1] === 'jobs' && parts.length >= 3) return aiJob(request, parts)
  }
  return jsonError('Not found', 404)
}

export const GET = handle
export const POST = handle
