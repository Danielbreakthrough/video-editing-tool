import type { Canvas, SKRSContext2D } from '@napi-rs/canvas'
import {
  CELL_BASE,
  clamp,
  ctx2d,
  drawTextBox,
  easeBack,
  easeOut,
  ellipse,
  fontStr,
  imageDataFrom,
  loadImg,
  makeCanvas,
  mulberry32,
  pathPolygon,
  px,
  randInt,
  rgb,
  rgba,
  roundRect,
  shift,
  textW,
  type Env,
  type Img,
  type Kind,
  type RGB,
  type Theme,
} from './core'

type Ctx = SKRSContext2D

function lowFreqNoise(e: Env, seed: number, gw: number, gh: number) {
  const rng = mulberry32(seed)
  const small = makeCanvas(gw, gh)
  const sctx = ctx2d(small)
  const data = new Uint8ClampedArray(gw * gh * 4)
  for (let i = 0; i < gw * gh; i++) {
    const v = Math.floor(rng() * 255)
    data[i * 4] = v
    data[i * 4 + 1] = v
    data[i * 4 + 2] = v
    data[i * 4 + 3] = 255
  }
  sctx.putImageData(imageDataFrom(sctx, gw, gh, data), 0, 0)
  const big = makeCanvas(e.W, e.H)
  const bctx = ctx2d(big)
  bctx.drawImage(small, 0, 0, e.W, e.H)
  return bctx.getImageData(0, 0, e.W, e.H).data
}

export function makeBackground(e: Env, th: Theme): Canvas {
  const { W, H } = e
  const c = makeCanvas(W, H)
  const ctx = ctx2d(c)
  const grad = ctx.createLinearGradient(0, 0, 0, H)
  grad.addColorStop(0, rgb(th.bg_top))
  grad.addColorStop(1, rgb(th.bg_bot))
  ctx.fillStyle = grad
  ctx.fillRect(0, 0, W, H)

  const tex = th.texture
  const id = ctx.getImageData(0, 0, W, H)
  const d = id.data
  const low = tex === 'chalk' || tex === 'fiber' ? lowFreqNoise(e, 7007, 16, 9) : null
  const grain = tex === 'fiber' ? 9 : tex === 'chalk' ? 5 : 2.5
  const amp = tex === 'chalk' ? 22 : tex === 'fiber' ? 14 : 0
  const rng = mulberry32(99)
  for (let y = 0; y < H; y++) {
    const vy = ((y - H / 2) / (H / 2)) ** 2
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4
      const vig = ((x - W / 2) / (W / 2)) ** 2 + vy
      const mul = 1 - 0.05 * vig
      const delta = low ? (low[i] / 255 - 0.5) * amp : 0
      const g = (rng() + rng() + rng() - 1.5) * grain * 1.3
      d[i] = clamp(d[i] * mul + delta + g, 0, 255)
      d[i + 1] = clamp(d[i + 1] * mul + delta + g, 0, 255)
      d[i + 2] = clamp(d[i + 2] * mul + delta + g, 0, 255)
    }
  }
  ctx.putImageData(id, 0, 0)

  ctx.lineCap = 'butt'
  if (tex === 'rule') {
    for (let y = px(e, 190); y < H; y += px(e, 58)) {
      ctx.strokeStyle = 'rgb(205,220,235)'
      ctx.lineWidth = Math.max(1, px(e, 2))
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
      ctx.stroke()
    }
    ctx.strokeStyle = 'rgb(230,150,150)'
    ctx.lineWidth = Math.max(1, px(e, 3))
    ctx.beginPath()
    ctx.moveTo(px(e, 70), px(e, 140))
    ctx.lineTo(px(e, 70), H)
    ctx.stroke()
  } else if (tex === 'grid') {
    const step = Math.max(1, px(e, 36))
    let i = 0
    for (let x = 0; x < W; x += step, i++) {
      ctx.strokeStyle = i % 5 ? 'rgb(60,110,180)' : 'rgb(80,135,205)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, H)
      ctx.stroke()
    }
    i = 0
    for (let y = 0; y < H; y += step, i++) {
      ctx.strokeStyle = i % 5 ? 'rgb(60,110,180)' : 'rgb(80,135,205)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, y)
      ctx.lineTo(W, y)
      ctx.stroke()
    }
  } else if (tex === 'fiber') {
    const count = Math.floor(220 * e.U * e.U) + 40
    for (let k = 0; k < count; k++) {
      const x = randInt(rng, 0, W)
      const y = randInt(rng, 0, H)
      const ln = randInt(rng, px(e, 6), px(e, 28) + 1)
      const f = 0.82 + rng() * 0.13
      const col = shift(th.bg_bot, 0).map((v) => Math.floor(v * f)) as RGB
      ctx.strokeStyle = rgb(col)
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(x, y)
      ctx.lineTo(x + ln, y + randInt(rng, -2, 3))
      ctx.stroke()
    }
  }
  if (tex === 'frame') {
    const fw = Math.max(1, px(e, 14))
    ctx.strokeStyle = th.frame ? rgb(th.frame) : 'rgb(186,192,201)'
    ctx.lineWidth = fw
    ctx.strokeRect(fw / 2, fw / 2, W - fw, H - fw)
    ctx.strokeStyle = 'rgb(214,218,224)'
    ctx.lineWidth = Math.max(1, px(e, 2))
    ctx.strokeRect(fw, fw, W - 2 * fw, H - 2 * fw)
  } else if (tex === 'chalk') {
    const fw = Math.max(1, px(e, 16))
    ctx.strokeStyle = 'rgb(122,82,48)'
    ctx.lineWidth = fw
    ctx.strokeRect(fw / 2, fw / 2, W - fw, H - fw)
    ctx.strokeStyle = 'rgb(92,60,34)'
    ctx.lineWidth = Math.max(1, px(e, 3))
    ctx.strokeRect(fw, fw, W - 2 * fw, H - 2 * fw)
  }
  return c
}

