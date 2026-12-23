import { NextResponse } from 'next/server'
import { textModelFor } from '@/lib/ai/config'
import { aiErrorResponse, readJsonBody } from '@/lib/ai/http'
import { parseSceneRewrite, rewriteScene } from '@/lib/ai/text'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const input = parseSceneRewrite(await readJsonBody(request))
    const scene = await rewriteScene(input)
    return NextResponse.json(
      { ...scene, provider: input.provider, model: textModelFor(input.provider) },
      { headers: { 'Cache-Control': 'no-store' } },
    )
  } catch (err) {
    return aiErrorResponse(err, 'Could not regenerate the scene')
  }
}
