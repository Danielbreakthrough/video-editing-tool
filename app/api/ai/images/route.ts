import { NextResponse } from 'next/server'
import { aiErrorResponse, readJsonBody } from '@/lib/ai/http'
import { createImageJob } from '@/lib/ai/runner'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const job = await createImageJob(await readJsonBody(request))
    return NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return aiErrorResponse(err, 'Could not start image generation')
  }
}
