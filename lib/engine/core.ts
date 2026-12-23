import { createCanvas, GlobalFonts, loadImage, type Canvas, type SKRSContext2D } from '@napi-rs/canvas'
import path from 'node:path'
import fs from 'node:fs'

export const FPS = 30
export const SR = 44100

export const BANNER_IN = 0.8
export const HEAD_POP = 0.45
export const WRITE_START = 0.25
export const SCENE_PAD = 0.8
export const PAGE_TRANS = 0.6
export const POP_SECS = 0.4
export const HAND_TIP: [number, number] = [18, 18]
export const CELL_BASE = 14

export const TRANSITIONS = [
  'erase',
  'ink',
  'page',
  'iris',
  'slide',
  'zoom',
  'blinds',
  'split',
  'flip',
  'dissolve',
  'cut',
] as const
export type TransitionName = (typeof TRANSITIONS)[number]
export const AUTO_ORDER: TransitionName[] = [
  'ink',
  'page',
  'iris',
  'erase',
  'blinds',
  'zoom',
  'split',
  'flip',
  'dissolve',
  'slide',
]

export type RGB = [number, number, number]

export interface Theme {
  bg_top: RGB
  bg_bot: RGB
  banner_bg: RGB
  banner_fg: RGB
  ink: RGB
  accent: RGB
  alt: RGB
  highlight: RGB
  head_bg: RGB
  head_fg: RGB
  card: RGB
  texture: 'frame' | 'rule' | 'chalk' | 'grid' | 'fiber' | 'none'
  frame?: RGB
  hand: boolean
}

export const THEMES: Record<string, Theme> = {
  whiteboard: {
    bg_top: [253, 253, 252],
    bg_bot: [236, 239, 243],
    banner_bg: [33, 43, 61],
    banner_fg: [255, 255, 255],
    ink: [24, 26, 32],
    accent: [214, 40, 40],
    alt: [30, 96, 210],
    highlight: [255, 226, 70],
    head_bg: [33, 43, 61],
    head_fg: [255, 255, 255],
    card: [255, 255, 255],
    texture: 'frame',
    frame: [186, 192, 201],
    hand: true,
  },
  paper: {
    bg_top: [251, 247, 234],
    bg_bot: [243, 235, 212],
    banner_bg: [24, 36, 84],
    banner_fg: [255, 255, 255],
    ink: [28, 38, 90],
    accent: [200, 30, 45],
    alt: [28, 118, 70],
    highlight: [255, 222, 89],
    head_bg: [28, 38, 90],
    head_fg: [255, 255, 255],
    card: [255, 255, 255],
    texture: 'rule',
    hand: true,
  },
  chalkboard: {
    bg_top: [42, 66, 54],
    bg_bot: [28, 46, 38],
    banner_bg: [236, 232, 220],
    banner_fg: [32, 48, 40],
    ink: [240, 240, 232],
    accent: [255, 196, 92],
    alt: [140, 210, 255],
    highlight: [255, 140, 160],
    head_bg: [236, 232, 220],
    head_fg: [32, 48, 40],
    card: [245, 243, 236],
    texture: 'chalk',
    hand: false,
  },
  blueprint: {
    bg_top: [22, 64, 132],
    bg_bot: [14, 44, 98],
    banner_bg: [240, 246, 255],
    banner_fg: [14, 44, 98],
    ink: [236, 244, 255],
    accent: [255, 214, 64],
    alt: [130, 230, 220],
    highlight: [255, 120, 120],
    head_bg: [240, 246, 255],
    head_fg: [14, 44, 98],
    card: [240, 246, 255],
    texture: 'grid',
    hand: false,
  },
  kraft: {
    bg_top: [205, 170, 125],
    bg_bot: [186, 150, 106],
    banner_bg: [44, 32, 24],
    banner_fg: [250, 240, 222],
    ink: [40, 28, 20],
    accent: [176, 30, 30],
    alt: [24, 74, 128],
    highlight: [255, 250, 230],
    head_bg: [44, 32, 24],
    head_fg: [250, 240, 222],
    card: [250, 244, 232],
    texture: 'fiber',
    hand: true,
  },
  dark: {
    bg_top: [16, 24, 50],
    bg_bot: [6, 10, 24],
    banner_bg: [200, 30, 45],
    banner_fg: [255, 255, 255],
    ink: [245, 245, 235],
    accent: [255, 214, 64],
    alt: [110, 200, 255],
    highlight: [200, 60, 120],
    head_bg: [245, 245, 235],
    head_fg: [16, 24, 50],
    card: [250, 250, 250],
    texture: 'none',
    hand: false,
  },
}

export type Img = Awaited<ReturnType<typeof loadImage>>

export interface Env {
  W: number
  H: number
  U: number
  dir: string
  theme: Theme
  warnings: string[]
  imgCache: Map<string, Promise<Img | null>>
  rawCache: Map<string, Promise<Buffer | null>>
}

let fontsReady = false
function registerFonts() {
  if (fontsReady) return
  const candidates = [
    path.join(process.cwd(), 'lib', 'engine', 'fonts'),
    path.join(process.cwd(), '.next', 'server', 'lib', 'engine', 'fonts'),
  ]
  const dir = candidates.find((p) => fs.existsSync(path.join(p, 'Caveat.ttf'))) ?? candidates[0]
  try {
    GlobalFonts.registerFromPath(path.join(dir, 'Caveat.ttf'), 'Caveat')
  } catch {
    // Missing handwriting font falls back to the sans font below.
  }
  try {
    GlobalFonts.registerFromPath(path.join(dir, 'sans.ttf'), 'StudioSans')
  } catch {
    // The sans font is bundled with the app; nothing else to do if it fails.
  }
  fontsReady = true
}

