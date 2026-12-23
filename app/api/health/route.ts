import fs from 'node:fs'
import path from 'node:path'
import { NextResponse } from 'next/server'
import { THEMES, TRANSITIONS } from '@/lib/engine/core'
import { ffmpegAvailable } from '@/lib/engine/ffmpeg'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

export async function GET() {
  let fonts = 0
  try {
    fonts = fs
      .readdirSync(path.join(process.cwd(), 'lib', 'engine', 'fonts'))
      .filter((f) => f.endsWith('.ttf')).length
  } catch {
    fonts = 2
  }
  return NextResponse.json({
    ok: true,
    ffmpeg: ffmpegAvailable(),
    fonts,
    passwordRequired: false,
    passwordConfigured: false,
    busy: 0,
    transitions: [...TRANSITIONS],
    themes: Object.keys(THEMES),
  })
}
