import { NextResponse } from 'next/server'
import { isValidJobId, publicJob, readState } from '@/lib/jobs/store'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (!isValidJobId(id)) return NextResponse.json({ error: 'Unknown job' }, { status: 404 })
  const state = await readState(id)
  if (!state) {
    return NextResponse.json({ error: 'Unknown job (it may have expired or the server restarted)' }, { status: 404 })
  }
  return NextResponse.json(publicJob(state), { headers: { 'Cache-Control': 'no-store' } })
}
