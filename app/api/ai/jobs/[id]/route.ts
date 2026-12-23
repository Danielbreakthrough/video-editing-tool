import { NextResponse } from 'next/server'
import { publicAiJob } from '@/lib/ai/runner'
import { isValidAiJobId, readAiJob } from '@/lib/ai/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isValidAiJobId(id)) return NextResponse.json({ error: 'Unknown generation job' }, { status: 404 })
  const job = await readAiJob(id)
  if (!job) {
    return NextResponse.json(
      { error: 'Unknown generation job (it may have expired or the server restarted)' },
      { status: 404 },
    )
  }
  return NextResponse.json(publicAiJob(job), { headers: { 'Cache-Control': 'no-store' } })
}
