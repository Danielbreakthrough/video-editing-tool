import { NextResponse } from 'next/server'
import { aiErrorResponse } from '@/lib/ai/http'
import { stepAiJob } from '@/lib/ai/runner'
import { isValidAiJobId } from '@/lib/ai/store'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await params
  if (!isValidAiJobId(id)) return NextResponse.json({ error: 'Unknown generation job' }, { status: 404 })
  let version: number | undefined
  try {
    const body = (await request.json()) as { version?: unknown }
    if (typeof body?.version === 'number') version = body.version
  } catch {
    // No body means "advance from the latest saved checkpoint".
  }
  try {
    const job = await stepAiJob(id, version)
    return NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return aiErrorResponse(err, 'The generation step failed')
  }
}
