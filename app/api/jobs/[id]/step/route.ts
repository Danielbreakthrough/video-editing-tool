import { NextResponse } from 'next/server'
import { JobError, stepJob } from '@/lib/jobs/runner'
import { isValidJobId, publicJob } from '@/lib/jobs/store'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  const { id } = await params
  if (!isValidJobId(id)) return NextResponse.json({ error: 'Unknown job' }, { status: 404 })
  let version: number | undefined
  try {
    const body = (await request.json()) as { version?: unknown }
    if (typeof body?.version === 'number') version = body.version
  } catch {
    // No body means "advance from the latest saved checkpoint".
  }
  try {
    const state = await stepJob(id, version)
    return NextResponse.json(publicJob(state), { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    if (err instanceof JobError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('step failed:', err)
    return NextResponse.json({ error: 'The render step failed' }, { status: 500 })
  }
}
