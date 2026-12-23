import fs from 'node:fs'
import path from 'node:path'
import { MsEdgeTTS, OUTPUT_FORMAT } from 'msedge-tts'
import {
  BANNER_IN,
  HEAD_POP,
  PAGE_TRANS,
  POP_SECS,
  SCENE_PAD,
  SR,
  WRITE_START,
  clamp,
  mulberry32,
  randNormal,
} from './core'
import { duration, runFfmpeg } from './ffmpeg'
import { captionChunks, schedule, type Page, type Script, type ScriptScene } from './layout'

export type SfxEvent = ['click' | 'whoosh' | 'pop' | 'scribble', number, number]

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export async function ttsOne(text: string, voice: string, rate: string, pitch: string, outPath: string) {
  let lastErr: unknown
  for (let attempt = 0; attempt < 3; attempt++) {
    let tts: MsEdgeTTS | null = null
    try {
      tts = new MsEdgeTTS({ connectionTimeoutMs: 15000, synthesisTimeoutMs: 45000 })
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_96KBITRATE_MONO_MP3)
      const { audioStream } = tts.toStream(text, { rate, pitch })
      const chunks: Buffer[] = []
      const timer = setTimeout(() => audioStream.destroy(new Error('tts timeout')), 60_000)
      try {
        for await (const chunk of audioStream as AsyncIterable<Buffer | string>) {
          chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
        }
      } finally {
        clearTimeout(timer)
      }
      const buf = Buffer.concat(chunks)
      if (!buf.length) throw new Error('TTS returned empty audio')
      await fs.promises.writeFile(outPath, buf)
      try {
        tts.close()
      } catch {
        // Socket already closed.
      }
      return
    } catch (err) {
      lastErr = err
      try {
        tts?.close()
      } catch {
        // ignore
      }
      if (attempt < 2) await sleep(1500 * (attempt + 1))
    }
  }
  const message = lastErr instanceof Error ? lastErr.message : String(lastErr)
  throw new Error(`Voice generation failed: ${message}`)
}

function movingAverage(arr: Float32Array, window: number) {
  const out = new Float32Array(arr.length)
  let sum = 0
  for (let i = 0; i < arr.length; i++) {
    sum += arr[i]
    if (i >= window) sum -= arr[i - window]
    out[i] = sum / Math.min(i + 1, window)
  }
  return out
}

function writeWav(samples: Float32Array, outPath: string, vol = 1) {
  const n = samples.length
  const pcm = new Int16Array(n)
  for (let i = 0; i < n; i++) {
    const v = clamp(samples[i] * vol, -1, 1)
    pcm[i] = Math.round(v * 32767)
  }
  const header = Buffer.alloc(44)
  const bytes = n * 2
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + bytes, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20)
  header.writeUInt16LE(1, 22)
  header.writeUInt32LE(SR, 24)
  header.writeUInt32LE(SR * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(bytes, 40)
  fs.writeFileSync(outPath, Buffer.concat([header, Buffer.from(pcm.buffer, pcm.byteOffset, bytes)]))
}

export function synthSfx(total: number, events: SfxEvent[], outPath: string, vol: number) {
  const n = Math.floor(total * SR) + 1
  const out = new Float32Array(n)
  const rng = mulberry32(333)
  const gauss = () => randNormal(rng)
  for (const [kind, t0, dur] of events) {
    const i0 = Math.floor(t0 * SR)
    const m = Math.floor(dur * SR)
    if (m <= 0 || i0 >= n) continue
    const end = Math.min(n, i0 + m)
    const len = end - i0
    if (kind === 'scribble') {
      const rate = 4.5 + rng() * 3
      const hp = new Float32Array(m)
      let prev = gauss()
      for (let i = 0; i < m; i++) {
        const cur = gauss()
        hp[i] = cur - prev
        prev = cur
      }
      const bp = movingAverage(hp, 4)
      for (let i = 0; i < len; i++) {
        const tt = i / SR
        let env = Math.pow(Math.abs(Math.sin(Math.PI * rate * tt)), 0.7) * 0.8 + 0.2
        env *= clamp(tt / 0.03, 0, 1) * clamp((dur - tt) / 0.06, 0, 1)
        out[i0 + i] += bp[i] * env * 0.09
      }
    } else if (kind === 'whoosh') {
      const raw = new Float32Array(m)
      for (let i = 0; i < m; i++) raw[i] = gauss()
      const nz = movingAverage(raw, 24)
      for (let i = 0; i < len; i++) {
        const tt = i / SR
        const env = Math.sin(Math.PI * clamp(tt / dur, 0, 1)) ** 2
        out[i0 + i] += nz[i] * env * 1.6
      }
    } else if (kind === 'pop') {
      let phase = 0
      for (let i = 0; i < len; i++) {
        const tt = i / SR
        const f = 900 * Math.exp(-tt * 18) + 320
        phase += (2 * Math.PI * f) / SR
        out[i0 + i] += Math.sin(phase) * Math.exp(-tt * 28) * 0.28
      }
    } else {
      for (let i = 0; i < len; i++) {
        const tt = i / SR
        out[i0 + i] += gauss() * Math.exp(-tt * 260) * 0.5 + Math.sin(2 * Math.PI * 1600 * tt) * Math.exp(-tt * 90) * 0.3
      }
    }
  }
  writeWav(out, outPath, vol)
}

