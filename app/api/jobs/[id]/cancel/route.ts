import { NextResponse } from 'next/server'
import { isValidJobId, publicJob, readState, requestCancel } from '@/lib/jobs/store'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await params
  if (!isValidJobId(id)) return NextResponse.json({ error: 'Unknown job' }, { status: 404 })
  const state = await readState(id)
  if (!state) return NextResponse.json({ error: 'Unknown job' }, { status: 404 })
  const result = await requestCancel(id, state)
  return NextResponse.json(publicJob(result ?? state), { headers: { 'Cache-Control': 'no-store' } })
}
