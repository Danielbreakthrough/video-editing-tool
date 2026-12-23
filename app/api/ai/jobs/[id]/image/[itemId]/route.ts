import fsp from 'node:fs/promises'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { aiJobFilesDir, isValidAiItemId, isValidAiJobId, readAiJob } from '@/lib/ai/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string; itemId: string }> },
) {
  const { id, itemId } = await params
  if (!isValidAiJobId(id) || !isValidAiItemId(itemId)) {
    return NextResponse.json({ error: 'Unknown generated image' }, { status: 404 })
  }
  const job = await readAiJob(id)
  if (!job || job.kind !== 'images') return NextResponse.json({ error: 'Unknown generated image' }, { status: 404 })
  const item = job.items.find((entry) => entry.id === itemId)
  if (!item || item.status !== 'done' || !item.file) {
    return NextResponse.json({ error: 'That image has not been generated yet' }, { status: 404 })
  }
  const file = path.basename(item.file)
  if (file !== item.file || !/^img-[A-Za-z0-9_-]+\.(jpg|png|webp)$/.test(file)) {
    return NextResponse.json({ error: 'Unknown generated image' }, { status: 404 })
  }
  try {
    const bytes = await fsp.readFile(path.join(aiJobFilesDir(id), file))
    return new Response(new Uint8Array(bytes), {
      headers: {
        'Content-Type': item.mime || 'image/png',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    })
  } catch {
    return NextResponse.json({ error: 'Unknown generated image' }, { status: 404 })
  }
}