export interface PlanResult {
  total: number
  captions: [number, number, string][]
  sfx: SfxEvent[]
  audioPath: string
}

function rateFactor(rate: string) {
  const digits = rate.replace(/[^0-9-]/g, '')
  const parsed = Number.parseInt(digits || '0', 10)
  return 1 + (Number.isFinite(parsed) ? parsed : 0) / 100
}

export async function mixAudio(
  narr: string,
  total: number,
  sfxEvents: SfxEvent[],
  data: Script,
  dir: string,
): Promise<string> {
  const inputs = ['-i', narr]
  const chains: string[] = []
  const labels = ['[nar]']
  let idx = 1
  const music = data.music
  const musicPath = music ? path.join(dir, music) : null
  if (musicPath && fs.existsSync(musicPath)) {
    inputs.push('-stream_loop', '-1', '-i', musicPath)
    const mv = clamp(Number(data.music_volume ?? 0.15), 0, 1)
    chains.push(
      `[${idx}:a]aresample=${SR},aformat=channel_layouts=mono,volume=${mv.toFixed(3)},atrim=0:${total.toFixed(3)},afade=t=in:d=1.5,afade=t=out:st=${Math.max(0, total - 2.5).toFixed(3)}:d=2.5[mus]`,
    )
    idx++
    if (data.duck !== false) {
      chains.unshift('[0:a]asplit=2[nar][key]')
      chains.push('[mus][key]sidechaincompress=threshold=0.02:ratio=8:attack=15:release=350[mus2]')
      labels.push('[mus2]')
    } else {
      labels.push('[mus]')
    }
  }
  if (!chains.some((c) => c.startsWith('[0:a]asplit'))) chains.unshift('[0:a]anull[nar]')
  if (data.sfx) {
    const sp = path.join(dir, 'sfx.wav')
    synthSfx(total, sfxEvents, sp, clamp(Number(data.sfx_volume ?? 0.5), 0, 1.5))
    inputs.push('-i', sp)
    chains.push(`[${idx}:a]anull[sfx]`)
    labels.push('[sfx]')
  }
  if (labels.length === 1) return narr
  chains.push(`${labels.join('')}amix=inputs=${labels.length}:duration=first:normalize=0[out]`)
  const out = path.join(dir, 'mixed.wav')
  await runFfmpeg(
    [...inputs, '-filter_complex', chains.join(';'), '-map', '[out]', '-ar', String(SR), '-ac', '1', out],
    300_000,
  )
  return out
}