export function fitFont(text: string, start: number, minimum: number, maxw: number, kind: Kind = 'hand') {
  let size = start
  while (textW(text, size, kind) > maxw && size > minimum) size -= 2
  return size
}

export function wrapBanner(text: string, size: number, maxWidth: number) {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (textW(word, size) > maxWidth) {
      if (line) {
        lines.push(line)
        line = ''
      }
      let fragment = ''
      for (const char of word) {
        if (fragment && textW(fragment + char, size) > maxWidth) {
          lines.push(fragment)
          fragment = char
        } else {
          fragment += char
        }
      }
      line = fragment
    } else if (line && textW(`${line} ${word}`, size) > maxWidth) {
      lines.push(line)
      line = word
    } else {
      line = `${line} ${word}`.trim()
    }
  }
  if (line) lines.push(line)
  return lines.length ? lines : ['']
}

export interface Banner {
  img: Canvas
  style: string
  height: number
  lines: string[]
}

export function makeBanner(e: Env, text: string, th: Theme, style: string): Banner {
  const { W } = e
  const maxWidth = W - px(e, 120)
  let size = px(e, 58)
  let lines = wrapBanner(text, size, maxWidth)
  while (lines.length > 2 && size > px(e, 24)) {
    size -= 2
    lines = wrapBanner(text, size, maxWidth)
  }
  if (lines.length > 1) {
    // Two lines are allowed; more than that means the banner text is very long.
  }
  const tw = Math.floor(Math.max(...lines.map((l) => textW(l, size))))
  const bh = px(e, 92 + Math.max(0, lines.length - 1) * 30)
  const img = makeCanvas(W, bh + px(e, 12))
  const ctx = ctx2d(img)
  const lineH = size + px(e, 2)
  const drawBlock = (fill: string, cx: number) => {
    const startY = bh / 2 - ((lines.length - 1) * lineH) / 2
    lines.forEach((l, i) => drawTextBox(ctx, l, cx, startY + i * lineH, size, 'hand', fill, 'center', 'middle'))
  }

  if (style === 'tag') {
    const pw = Math.min(W - px(e, 40), tw + px(e, 90))
    const x0 = Math.floor((W - pw) / 2)
    const shadow = makeCanvas(img.width, img.height)
    const sctx = ctx2d(shadow)
    roundRect(sctx, x0, px(e, 8), pw, bh + px(e, 6), bh / 2)
    sctx.fillStyle = 'rgba(0,0,0,0.275)'
    sctx.fill()
    ctx.save()
    ctx.filter = `blur(${Math.max(1, px(e, 6))}px)`
    ctx.drawImage(shadow, 0, 0)
    ctx.restore()
    roundRect(ctx, x0, 0, pw, bh, bh / 2)
    ctx.fillStyle = rgb(th.banner_bg)
    ctx.fill()
    ellipse(ctx, x0 + px(e, 26), bh / 2 - px(e, 7), x0 + px(e, 40), bh / 2 + px(e, 7), rgb(th.accent))
    drawBlock(rgb(th.banner_fg), W / 2 + px(e, 10))
  } else if (style === 'marker') {
    const pw = Math.min(W - px(e, 30), tw + px(e, 110))
    const x0 = Math.floor((W - pw) / 2)
    ctx.globalAlpha = 235 / 255
    pathPolygon(ctx, [
      [x0 + px(e, 10), px(e, 14)],
      [x0 + pw, px(e, 6)],
      [x0 + pw - px(e, 16), bh - px(e, 4)],
      [x0, bh + px(e, 2)],
    ])
    ctx.fillStyle = rgb(th.highlight)
    ctx.fill()
    ctx.globalAlpha = 1
    ctx.strokeStyle = rgb(th.accent)
    ctx.lineWidth = px(e, 6)
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(x0 + px(e, 30), bh - px(e, 2))
    ctx.lineTo(x0 + pw - px(e, 40), bh - px(e, 10))
    ctx.stroke()
    ctx.lineCap = 'butt'
    const textCol = th.texture === 'chalk' || th.texture === 'grid' ? 'rgb(30,30,30)' : rgb(th.ink)
    drawBlock(textCol, W / 2)
  } else {
    ctx.fillStyle = rgb(th.banner_bg)
    ctx.fillRect(0, 0, W, bh)
    ctx.fillStyle = rgb(th.accent)
    ctx.fillRect(0, bh - px(e, 7), W, px(e, 7))
    drawBlock(rgb(th.banner_fg), W / 2)
  }
  return { img, style, height: img.height, lines }
}

