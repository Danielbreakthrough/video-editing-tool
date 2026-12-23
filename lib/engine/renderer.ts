import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import path from 'node:path'
import type { Canvas, SKRSContext2D } from '@napi-rs/canvas'
import type { SfxEvent } from './audio'
import {
  BANNER_IN,
  FPS,
  HAND_TIP,
  clamp,
  copyCanvas,
  ctx2d,
  easeBack,
  easeOut,
  ellipse,
  loadImg,
  makeCanvas,
  px,
  rgb,
  type Env,
  type Theme,
} from './core'
import {
  captionImage,
  drawStorySprites,
  loadPhoto,
  makeBackground,
  makeBanner,
  makeHand,
  makeHeading,
  makeWatermark,
  pasteBanner,
  prepareStorySprites,
  makeStoryBackground,
  type Banner,
  type SketchPrep,
  type Sprite,
  type Watermark,
} from './draw'
import { Fx, scrollTransition } from './fx'
import { FFMPEG } from './ffmpeg'
import type { Page, PopItem, Script, SketchItem } from './layout'

export interface SegmentPlan {
  lead: number
  t_head: number
  total: number
  end_all: number
  start: number
  speech_start: number
  speech: number
  click_t: number | null
  itemTimes: [number, number][]
  transition: string
  say: string
  label: string
  heading: [string, string] | null
  outro: boolean
}

export interface PlanFile {
  total: number
  captions: [number, number, string][]
  sfx: SfxEvent[]
  audio: string
  segments: SegmentPlan[]
  width: number
  height: number
  warnings: string[]
}

export interface RenderState {
  segIndex: number
  frameIndex: number
  chunkSeq: number
  hp: [number, number] | null
  capI: number
  thumbDone: boolean
  framesDone: number
  totalFrames: number
}

export function applyPlan(segs: Page[], plan: PlanFile) {
  segs.forEach((sg, i) => {
    const sp = plan.segments[i]
    if (!sp) return
    sg.lead = sp.lead
    sg.t_head = sp.t_head
    sg.total = sp.total
    sg.end_all = sp.end_all
    sg.start = sp.start
    sg.speech_start = sp.speech_start
    sg.speech = sp.speech
    sg.speech_start = sp.speech_start
    sg.transition = sp.transition
    sg.say = sp.say
    sg.label = sp.label
    sg.heading = sp.heading
    if (sp.outro) sg.outro = true
    sg.click_t = sp.click_t ?? undefined
    sg.items.forEach((it, k) => {
      const t = sp.itemTimes[k]
      if (t) it.t = [t[0], t[1]]
    })
  })
}

export function totalFramesFor(segs: Page[]) {
  return segs.reduce((s, sg) => s + Math.round((sg.total ?? 0) * FPS), 0)
}

export function buildPlanFile(
  segs: Page[],
  total: number,
  captions: [number, number, string][],
  sfx: SfxEvent[],
  audio: string,
  e: Env,
  warnings: string[],
): PlanFile {
  return {
    total,
    captions,
    sfx,
    audio,
    width: e.W,
    height: e.H,
    warnings,
    segments: segs.map((sg) => ({
      lead: sg.lead ?? 0,
      t_head: sg.t_head ?? 0,
      total: sg.total ?? 0,
      end_all: sg.end_all ?? 0,
      start: sg.start ?? 0,
      speech_start: sg.speech_start ?? 0,
      speech: sg.speech ?? 0,
      click_t: sg.click_t ?? null,
      itemTimes: sg.items.map((it) => [it.t[0], it.t[1]] as [number, number]),
      transition: sg.transition,
      say: sg.say,
      label: sg.label,
      heading: sg.heading,
      outro: !!sg.outro,
    })),
  }
}

function spawnChunk(outPath: string, W: number, H: number) {
  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    `${W}x${H}`,
    '-r',
    String(FPS),
    '-i',
    '-',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    outPath,
  ]
  const proc = spawn(FFMPEG, args, { stdio: ['pipe', 'ignore', 'pipe'] }) as unknown as ChildProcessWithoutNullStreams
  let stderr = ''
  proc.stderr.on('data', (d) => {
    stderr += String(d)
    if (stderr.length > 20000) stderr = stderr.slice(-10000)
  })
  return { proc, getStderr: () => stderr }
}