export async function planAndBuildAudio(
  segs: Page[],
  data: Script,
  dir: string,
  noVoice: boolean,
): Promise<PlanResult> {
  const defaultMode = data.mode || 'then'
  const speed = clamp(Number(data.draw_speed ?? 1), 0.3, 3)
  const transSecs = clamp(Number(data.transition_secs ?? 1), 0.3, 2.5)
  const rateK = rateFactor(data.rate || '+0%')
  let tGlobal = 0
  const wavs: string[] = []
  const captions: [number, number, string][] = []
  const sfx: SfxEvent[] = []
  const banner = (data.banner || '').trim()

  for (let i = 0; i < segs.length; i++) {
    const sg = segs[i]
    const sc: ScriptScene = sg.scene
    sg.mp3 = sg.say && !noVoice ? `s${i}.mp3` : null
    let lead: number
    if (i === 0) lead = banner ? BANNER_IN * 0.7 : 0.3
    else lead = sg.transition === 'scroll' ? PAGE_TRANS : sg.transition === 'cut' ? 0.15 : transSecs
    sg.lead = i > 0 ? lead : 0
    const tWrite0 = lead + (sg.heading ? HEAD_POP : WRITE_START)
    sg.t_head = lead
    let chars = sg.items.reduce((s, it) => s + (it.kind === 'write' ? it.text.length : 0), 0)
    chars += 12 * sg.items.filter((it) => it.kind === 'write' && !it.text).length
    if (sg.items.some((it) => it.kind === 'sketch')) chars += 100
    const mode = sc.mode || defaultMode
    let speech = 0
    if (sg.say) {
      if (sg.mp3) {
        speech = await duration(path.join(dir, sg.mp3))
      } else {
        speech = Math.max(1.5, sg.say.split(/\s+/).filter(Boolean).length / 2.6 / Math.max(0.5, rateK))
      }
    }
    let writeTotal: number
    let speechStart: number
    if (mode === 'then') {
      writeTotal = clamp(chars * 0.055, 1.2, 14.0) / speed
      speechStart = tWrite0 + writeTotal + 0.3
    } else {
      writeTotal = Math.max(clamp(chars * 0.04, 1.0, 14.0) / speed, speech * 0.85)
      speechStart = tWrite0
    }
    const popCount = sg.items.filter((it) => it.kind === 'pop').length
    writeTotal = Math.max(writeTotal, POP_SECS * popCount + 0.5)
    const endAll = schedule(sg.items, tWrite0, writeTotal)
    const extra = sg.outro ? 1.6 : 0
    const hold = sg.page === sg.pages - 1 ? clamp(Number(sc.hold ?? 0), 0, 20) : 0
    const total = Math.max(speechStart + speech + SCENE_PAD, endAll + SCENE_PAD + extra) + hold
    sg.end_all = endAll
    sg.start = tGlobal
    sg.speech_start = speechStart
    sg.speech = speech
    sg.total = total
    if (sg.outro) {
      sg.click_t = endAll + 0.9
      sfx.push(['click', tGlobal + sg.click_t, 0.08])
    }
    if (sg.say) {
      for (const [a, b, c] of captionChunks(sg.say, speechStart, speech)) captions.push([tGlobal + a, tGlobal + b, c])
    }
    if (i > 0 && sg.transition !== 'cut') sfx.push(['whoosh', tGlobal + 0.02, Math.min(0.7, lead)])
    if (sg.heading) sfx.push(['pop', tGlobal + lead, 0.14])
    for (const it of sg.items) {
      const [a, b] = it.t
      if (it.kind === 'pop') sfx.push(['pop', tGlobal + a + 0.05, 0.14])
      else sfx.push(['scribble', tGlobal + a, b - a])
    }
    const wav = path.join(dir, `s${i}.wav`)
    if (!sg.mp3) {
      await runFfmpeg(['-f', 'lavfi', '-i', `anullsrc=r=${SR}:cl=mono`, '-t', total.toFixed(3), wav])
    } else {
      await runFfmpeg([
        '-i',
        path.join(dir, sg.mp3),
        '-af',
        `adelay=${Math.floor(speechStart * 1000)}:all=1,apad=whole_dur=${total.toFixed(3)}`,
        '-ar',
        String(SR),
        '-ac',
        '1',
        '-t',
        total.toFixed(3),
        wav,
      ])
    }
    wavs.push(wav)
    tGlobal += total
  }

  const listPath = path.join(dir, 'list.txt')
  fs.writeFileSync(listPath, wavs.map((w) => `file '${w.replace(/\\/g, '/')}'\n`).join(''))
  const narr = path.join(dir, 'narration.wav')
  await runFfmpeg(['-f', 'concat', '-safe', '0', '-i', listPath, '-c', 'copy', narr], 300_000)
  const audioPath = await mixAudio(narr, tGlobal, sfx, data, dir)
  return { total: tGlobal, captions, sfx, audioPath }
}
