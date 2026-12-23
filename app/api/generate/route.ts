import { NextResponse } from 'next/server'
import { JobError, createJob } from '@/lib/jobs/runner'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  let form: FormData
  try {
    form = await request.formData()
  } catch {
    return NextResponse.json({ error: 'Expected multipart form data' }, { status: 400 })
  }
  let project: unknown
  try {
    project = JSON.parse(String(form.get('project') ?? '{}'))
  } catch {
    return NextResponse.json({ error: 'Bad project data' }, { status: 400 })
  }
  if (!project || typeof project !== 'object' || Array.isArray(project)) {
    return NextResponse.json({ error: 'Project data must be an object' }, { status: 400 })
  }
  try {
    const state = await createJob(project as Record<string, unknown>, form)
    return NextResponse.json({ id: state.id })
  } catch (err) {
    if (err instanceof JobError) return NextResponse.json({ error: err.message }, { status: err.status })
    console.error('generate failed:', err)
    return NextResponse.json({ error: 'Could not start the render' }, { status: 500 })
  }
}