export function pasteBanner(e: Env, ctx: Ctx, banner: Banner, p: number, y: number) {
  const { W } = e
  if (p >= 1) {
    ctx.drawImage(banner.img, 0, y)
    return
  }
  if (banner.style === 'tag') {
    const k = easeBack(p)
    ctx.drawImage(banner.img, 0, Math.round(y - (banner.height + y) * (1 - k)))
  } else if (banner.style === 'marker') {
    const rx = Math.max(1, Math.floor(W * easeOut(p)))
    ctx.drawImage(banner.img, 0, 0, rx, banner.height, 0, y, rx, banner.height)
  } else {
    const k = easeOut(p)
    ctx.drawImage(banner.img, Math.round(-W * (1 - k)), y)
  }
}

export function makeHeading(e: Env, title: string, chip: string, th: Theme) {
  const pad = px(e, 18)
  const cSize = px(e, 26)
  const cw = chip ? Math.floor(textW(chip, cSize, 'sans')) + px(e, 22) : 0
  const maxTitleWidth = Math.max(px(e, 120), e.W - cw - pad * 4 - px(e, 40))
  const tSize = title ? fitFont(title, px(e, 36), px(e, 22), maxTitleWidth, 'hand') : px(e, 36)
  const tw = title ? Math.floor(textW(title, tSize, 'hand')) : 0
  const h = px(e, 54)
  let w = (title ? tw + pad * 2 : 0) + (chip ? cw + (title ? px(e, 10) : 0) : 0)
  w = Math.max(w, px(e, 40))
  const img = makeCanvas(w + px(e, 8), h + px(e, 8))
  const ctx = ctx2d(img)
  const sh = makeCanvas(img.width, img.height)
  const sctx = ctx2d(sh)
  roundRect(sctx, px(e, 3), px(e, 6), w, h - 1, px(e, 14))
  sctx.fillStyle = 'rgba(0,0,0,0.235)'
  sctx.fill()
  ctx.save()
  ctx.filter = `blur(${Math.max(1, px(e, 4))}px)`
  ctx.drawImage(sh, 0, 0)
  ctx.restore()
  let x = 0
  if (title) {
    roundRect(ctx, 0, 0, tw + pad * 2, h, px(e, 14))
    ctx.fillStyle = rgb(th.head_bg)
    ctx.fill()
    drawTextBox(ctx, title, pad, (h - px(e, 36) * 1.25) / 2, tSize, 'hand', rgb(th.head_fg), 'left', 'top')
    x = tw + pad * 2 + px(e, 10)
  }
  if (chip) {
    roundRect(ctx, x, px(e, 8), cw, h - px(e, 16), px(e, 12))
    ctx.fillStyle = rgb(th.accent)
    ctx.fill()
    drawTextBox(ctx, chip, x + px(e, 11), (h - px(e, 26) * 1.2) / 2, cSize, 'sans', '#fff', 'left', 'top')
  }
  return img
}

export function parseMarkup(text: string) {
  const flags = new Set<string>()
  let out = text
  while (out && '*~!-+'.includes(out[0])) {
    flags.add(out[0])
    out = out.slice(1)
  }
  return { flags, text: out.trim() }
}

export interface LineImage {
  img: Canvas
  text: string
}

