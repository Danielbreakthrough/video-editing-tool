import { NextResponse } from 'next/server'
import { AiError } from './config'

export function aiErrorResponse(err: unknown, fallback: string) {
  if (err instanceof AiError) {
    return NextResponse.json({ error: err.message, code: err.code }, { status: err.status, headers: { 'Cache-Control': 'no-store' } })
  }
  console.error('AI request failed:', err)
  return NextResponse.json({ error: fallback }, { status: 500 })
}

export async function readJsonBody(request: Request, maxChars = 64_000): Promise<unknown> {
  let text: string
  try {
    text = await request.text()
  } catch {
    throw new AiError('The request could not be read.', 400, 'bad_request')
  }
  if (text.length > maxChars) throw new AiError('The request is too large.', 413, 'bad_request')
  try {
    return JSON.parse(text)
  } catch {
    throw new AiError('The request must be valid JSON.', 400, 'bad_request')
  }
}
