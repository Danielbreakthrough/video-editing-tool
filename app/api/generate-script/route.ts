import { NextResponse } from 'next/server'
import { textModelFor } from '@/lib/ai/config'
import { aiErrorResponse, readJsonBody } from '@/lib/ai/http'
import { generateFullScript, parseScriptInput } from '@/lib/ai/text'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const input = parseScriptInput(await readJsonBody(request))
    const result = await generateFullScript(input)
    return NextResponse.json(
      { ...result, provider: input.provider, model: textModelFor(input.provider) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (err) {
    return aiErrorResponse(err, 'Could not generate the script')
  }
}