export function makeLine(
  e: Env,
  raw: string,
  th: Theme,
  startSize: number,
  maxw: number,
  opts: { markup?: boolean; color?: RGB; minimum?: number; kind?: Kind } = {},
): LineImage {
  const markup = opts.markup !== false
  const parsed = markup ? parseMarkup(raw) : { flags: new Set<string>(), text: raw.trim() }
  const flags = parsed.flags
  const text = parsed.text
  const kind = opts.kind ?? 'hand'
  let minimum = opts.minimum ?? px(e, 24)
  const bullet = flags.has('-') || flags.has('+')
  let size = startSize
  let bw = bullet ? Math.floor(size * 0.75) : 0
  while (textW(text, size, kind) + bw > maxw && size > minimum) {
    size -= 2
    bw = bullet ? Math.floor(size * 0.75) : 0
  }
  minimum = Math.max(8, minimum)
  const tw = Math.floor(textW(text, size, kind)) + px(e, 20) + bw
  const hh = Math.floor(size * 1.45)
  const img = makeCanvas(Math.max(tw, 4), hh)
  const ctx = ctx2d(img)
  const col = opts.color ?? (flags.has('*') ? th.accent : flags.has('~') ? th.alt : th.ink)
  if (flags.has('!')) {
    ctx.globalAlpha = 150 / 255
    pathPolygon(ctx, [
      [bw, size * 0.42],
      [tw - px(e, 4), size * 0.36],
      [tw, size * 1.18],
      [bw + px(e, 4), size * 1.24],
    ])
    ctx.fillStyle = rgb(th.highlight)
    ctx.fill()
    ctx.globalAlpha = 1
  }
  if (flags.has('-')) {
    const r = size * 0.12
    const cy = size * 0.78
    ellipse(ctx, size * 0.25 - r, cy - r, size * 0.25 + r, cy + r, rgb(col))
  }
  if (flags.has('+')) {
    const s = size
    ctx.strokeStyle = rgb(th.alt)
    ctx.lineWidth = Math.max(2, Math.floor(s * 0.09))
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(s * 0.08, s * 0.72)
    ctx.lineTo(s * 0.26, s * 0.92)
    ctx.lineTo(s * 0.58, s * 0.42)
    ctx.stroke()
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'butt'
  }
  drawTextBox(ctx, text, bw + px(e, 6), 0, size, kind, rgb(col), 'left', 'top')
  if (flags.has('*')) {
    const y = Math.floor(size * 1.25)
    ctx.strokeStyle = rgb(col)
    ctx.lineWidth = Math.max(2, px(e, 5))
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'
    ctx.beginPath()
    ctx.moveTo(bw + px(e, 4), y)
    ctx.lineTo(bw + ((tw - bw) * 0.5), y + px(e, 4))
    ctx.lineTo(tw - px(e, 6), y)
    ctx.stroke()
    ctx.lineJoin = 'miter'
    ctx.lineCap = 'butt'
  }
  return { img, text }
}

export function wrapText(text: string, size: number, maxw: number, kind: Kind = 'hand') {
  const out: string[] = []
  for (const para of text.split('\n')) {
    let cur = ''
    for (const word of para.split(/\s+/).filter(Boolean)) {
      const trial = `${cur} ${word}`.trim()
      if (textW(trial, size, kind) <= maxw) {
        cur = trial
      } else {
        if (cur) out.push(cur)
        cur = word
      }
    }
    if (cur) out.push(cur)
  }
  return out
}

export function wrapSans(text: string, size: number, maxw: number) {
  const out: string[] = []
  let cur = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const trial = `${cur} ${word}`.trim()
    if (textW(trial, size, 'sans') <= maxw || !cur) cur = trial
    else {
      out.push(cur)
      cur = word
    }
  }
  if (cur) out.push(cur)
  return out
}

export function captionImage(e: Env, text: string) {
  const { W, H } = e
  const size = px(e, 30)
  const lines = wrapSans(text, size, Math.floor(W * 0.8))
  const lh = Math.floor(size * 1.3)
  const w = Math.floor(Math.max(...lines.map((t) => textW(t, size, 'sans')))) + px(e, 36)
  const h = lh * lines.length + px(e, 18)
  const img = makeCanvas(w, h)
  const ctx = ctx2d(img)
  roundRect(ctx, 0, 0, w, h, px(e, 12))
  ctx.fillStyle = 'rgba(12,14,20,0.745)'
  ctx.fill()
  lines.forEach((t, k) => {
    drawTextBox(ctx, t, w / 2, px(e, 8) + k * lh, size, 'sans', '#fff', 'center', 'top')
  })
  // height is also used by callers for placement
  void H
  return { img, width: w, height: h }
}

export interface Watermark {
  img: Canvas
  opacity: number
}

export async function makeWatermark(e: Env, data: { logo?: string; handle?: string; watermark_opacity?: number }): Promise<Watermark | null> {
  const logo = data.logo
  const handle = (data.handle ?? '').trim().slice(0, 40)
  if (!logo && !handle) return null
  const op = clamp(Number(data.watermark_opacity ?? 0.8), 0.1, 1)
  const parts: Canvas[] = []
  if (logo) {
    const im = await loadImg(e, logo)
    if (im) {
      const k = px(e, 52) / Math.max(1, im.height)
      const w = Math.max(1, Math.floor(im.width * k))
      const pc = makeCanvas(w, px(e, 52))
      ctx2d(pc).drawImage(im as any, 0, 0, w, px(e, 52))
      parts.push(pc)
    }
  }
  if (handle) {
    const size = px(e, 24)
    const tw = Math.floor(textW(handle, size, 'sans')) + px(e, 20)
    const t = makeCanvas(tw, px(e, 52))
    const d = ctx2d(t)
    roundRect(d, 0, px(e, 8), tw - 1, px(e, 36), px(e, 18))
    d.fillStyle = 'rgba(0,0,0,0.43)'
    d.fill()
    drawTextBox(d, handle, px(e, 10), px(e, 12), size, 'sans', '#fff', 'left', 'top')
    parts.push(t)
  }
  const w = parts.reduce((s, p) => s + p.width, 0) + px(e, 8) * (parts.length - 1)
  const out = makeCanvas(Math.max(1, w), px(e, 52))
  const octx = ctx2d(out)
  let x = 0
  for (const p of parts) {
    octx.drawImage(p, x, 0)
    x += p.width + px(e, 8)
  }
  return { img: out, opacity: op }
}

