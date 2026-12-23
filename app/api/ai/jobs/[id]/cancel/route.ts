import { NextResponse } from 'next/server'
import { aiErrorResponse } from '@/lib/ai/http'
import { cancelAiJob } from '@/lib/ai/runner'
import { isValidAiJobId } from '@/lib/ai/store'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await params
  if (!isValidAiJobId(id)) return NextResponse.json({ error: 'Unknown generation job' }, { status: 404 })
  try {
    const job = await cancelAiJob(id)
    return NextResponse.json(job, { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    return aiErrorResponse(err, 'Could not cancel the generation')
  }
}