export function makeEnv(opts: { aspect: string; quality: string; dir: string; theme: Theme }): Env {
  registerFonts()
  const short = { draft: 360, '720p': 720, '1080p': 1080 }[opts.quality] ?? 720
  const long = Math.round((short * (16 / 9)) / 2) * 2
  let W: number
  let H: number
  if (opts.aspect === '9:16') [W, H] = [short, long]
  else if (opts.aspect === '1:1') [W, H] = [short, short]
  else [W, H] = [long, short]
  return {
    W,
    H,
    U: short / 720,
    dir: opts.dir,
    theme: opts.theme,
    warnings: [],
    imgCache: new Map(),
    rawCache: new Map(),
  }
}

export function px(e: Env, v: number) {
  return Math.round(v * e.U)
}

export function warn(e: Env, msg: string) {
  if (!e.warnings.includes(msg)) e.warnings.push(msg)
}

export function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v))
}

export function easeOut(t: number) {
  t = clamp(t, 0, 1)
  return 1 - (1 - t) ** 3
}

export function easeInOut(t: number) {
  t = clamp(t, 0, 1)
  return t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2
}

export function easeBack(t: number) {
  t = clamp(t, 0, 1)
  const c1 = 1.70158
  const c3 = 2.70158
  return 1 + c3 * (t - 1) ** 3 + c1 * (t - 1) ** 2
}

// Deterministic random helpers so every chunk of a job redraws identically.
export function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export function randInt(rng: () => number, min: number, maxExclusive: number) {
  return min + Math.floor(rng() * Math.max(1, maxExclusive - min))
}

export function randNormal(rng: () => number) {
  let u = 0
  let v = 0
  while (u === 0) u = rng()
  while (v === 0) v = rng()
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)
}

export function rgba(c: RGB, a = 1) {
  return `rgba(${c[0]},${c[1]},${c[2]},${a})`
}

export function rgb(c: RGB) {
  return `rgb(${c[0]},${c[1]},${c[2]})`
}

export function shift(c: RGB, delta: number): RGB {
  return [clamp(Math.round(c[0] + delta), 0, 255), clamp(Math.round(c[1] + delta), 0, 255), clamp(Math.round(c[2] + delta), 0, 255)]
}

export type Kind = 'hand' | 'sans'

let probeCtx: SKRSContext2D | null = null
let lastFont = ''
function probe() {
  if (!probeCtx) probeCtx = createCanvas(10, 10).getContext('2d')
  return probeCtx
}

export function fontStr(size: number, kind: Kind = 'hand') {
  const s = Math.max(8, Math.floor(size))
  return `${s}px ${kind === 'hand' ? 'Caveat' : 'StudioSans'}`
}

export function textW(text: string, size: number, kind: Kind = 'hand') {
  const p = probe()
  const f = fontStr(size, kind)
  if (f !== lastFont) {
    p.font = f
    lastFont = f
  }
  return p.measureText(text).width
}

export function makeCanvas(w: number, h: number) {
  const c = createCanvas(Math.max(1, Math.round(w)), Math.max(1, Math.round(h)))
  return c
}

export function ctx2d(c: Canvas) {
  const ctx = c.getContext('2d')
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  return ctx
}

export function roundRect(ctx: SKRSContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2))
  ctx.beginPath()
  ctx.roundRect(x, y, w, h, rr)
}

export function ellipse(ctx: SKRSContext2D, x0: number, y0: number, x1: number, y1: number, fill?: string) {
  ctx.beginPath()
  ctx.ellipse((x0 + x1) / 2, (y0 + y1) / 2, Math.max(0, (x1 - x0) / 2), Math.max(0, (y1 - y0) / 2), 0, 0, Math.PI * 2)
  if (fill) {
    ctx.fillStyle = fill
    ctx.fill()
  }
}

export function pathPolygon(ctx: SKRSContext2D, pts: [number, number][]) {
  ctx.beginPath()
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)))
  ctx.closePath()
}

export function drawTextBox(
  ctx: SKRSContext2D,
  text: string,
  x: number,
  y: number,
  size: number,
  kind: Kind,
  fill: string,
  align: CanvasTextAlign = 'left',
  baseline: CanvasTextBaseline = 'top',
) {
  ctx.font = fontStr(size, kind)
  ctx.fillStyle = fill
  ctx.textAlign = align
  ctx.textBaseline = baseline
  ctx.fillText(text, x, y)
}

export async function loadImg(e: Env, name: string): Promise<Img | null> {
  const cached = e.imgCache.get(name)
  if (cached) return cached
  const promise = (async () => {
    try {
      const full = path.resolve(e.dir, name)
      if (!fs.existsSync(full)) return null
      return await loadImage(full)
    } catch {
      return null
    }
  })()
  e.imgCache.set(name, promise)
  return promise
}

export function copyCanvas(src: Canvas) {
  const out = makeCanvas(src.width, src.height)
  ctx2d(out).drawImage(src, 0, 0)
  return out
}

export function imageDataFrom(ctx: SKRSContext2D, w: number, h: number, data: Uint8ClampedArray): any {
  const anyCtx = ctx as unknown as { createImageData?: (w: number, h: number) => { data: Uint8ClampedArray } }
  const id = typeof anyCtx.createImageData === 'function' ? anyCtx.createImageData(w, h) : ctx.getImageData(0, 0, w, h)
  id.data.set(data)
  return id
}

export function drawImageResized(
  ctx: SKRSContext2D,
  img: Img | Canvas,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.drawImage(img as any, x, y, Math.max(1, w), Math.max(1, h))
}