export async function loadPhoto(e: Env, name: string, rw: number, rh: number): Promise<Canvas | null> {
  const im = await loadImg(e, name)
  if (!im) return null
  const w = im.width
  const h = im.height
  const s = Math.max((rw * 1.18) / w, (rh * 1.18) / h)
  const tw = Math.max(1, Math.floor(w * s) + 1)
  const th = Math.max(1, Math.floor(h * s) + 1)
  const c = makeCanvas(tw, th)
  ctx2d(c).drawImage(im as any, 0, 0, tw, th)
  return c
}

export async function makeHand(e: Env, customName?: string): Promise<Canvas> {
  if (customName) {
    const im = await loadImg(e, customName)
    if (im) {
      const size = px(e, 460)
      const k = size / Math.max(1, im.width, im.height)
      const w = Math.max(1, Math.floor(im.width * k))
      const h = Math.max(1, Math.floor(im.height * k))
      const c = makeCanvas(w, h)
      ctx2d(c).drawImage(im as any, 0, 0, w, h)
      return c
    }
  }
  const S = 3
  const N = 560
  const big = makeCanvas(N * S, N * S)
  const d = ctx2d(big)
  const skin = 'rgb(244,200,165)'
  const edge = 'rgb(176,124,96)'
  const P = (v: number) => v * S
  const seg = (a: [number, number], b: [number, number], w: number, fill: string) => {
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const ln = Math.hypot(dx, dy)
    const nx = (-dy / ln) * w
    const ny = (dx / ln) * w
    d.fillStyle = fill
    pathPolygon(d, [
      [P(a[0] + nx), P(a[1] + ny)],
      [P(b[0] + nx), P(b[1] + ny)],
      [P(b[0] - nx), P(b[1] - ny)],
      [P(a[0] - nx), P(a[1] - ny)],
    ])
    d.fill()
    for (const [cx, cy] of [a, b]) {
      ellipse(d, P(cx - w), P(cy - w), P(cx + w), P(cy + w), fill)
    }
  }
  seg([290, 290], [640, 640], 62, 'rgb(52,73,128)')
  seg([22, 22], [58, 58], 5, 'rgb(35,35,45)')
  seg([58, 58], [250, 250], 13, 'rgb(40,110,220)')
  seg([250, 250], [290, 290], 11, 'rgb(30,30,40)')
  for (const [grow, col] of [
    [5, edge],
    [0, skin],
  ] as const) {
    ellipse(d, P(205 - grow), P(215 - grow), P(385 + grow), P(395 + grow), col)
    seg([250, 235], [150, 160], 17 + grow, col)
    seg([235, 275], [165, 205], 16 + grow, col)
    seg([265, 215], [190, 125], 16 + grow, col)
  }
  seg([22, 22], [58, 58], 5, 'rgb(35,35,45)')
  seg([58, 58], [125, 125], 13, 'rgb(40,110,220)')
  const size = px(e, 460)
  const out = makeCanvas(size, size)
  const octx = ctx2d(out)
  octx.drawImage(big, 0, 0, size, size)
  return out
}

export interface SketchPrep {
  color: Canvas
  line: Canvas
  cells: [number, number][]
  order: number[]
  pos: [number, number]
  size: [number, number]
  cell: number
}

