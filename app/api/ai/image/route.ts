import { NextResponse } from 'next/server'
import { aiErrorResponse, readJsonBody } from '@/lib/ai/http'
import { generateSceneImage, parseImageRequest } from '@/lib/ai/image'
import { crossOrigin } from '@/lib/server/request'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 60

export async function POST(request: Request) {
  if (crossOrigin(request)) return NextResponse.json({ error: 'Forbidden' }, { status: 403 })
  try {
    const imageRequest = parseImageRequest(await readJsonBody(request))
    const image = await generateSceneImage(imageRequest)
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        'Content-Type': image.mime,
        'Cache-Control': 'no-store',
        'X-AI-Provider': image.provider,
        'X-AI-Model': image.model,
      },
    })
  } catch (err) {
    return aiErrorResponse(err, 'Could not generate the image')
  }
}