async function writeFrame(proc: ChildProcessWithoutNullStreams, pixels: Uint8ClampedArray) {
  const buf = Buffer.from(pixels.buffer, pixels.byteOffset, pixels.byteLength)
  if (!proc.stdin.write(buf)) await once(proc.stdin, 'drain')
}

async function closeChunk(proc: ChildProcessWithoutNullStreams, getStderr: () => string) {
  proc.stdin.end()
  const [code] = (await once(proc, 'close')) as [number]
  if (code !== 0) throw new Error(`ffmpeg failed while encoding video: ${getStderr().trim().split('\n').slice(-4).join(' ')}`)
}

export interface ChunkResult {
  state: RenderState
  framesRendered: number
  finished: boolean
  warnings: string[]
}

interface SegmentAssets {
  heading: Canvas | null
  storyBg: Canvas | null
  sprites: Sprite[]
  photo: { big: Canvas; top: number; zoomIn: boolean } | null
  strip: Canvas | null
  sk: SketchItem | null
  sketchCanvas: Canvas | null
  sketchCtx: SKRSContext2D | null
  sketchRevealed: number
  total: number
  nFrames: number
  firstT: number
  handUntil: number
  outroBtn: PopItem | null
}

export async function renderChunk(opts: {
  e: Env
  th: Theme
  script: Script
  segs: Page[]
  plan: PlanFile
  state: RenderState
  dir: string
  budgetMs: number
  startedAt: number
  shouldCancel?: () => boolean
}): Promise<ChunkResult> {
  const { e, th, script, segs, plan, dir } = opts
  const { W, H } = e
  const state: RenderState = {
    ...opts.state,
    hp: opts.state.hp ? [opts.state.hp[0], opts.state.hp[1]] : null,
  }
  const warnings: string[] = []
  const budget = opts.budgetMs
  const elapsed = () => Date.now() - opts.startedAt

  const bg = makeBackground(e, th)
  const storyMode = !!script.story_mode
  const style = script.banner_style || 'ribbon'
  const bannerText = storyMode ? '' : (script.banner || '').trim()
  const banner: Banner | null = bannerText ? makeBanner(e, bannerText, th, style) : null
  const by = px(e, 22)
  const band = banner ? by + banner.height : 0
  const staticBg = copyCanvas(bg)
  if (banner) pasteBanner(e, ctx2d(staticBg), banner, 1, by)
  const hand = script.hand ? await makeHand(e, script.hand_image) : null
  const tip: [number, number] = [HAND_TIP[0] * e.U, HAND_TIP[1] * e.U]
  const off: [number, number] = [W + px(e, 80), H + px(e, 80)]
  const fx = new Fx(e, th)
  const capImgs = new Map<number, { img: Canvas; width: number; height: number }>()
  const wm: Watermark | null = await makeWatermark(e, script)
  const showProgress = !!script.progress_bar
  const showCaps = !!script.captions
  const captions = plan.captions
  const totalAll = plan.total
  const thumbSeg = segs.findIndex((s) => s.scene.thumbnail)
  const thumbTarget = thumbSeg >= 0 ? thumbSeg : null
  const framesDir = path.join(dir, 'frames')
  const chunksDir = path.join(dir, 'chunks')
  fs.mkdirSync(framesDir, { recursive: true })
  fs.mkdirSync(chunksDir, { recursive: true })

  const frameCanvas = makeCanvas(W, H)
  const fctx = ctx2d(frameCanvas)
  const outCanvas = makeCanvas(W, H)
  const octx = ctx2d(outCanvas)
  const scratchCanvas = makeCanvas(W, H)
  const sctx = ctx2d(scratchCanvas)

  const loadPixels = async (rel: string) => {
    const img = await loadImg(e, rel)
    if (!img) return null
    const c = makeCanvas(W, H)
    const cctx = ctx2d(c)
    cctx.drawImage(img as any, 0, 0)
    return cctx.getImageData(0, 0, W, H).data
  }

  let chunkLaunched = false
  let proc: ChildProcessWithoutNullStreams | null = null
  let getStderr = () => ''
  let framesRendered = 0
  let finished = false

  const ensureChunk = () => {
    if (chunkLaunched) return
    const outPath = path.join(chunksDir, `chunk-${String(state.chunkSeq).padStart(4, '0')}.mp4`)
    const spawned = spawnChunk(outPath, W, H)
    proc = spawned.proc
    getStderr = spawned.getStderr
    chunkLaunched = true
  }

  // Per-segment helpers bound to the current segment.
  let seg: Page | null = null
  let assets: SegmentAssets | null = null
  let Apix: Uint8ClampedArray | null = null

  const backdrop = (ctx: SKRSContext2D, ts: number) => {
    if (!seg || !assets) return
    const si = state.segIndex
    if (assets.storyBg) {
      const sb = assets.storyBg
      const maxX = Math.max(0, sb.width - W)
      const maxY = Math.max(0, sb.height - H)
      const progress = clamp(ts / Math.max(assets.total, 0.1), 0, 1)
      const x = Math.round(maxX * (si % 2 === 0 ? progress : 1 - progress))
      const y = Math.round(maxY * (0.35 + 0.3 * Math.sin(progress * Math.PI)))
      ctx.drawImage(sb, x, y, W, H, 0, 0, W, H)
      return
    }
    if (assets.photo) {
      const { big, top: ptop, zoomIn } = assets.photo
      const rw = W
      const rh = H - ptop
      const k = zoomIn ? 1.0 + (0.15 * ts) / assets.total : 1.15 - (0.15 * ts) / assets.total
      const cw = Math.min(big.width, (rw * 1.18) / k)
      const ch = Math.min(big.height, (rh * 1.18) / k)
      const cx = big.width / 2
      const cy = big.height / 2
      const sx = Math.trunc(cx - cw / 2)
      const sy = Math.trunc(cy - ch / 2)
      const sw = Math.trunc(cx + cw / 2) - sx
      const sh = Math.trunc(cy + ch / 2) - sy
      ctx.drawImage(bg, 0, 0)
      ctx.drawImage(big, sx, sy, sw, sh, 0, ptop, rw, rh)
      if (assets.strip && seg.strip_y !== undefined) ctx.drawImage(assets.strip, 0, seg.strip_y)
      if (banner) ctx.drawImage(banner.img, 0, by)
      return
    }
    ctx.drawImage(staticBg, 0, 0)
  }

  const setupSegment = async (si: number) => {
    const sg = segs[si]
    seg = sg
    const heading = sg.heading ? makeHeading(e, sg.heading[0], sg.heading[1], th) : null
    const storyBg = storyMode ? makeStoryBackground(e, si, sg.scene.visual_cue ?? '') : null
    const sprites = storyMode ? await prepareStorySprites(e, sg.scene.staging) : []
    let photo: SegmentAssets['photo'] = null
    if (sg.photo) {
      const ptop = Math.max(band, sg.photo.top)
      const big = await loadPhoto(e, sg.photo.name, W, H - ptop)
      if (big) photo = { big, top: ptop, zoomIn: sg.photo.zoom_in }
    }
    let strip: Canvas | null = null
    if (sg.strip_y !== undefined) {
      const sh = Math.max(1, H - sg.strip_y)
      strip = makeCanvas(W, sh)
      const stctx = ctx2d(strip)
      const grad = stctx.createLinearGradient(0, 0, 0, sh)
      for (let i = 0; i <= 12; i++) {
        const t = i / 12
        const a = clamp(t * 1.6, 0, 1) * (190 / 255)
        grad.addColorStop(t, `rgba(8,10,16,${a})`)
      }
      stctx.fillStyle = grad
      stctx.fillRect(0, 0, W, sh)
    }
    const sk = (sg.items.find((it) => it.kind === 'sketch') as SketchItem | undefined) ?? null
    let sketchCanvas: Canvas | null = null
    let sketchCtx: SKRSContext2D | null = null
    if (sk) {
      const prep: SketchPrep = sk.prep
      sketchCanvas = makeCanvas(prep.size[0], prep.size[1])
      sketchCtx = ctx2d(sketchCanvas)
      sketchCtx.fillStyle = '#fff'
      sketchCtx.fillRect(0, 0, prep.size[0], prep.size[1])
    }
    const firstT = sg.items.length ? Math.min(...sg.items.map((it) => it.t[0])) : sg.end_all ?? 0
    const handUntil = (sg.end_all ?? 0) + (sg.outro ? 1.2 : 0)
    const outroBtn = (sg.items.find((it) => it.kind === 'pop' && it.img2) as PopItem | undefined) ?? null
    assets = {
      heading,
      storyBg,
      sprites,
      photo,
      strip,
      sk,
      sketchCanvas,
      sketchCtx,
      sketchRevealed: 0,
      total: sg.total ?? 0,
      nFrames: Math.round((sg.total ?? 0) * FPS),
      firstT,
      handUntil,
      outroBtn,
    }
    Apix = null
  }

  let stop = false
  while (state.segIndex < segs.length && !stop) {
    if (!seg) {
      await setupSegment(state.segIndex)
      if (!assets) break
    }
    const a = assets!
    const sg = seg!
    const si = state.segIndex

    if (state.frameIndex >= a.nFrames) {
      // Already complete (defensive when resuming exactly on a boundary).
      state.segIndex++
      state.frameIndex = 0
      state.hp = null
      seg = null
      assets = null
      continue
    }

    for (let fi = state.frameIndex; fi < a.nFrames; fi++) {
      if (opts.shouldCancel?.()) {
        stop = true
        break
      }
      if (framesRendered > 0 && elapsed() > budget) {
        stop = true
        break
      }
      ensureChunk()
      const ts = fi / FPS
      const tg = (sg.start ?? 0) + ts

      // ---- content ----
      if (si === 0 && banner && tg < BANNER_IN) {
        fctx.drawImage(bg, 0, 0)
        pasteBanner(e, fctx, banner, tg / BANNER_IN, by)
      } else {
        backdrop(fctx, ts)
      }
      if (storyMode) drawStorySprites(e, fctx, a.sprites, ts, a.total, si)
      if (a.heading && ts >= (sg.t_head ?? 0)) {
        const p = (ts - (sg.t_head ?? 0)) / 0.45
        const k = easeBack(p)
        const hx = px(e, 70)
        const hy = banner ? band + px(e, 14) : px(e, 24)
        const x = p < 1 ? Math.trunc(hx - (a.heading.width + hx + px(e, 20)) * (1 - k)) : hx
        fctx.drawImage(a.heading, x, hy)
      }
      let pen: [number, number] | null = null
      if (a.sk && a.sketchCanvas && a.sketchCtx) {
        const prep = a.sk.prep
        const [sa, sb] = a.sk.t
        const [x0, y0] = prep.pos
        const [pw, phh] = prep.size
        fctx.save()
        fctx.beginPath()
        const rx = x0 - px(e, 14)
        const ry = y0 - px(e, 14)
        const rw = pw + px(e, 28)
        const rh2 = phh + px(e, 28)
        fctx.roundRect(rx, ry, rw, rh2, px(e, 18))
        fctx.fillStyle = rgb(th.card)
        fctx.fill()
        fctx.strokeStyle = 'rgb(190,195,200)'
        fctx.lineWidth = Math.max(1, px(e, 3))
        fctx.stroke()
        fctx.restore()
        const n = prep.order.length
        const p = clamp((ts - sa) / (sb - sa), 0, 1)
        const kcount = Math.trunc(p * n)
        const cell = prep.cell
        while (a.sketchRevealed < kcount) {
          const [cx, cy] = prep.cells[prep.order[a.sketchRevealed]]
          a.sketchCtx.drawImage(prep.line, cx, cy, cell, cell, cx, cy, cell, cell)
          a.sketchRevealed++
        }
        const col = clamp((ts - sb) / 0.8, 0, 1)
        fctx.drawImage(a.sketchCanvas, x0, y0)
        if (col > 0) {
          fctx.save()
          fctx.globalAlpha = col
          fctx.drawImage(prep.color, x0, y0, pw, phh)
          fctx.restore()
        }
        if (sa <= ts && ts <= sb) {
          const [cx, cy] = prep.cells[prep.order[Math.min(Math.max(a.sketchRevealed - 1, 0), n - 1)]]
          pen = [x0 + cx + cell / 2, y0 + cy + cell / 2]
        }
      }
      for (const it of sg.items) {
        if (it.kind === 'sketch') continue
        const [ia, ib] = it.t
        if (ts < ia) continue
        const p = Math.min(1, (ts - ia) / (ib - ia))
        if (it.kind === 'pop') {
          let im = it.img
          if (a.outroBtn === it && ts >= (sg.click_t ?? 1e9) && it.img2) im = it.img2
          const s = easeBack(p)
          if (s > 0.03) {
            if (p >= 1) {
              fctx.drawImage(im, it.cx - Math.floor(im.width / 2), it.cy - Math.floor(im.height / 2))
            } else {
              const sw = Math.max(1, Math.trunc(im.width * s))
              const sh = Math.max(1, Math.trunc(im.height * s))
              fctx.drawImage(im, it.cx - Math.floor(sw / 2), it.cy - Math.floor(sh / 2), sw, sh)
            }
          }
          if (p < 1) pen = [it.cx, it.cy]
        } else if (it.dir === 'v') {
          const ry = Math.max(1, Math.trunc(it.img.height * p))
          fctx.drawImage(it.img, 0, 0, it.img.width, ry, it.x, it.y, it.img.width, ry)
          if (p < 1) pen = [it.x + it.img.width / 2, it.y + ry]
        } else {
          const rx = Math.max(1, Math.trunc(it.img.width * p))
          fctx.drawImage(it.img, 0, 0, rx, it.img.height, it.x, it.y, rx, it.img.height)
          if (p < 1) pen = [it.x + rx, it.y + it.img.height * (0.6 + 0.12 * Math.sin(ts * 38))]
        }
      }
      if (a.outroBtn && (sg.end_all ?? 0) <= ts && ts <= a.handUntil) {
        pen = [a.outroBtn.cx + px(e, 30), a.outroBtn.cy + px(e, 10)]
      }

      let contentCanvas: Canvas = frameCanvas
      if (si > 0 && ts < (sg.lead ?? 0)) {
        if (!Apix) Apix = await loadPixels('frames/last.png')
        if (Apix) {
          const Bpix = fctx.getImageData(0, 0, W, H).data
          const p = ts / (sg.lead ?? 1)
          if (sg.transition === 'scroll') {
            contentCanvas = scrollTransition(e, Apix, Bpix, p, band)
          } else {
            contentCanvas = fx.apply(sg.transition, Apix, Bpix, p)
            if (band) ctx2d(contentCanvas).drawImage(frameCanvas, 0, 0, W, band, 0, 0, W, band)
          }
        }
      }

      const isLastFrame = fi === a.nFrames - 1
      if (isLastFrame) {
        const last = copyCanvas(contentCanvas)
        await fs.promises.writeFile(path.join(framesDir, 'last.png'), last.toBuffer('image/png'))
        if (!state.thumbDone && (thumbTarget === si || (thumbTarget === null && si === 0))) {
          const tw = W >= H ? 1280 : 720
          const th2 = Math.round((tw * H) / W)
          const tc = makeCanvas(tw, th2)
          ctx2d(tc).drawImage(contentCanvas, 0, 0, W, H, 0, 0, tw, th2)
          await fs.promises.writeFile(path.join(dir, 'out_thumb.jpg'), tc.toBuffer('image/jpeg', 92))
          state.thumbDone = true
        }
      }

      // ---- overlays ----
      octx.drawImage(contentCanvas, 0, 0)
      if (hand && ts >= a.firstT && (si === 0 || ts >= (sg.lead ?? 0))) {
        const target = pen
        let pos: [number, number] | null = null
        if (ts <= a.handUntil && target !== null) {
          state.hp =
            state.hp === null
              ? [target[0], target[1]]
              : [state.hp[0] + (target[0] - state.hp[0]) * 0.45, state.hp[1] + (target[1] - state.hp[1]) * 0.45]
          const k = easeOut((ts - a.firstT) / 0.35)
          pos = [off[0] + (state.hp[0] - off[0]) * k, off[1] + (state.hp[1] - off[1]) * k]
        } else if (state.hp !== null) {
          const k = easeOut((ts - a.handUntil) / 0.5)
          if (k < 1) pos = [state.hp[0] + (off[0] - state.hp[0]) * k, state.hp[1] + (off[1] - state.hp[1]) * k]
        }
        if (pos) {
          octx.drawImage(hand, Math.trunc(pos[0] - tip[0]), Math.trunc(pos[1] - tip[1]))
        }
      } else if (!hand && pen !== null) {
        const r = px(e, 7)
        ellipse(octx, pen[0] - r, pen[1] - r, pen[0] + r, pen[1] + r, rgb(th.accent))
      }
      if (showCaps) {
        while (state.capI < captions.length && captions[state.capI][1] < tg) state.capI++
        if (state.capI < captions.length && captions[state.capI][0] <= tg) {
          let ci = capImgs.get(state.capI)
          if (!ci) {
            ci = captionImage(e, captions[state.capI][2])
            capImgs.set(state.capI, ci)
            if (capImgs.size > 8) {
              const oldest = Math.min(...Array.from(capImgs.keys()))
              capImgs.delete(oldest)
            }
          }
          octx.drawImage(ci.img, Math.floor((W - ci.width) / 2), H - ci.height - px(e, 22))
        }
      }
      if (wm) {
        octx.save()
        octx.globalAlpha = wm.opacity
        octx.drawImage(wm.img, W - wm.img.width - px(e, 26), H - wm.img.height - px(e, 22) - (showCaps ? px(e, 70) : 0))
        octx.restore()
      }
      if (showProgress) {
        octx.fillStyle = rgb(th.accent)
        octx.fillRect(0, H - px(e, 6), Math.trunc((W * tg) / totalAll), px(e, 6))
      }
      if (si === 0 && ts < 0.4) {
        sctx.drawImage(outCanvas, 0, 0)
        octx.globalAlpha = 1
        if (storyMode) backdrop(octx, 0)
        else octx.drawImage(bg, 0, 0)
        octx.globalAlpha = ts / 0.4
        octx.drawImage(scratchCanvas, 0, 0)
        octx.globalAlpha = 1
      }
      if (tg > totalAll - 0.6) {
        const k = clamp((tg - (totalAll - 0.6)) / 0.6, 0, 1)
        if (storyMode) {
          sctx.clearRect(0, 0, W, H)
          backdrop(sctx, ts)
          octx.globalAlpha = k
          octx.drawImage(scratchCanvas, 0, 0)
        } else {
          octx.globalAlpha = k
          octx.drawImage(bg, 0, 0)
        }
        octx.globalAlpha = 1
      }

      const pixels = octx.getImageData(0, 0, W, H).data
      await writeFrame(proc!, pixels)
      framesRendered++
      state.framesDone++
      state.frameIndex = fi + 1
      if (isLastFrame) {
        state.segIndex = si + 1
        state.frameIndex = 0
        state.hp = null
        seg = null
        assets = null
        Apix = null
        if (elapsed() > budget) stop = true
        break
      }
      if (elapsed() > budget) stop = true
      state.frameIndex = fi + 1
    }
    if (stop) break
  }

  if (chunkLaunched && proc) {
    await closeChunk(proc, getStderr)
    state.chunkSeq++
  }
  if (state.segIndex >= segs.length) {
    // Remove the temporary last-frame scratch file; it is no longer needed.
    finished = true
  }
  return { state, framesRendered, finished, warnings }
}