export async function prepSketch(e: Env, name: string, region: [number, number, number, number]): Promise<SketchPrep | null> {
  const src = await loadImg(e, name)
  if (!src) return null
  const w0 = src.width
  const h0 = src.height
  const base = makeCanvas(w0, h0)
  const bctx = ctx2d(base)
  bctx.fillStyle = '#fff'
  bctx.fillRect(0, 0, w0, h0)
  bctx.drawImage(src as any, 0, 0)
  const [rx0, ry0, rx1, ry1] = region
  const rw = rx1 - rx0
  const rh = ry1 - ry0
  const s = Math.min(rw / w0, rh / h0)
  const w = Math.max(1, Math.floor(w0 * s))
  const h = Math.max(1, Math.floor(h0 * s))
  const color = makeCanvas(w, h)
  const cctx = ctx2d(color)
  cctx.drawImage(base, 0, 0, w, h)
  const colorData = cctx.getImageData(0, 0, w, h).data

  const gn = new Float32Array(w * h)
  const grayData = new Uint8ClampedArray(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const r = colorData[i * 4]
    const g = colorData[i * 4 + 1]
    const b = colorData[i * 4 + 2]
    const l = 0.299 * r + 0.587 * g + 0.114 * b
    gn[i] = l
    const v = Math.round(l)
    grayData[i * 4] = v
    grayData[i * 4 + 1] = v
    grayData[i * 4 + 2] = v
    grayData[i * 4 + 3] = 255
  }
  const grayCanvas = makeCanvas(w, h)
  const gctx = ctx2d(grayCanvas)
  gctx.putImageData(imageDataFrom(gctx, w, h, grayData), 0, 0)
  const blurCanvas = makeCanvas(w, h)
  const blctx = ctx2d(blurCanvas)
  blctx.filter = `blur(${Math.max(0.5, 2.5 * e.U)}px)`
  blctx.drawImage(grayCanvas, 0, 0)
  blctx.filter = 'none'
  const blData = blctx.getImageData(0, 0, w, h).data

  const lineData = new Uint8ClampedArray(w * h * 4)
  const alpha = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const g = gn[i]
    const bl = blData[i * 4]
    const sk = clamp((g * 255) / (bl + 1), 0, 255)
    const a = Math.max(clamp((255 - sk) * 3, 0, 255), clamp((80 - g) * 3, 0, 255))
    alpha[i] = Math.round(a)
    const t = a / 255
    lineData[i * 4] = Math.round(255 + (35 - 255) * t)
    lineData[i * 4 + 1] = Math.round(255 + (35 - 255) * t)
    lineData[i * 4 + 2] = Math.round(255 + (45 - 255) * t)
    lineData[i * 4 + 3] = 255
  }
  const line = makeCanvas(w, h)
  const lctx = ctx2d(line)
  lctx.putImageData(imageDataFrom(lctx, w, h, lineData), 0, 0)

  const cell = Math.max(6, px(e, CELL_BASE))
  const cells: [number, number][] = []
  for (let cy = 0; cy < h; cy += cell) {
    for (let cx = 0; cx < w; cx += cell) {
      let count = 0
      const yEnd = Math.min(h, cy + cell)
      const xEnd = Math.min(w, cx + cell)
      for (let yy = cy; yy < yEnd; yy++) {
        for (let xx = cx; xx < xEnd; xx++) {
          if (alpha[yy * w + xx] > 60) count++
        }
      }
      if (count >= 4) cells.push([cx, cy])
    }
  }
  const gridCount = (Math.floor(w / cell) + 1) * (Math.floor(h / cell) + 1)
  if (cells.length > 0.7 * gridCount) {
    // Busy photos make sketch reveal look noisy; the caption still plays.
  }
  if (!cells.length) cells.push([0, 0])
  const n = cells.length
  const pxArr = new Float32Array(n)
  const pyArr = new Float32Array(n)
  for (let i = 0; i < n; i++) {
    pxArr[i] = cells[i][0] + cell / 2
    pyArr[i] = cells[i][1] + cell / 2
  }
  const left = new Uint8Array(n).fill(1)
  let cur = 0
  let best = Infinity
  for (let i = 0; i < n; i++) {
    const v = pxArr[i] + pyArr[i]
    if (v < best) {
      best = v
      cur = i
    }
  }
  const order: number[] = []
  for (let step = 0; step < n; step++) {
    order.push(cur)
    left[cur] = 0
    let found = false
    for (let i = 0; i < n; i++) {
      if (left[i]) {
        found = true
        break
      }
    }
    if (!found) break
    let bestD = Infinity
    let next = cur
    const cx = pxArr[cur]
    const cy = pyArr[cur]
    for (let i = 0; i < n; i++) {
      if (!left[i]) continue
      const dx = pxArr[i] - cx
      const dy = pyArr[i] - cy
      const dist = dx * dx + dy * dy
      if (dist < bestD) {
        bestD = dist
        next = i
      }
    }
    cur = next
  }
  const x0 = rx0 + Math.floor((rw - w) / 2)
  const y0 = ry0 + Math.floor((rh - h) / 2)
  return { color, line, cells, order, pos: [x0, y0], size: [w, h], cell }
}

