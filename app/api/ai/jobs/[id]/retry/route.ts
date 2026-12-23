import { NextResponse } from 'next/server'
import { aiErrorResponse } from '@/lib/ai/http'
import { retryAiJob } from '@/lib/ai/runner'
import { isValidAiJobId } from '@/lib/ai/store'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await params
  if (!isValidAiJobId(id)) return NextResponse.json({ error: 'Unknown generation job' }, { status: 404 })
  let index: number | undefined
  try {
    const body = (await request.json()) as { index?: unknown }
    if (typeof body?.index === 'number' && Number.isInteger(body.index)) index = body.index
  } catch {
    // No body means "retry every failed item".
  }
  try {
    const job = await retryAiJob(id, index)
    return NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return aiErrorResponse(err, 'Could not retry the generation')
  }
}
