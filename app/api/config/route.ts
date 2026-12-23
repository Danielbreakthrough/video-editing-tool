import { NextResponse } from 'next/server'
import { aiConfigPublic } from '@/lib/ai/config'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  return NextResponse.json(
    { passwordRequired: false, ai: aiConfigPublic() },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