export function makeStoryBackground(e: Env, sceneIndex: number, visualCue = ''): Canvas {
  const { W, H } = e
  const cue = visualCue.toLowerCase()
  const has = (words: string[]) => words.some((w) => cue.includes(w))
  const isNight = has(['night', 'moon', 'star', 'dark', 'midnight'])
  const isWater = has(['sea', 'ocean', 'river', 'lake', 'boat', 'water', 'wave'])
  const isForest = has(['forest', 'woods', 'garden', 'tree', 'jungle'])
  const isCity = has(['city', 'town', 'street', 'market', 'building'])
  let sky: RGB
  let mid: RGB
  let ground: RGB
  if (isNight) {
    sky = [28, 45, 82]
    mid = [92, 104, 132]
    ground = [57, 76, 94]
  } else if (isWater) {
    sky = [91, 166, 197]
    mid = [196, 222, 213]
    ground = [58, 137, 164]
  } else if (isForest) {
    sky = [105, 170, 197]
    mid = [188, 213, 166]
    ground = [65, 119, 86]
  } else if (isCity) {
    sky = [115, 177, 201]
    mid = [224, 216, 184]
    ground = [112, 128, 137]
  } else {
    const palette: [RGB, RGB, RGB][] = [
      [[107, 175, 205], [210, 226, 196], [91, 148, 101]],
      [[118, 169, 201], [226, 217, 184], [122, 148, 108]],
      [[102, 166, 196], [205, 224, 209], [89, 139, 120]],
    ]
    ;[sky, mid, ground] = palette[sceneIndex % palette.length]
  }
  const bw = W + px(e, 80)
  const bh = H + px(e, 40)
  const split = Math.floor(bh * 0.64)
  const image = makeCanvas(bw, bh)
  const d = ctx2d(image)
  const g1 = d.createLinearGradient(0, 0, 0, split)
  g1.addColorStop(0, rgb(sky))
  g1.addColorStop(1, rgb(mid))
  d.fillStyle = g1
  d.fillRect(0, 0, bw, split)
  const g2 = d.createLinearGradient(0, split, 0, bh)
  g2.addColorStop(0, rgb(mid))
  g2.addColorStop(1, rgb(ground))
  d.fillStyle = g2
  d.fillRect(0, split, bw, bh - split)
  const horizon = Math.floor(bh * 0.67)

  if (!isNight) {
    const sunX = Math.floor(bw * (sceneIndex % 2 ? 0.72 : 0.25))
    ellipse(d, sunX - px(e, 42), px(e, 55), sunX + px(e, 42), px(e, 139), 'rgb(248,222,153)')
    for (const [cloudX, cloudY] of [
      [bw * 0.28, bh * 0.22],
      [bw * 0.72, bh * 0.3],
    ] as const) {
      const r = px(e, 27)
      ellipse(d, cloudX - r * 2, cloudY - r, cloudX + r * 2, cloudY + r, 'rgb(238,244,235)')
      ellipse(d, cloudX - r, cloudY - r * 1.6, cloudX + r, cloudY + r * 0.6, 'rgb(238,244,235)')
    }
  }
  if (isWater) {
    const waterY = Math.floor(bh * 0.62)
    d.fillStyle = rgb(ground)
    d.fillRect(0, waterY, bw, bh - waterY)
    for (let row = 0; row < 6; row++) {
      const y = waterY + px(e, 24 + row * 42)
      d.strokeStyle = 'rgb(142,195,196)'
      d.lineWidth = Math.max(1, px(e, 2))
      d.beginPath()
      const step = Math.max(1, px(e, 20))
      const amp = px(e, 4)
      const period = Math.max(1, px(e, 100))
      for (let x = 0, i = 0; x <= bw + px(e, 20); x += step, i++) {
        const yy = y + Math.round(Math.sin(x / period + row) * amp)
        if (i === 0) d.moveTo(x, yy)
        else d.lineTo(x, yy)
      }
      d.stroke()
    }
  } else if (isCity) {
    for (let index = 0; index < 8; index++) {
      const buildingW = px(e, 92 + (index % 3) * 18)
      const x = Math.floor((index * bw) / 8) - px(e, 8)
      const height = px(e, 120 + ((index * 47) % 110))
      const y = horizon - height
      d.fillStyle = index % 2 ? 'rgb(101,120,135)' : 'rgb(123,137,145)'
      d.fillRect(x, y, buildingW, horizon + px(e, 25) - y)
      d.fillStyle = 'rgb(231,219,171)'
      for (let wy = y + px(e, 22); wy < horizon; wy += px(e, 34)) {
        for (let wx = x + px(e, 14); wx < x + buildingW - px(e, 8); wx += px(e, 28)) {
          d.fillRect(wx, wy, px(e, 9), px(e, 13))
        }
      }
    }
  } else if (isForest) {
    pathPolygon(d, [
      [0, horizon],
      [bw * 0.18, horizon - px(e, 80)],
      [bw * 0.45, horizon + px(e, 10)],
      [bw * 0.7, horizon - px(e, 95)],
      [bw, horizon - px(e, 12)],
      [bw, bh],
      [0, bh],
    ])
    d.fillStyle = rgb(ground)
    d.fill()
    for (let index = 0; index < 7; index++) {
      const x = Math.floor(((index + 0.5) * bw) / 7)
      const trunkTop = horizon - px(e, 80 + ((index * 31) % 95))
      d.fillStyle = 'rgb(82,91,70)'
      d.fillRect(x - px(e, 8), trunkTop, px(e, 16), bh - trunkTop)
      ellipse(d, x - px(e, 54), trunkTop - px(e, 52), x + px(e, 54), trunkTop + px(e, 36), 'rgb(74,126,88)')
    }
  } else {
    pathPolygon(d, [
      [0, horizon + px(e, 30)],
      [bw * 0.22, horizon - px(e, 60)],
      [bw * 0.46, horizon + px(e, 16)],
      [bw * 0.74, horizon - px(e, 75)],
      [bw, horizon + px(e, 5)],
      [bw, bh],
      [0, bh],
    ])
    d.fillStyle = rgb(ground)
    d.fill()
    pathPolygon(d, [
      [0, horizon + px(e, 95)],
      [bw * 0.3, horizon + px(e, 24)],
      [bw * 0.56, horizon + px(e, 104)],
      [bw * 0.84, horizon + px(e, 31)],
      [bw, horizon + px(e, 88)],
      [bw, bh],
      [0, bh],
    ])
    d.fillStyle = rgb(shift(ground, -18))
    d.fill()
  }
  if (isNight) {
    d.fillStyle = 'rgb(242,229,181)'
    for (let index = 0; index < 22; index++) {
      const x = (index * px(e, 173) + px(e, 51)) % bw
      const y = (index * px(e, 79) + px(e, 33)) % Math.max(1, Math.floor(bh * 0.55))
      const r = Math.max(1, px(e, index % 3 ? 2 : 3))
      ellipse(d, x - r, y - r, x + r, y + r, 'rgb(242,229,181)')
    }
    ellipse(d, bw - px(e, 240), px(e, 70), bw - px(e, 160), px(e, 150), 'rgb(237,227,192)')
  }
  return image
}

