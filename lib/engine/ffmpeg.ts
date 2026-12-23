import { spawn } from 'node:child_process'
import fs from 'node:fs'
import ffmpegStatic from 'ffmpeg-static'
import ffprobeStatic from 'ffprobe-static'

export const FFMPEG: string = (ffmpegStatic as unknown as string) || 'ffmpeg'
export const FFPROBE: string = ffprobeStatic?.path || 'ffprobe'

export function ffmpegAvailable() {
  return fs.existsSync(/*turbopackIgnore: true*/ FFMPEG) || FFMPEG === 'ffmpeg'
}

export interface RunResult {
  code: number
  stdout: string
  stderr: string
}

export function runCapture(bin: string, args: string[], timeoutMs = 120_000): Promise<RunResult> {
  return new Promise((resolve, reject) => {
    const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      proc.kill('SIGKILL')
    }, timeoutMs)
    proc.stdout.on('data', (d) => {
      stdout += String(d)
      if (stdout.length > 200_000) stdout = stdout.slice(-100_000)
    })
    proc.stderr.on('data', (d) => {
      stderr += String(d)
      if (stderr.length > 200_000) stderr = stderr.slice(-100_000)
    })
    proc.on('error', (err) => {
      clearTimeout(timer)
      reject(err)
    })
    proc.on('close', (code, signal) => {
      clearTimeout(timer)
      resolve({ code: code ?? (signal ? 1 : 0), stdout, stderr })
    })
  })
}

export async function runFfmpeg(args: string[], timeoutMs = 120_000) {
  const res = await runCapture(FFMPEG, ['-y', '-hide_banner', ...args], timeoutMs)
  if (res.code !== 0) {
    const tail = res.stderr.trim().split('\n').slice(-8).join('\n')
    throw new Error(`ffmpeg failed: ${tail || `exit ${res.code}`}`)
  }
  return res
}

export async function duration(path: string): Promise<number> {
  const res = await runCapture(FFPROBE, [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'csv=p=0',
    path,
  ])
  if (res.code !== 0) throw new Error(`ffprobe failed for ${path}: ${res.stderr.trim().slice(-200)}`)
  const value = Number.parseFloat(res.stdout.trim())
  if (!Number.isFinite(value)) throw new Error(`ffprobe returned no duration for ${path}`)
  return value
}