export interface StoryCue {
  character_id?: string
  image: string
  action?: string
  position?: string
  scale?: number
  entrance?: string
  exit?: string
}

export interface Sprite {
  cue: StoryCue
  canvas: Canvas
}

export async function prepareStorySprites(e: Env, staging: StoryCue[] | undefined): Promise<Sprite[]> {
  if (!staging?.length) return []
  const { W, H } = e
  const count = Math.max(1, staging.length)
  const maxWidth = W * (count === 1 ? 0.46 : 0.34)
  const maxHeight = H * 0.64
  const prepared: Sprite[] = []
  for (const cue of staging) {
    const im = await loadImg(e, String(cue.image ?? ''))
    if (!im) continue
    const scale = clamp(Number(cue.scale ?? 1.0), 0.55, 1.25)
    const fit = Math.min(maxWidth / Math.max(1, im.width), maxHeight / Math.max(1, im.height)) * scale
    const w = Math.max(1, Math.floor(im.width * fit))
    const h = Math.max(1, Math.floor(im.height * fit))
    const c = makeCanvas(w, h)
    ctx2d(c).drawImage(im as any, 0, 0, w, h)
    prepared.push({ cue, canvas: c })
  }
  return prepared
}

export function drawStorySprites(e: Env, ctx: Ctx, sprites: Sprite[], ts: number, total: number, sceneIndex: number) {
  const { W, H } = e
  sprites.forEach(({ cue, canvas: source }, index) => {
    const enter = easeOut(ts / 0.7)
    const exitStyle = cue.exit ?? 'fade'
    const exitProgress = clamp((total - ts) / 0.65, 0, 1)
    let opacity = enter
    if (exitStyle === 'fade') opacity = Math.min(opacity, exitProgress)
    if (opacity <= 0.01) return
    let sw = source.width
    let sh = source.height
    if (cue.entrance === 'pop' && ts < 0.4) {
      const popScale = 0.72 + 0.28 * easeOut(ts / 0.4)
      sw = Math.max(1, Math.floor(source.width * popScale))
      sh = Math.max(1, Math.floor(source.height * popScale))
    }
    const position = cue.position ?? 'center'
    const xRatio = position === 'left' ? 0.25 : position === 'right' ? 0.75 : 0.5
    let x = Math.floor(W * xRatio - sw / 2)
    let y = H - px(e, 42) - sh
    const action = String(cue.action ?? '').toLowerCase()
    const progress = clamp(ts / Math.max(total, 0.1), 0, 1)
    const phase = ts * 1.3 + index * 1.7 + sceneIndex * 0.3
    if (['jump', 'leap', 'hop'].some((w) => action.includes(w))) y -= Math.floor(Math.abs(Math.sin(progress * Math.PI * 2)) * px(e, 24))
    else if (['fly', 'float', 'soar', 'hover'].some((w) => action.includes(w))) y -= Math.floor(Math.sin(phase * 1.4) * px(e, 13))
    else y -= Math.floor(Math.sin(phase) * px(e, 5))
    if (['walk', 'run', 'move', 'travel', 'approach'].some((w) => action.includes(w))) {
      x += Math.floor(Math.sin(phase * 0.8) * px(e, 16))
    }
    const entrance = cue.entrance ?? 'fade'
    const entranceOffset = Math.floor((1 - enter) * W * 0.22)
    if (entrance === 'slide-left') x -= entranceOffset
    else if (entrance === 'slide-right') x += entranceOffset
    if ((exitStyle === 'slide-left' || exitStyle === 'slide-right') && total - ts < 0.65) {
      const exitOffset = Math.floor((1 - exitProgress) * W * 0.2)
      x += exitStyle === 'slide-left' ? -exitOffset : exitOffset
    }
    ctx.save()
    ctx.globalAlpha = clamp(opacity, 0, 1)
    ctx.drawImage(source, x, y, sw, sh)
    ctx.restore()
  })
}

export type { Img, Ctx }
export { fontStr, rgba, easeBack }
