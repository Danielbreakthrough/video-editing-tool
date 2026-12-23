import type { Canvas } from '@napi-rs/canvas'
import {
  AUTO_ORDER,
  POP_SECS,
  TRANSITIONS,
  ctx2d,
  drawTextBox,
  ellipse,
  makeCanvas,
  pathPolygon,
  px,
  rgb,
  roundRect,
  textW,
  warn,
  type Env,
  type Theme,
  type TransitionName,
} from './core'
import {
  makeLine,
  parseMarkup,
  prepSketch,
  wrapText,
  type LineImage,
  type SketchPrep,
  type StoryCue,
} from './draw'

export interface ScriptScene {
  type: string
  text?: string
  lines?: string[]
  right?: string[]
  author?: string
  title?: string
  say?: string
  visual_cue?: string
  staging?: StoryCue[]
  mode?: string
  transition?: string
  zoom?: string
  align?: string
  hold?: number
  thumbnail?: boolean
  image?: string
}

export interface Script {
  banner: string
  story_mode: boolean
  duration_minutes: number | null
  characters: { id: string; name: string; notes?: string; image: string }[]
  banner_style: string
  theme: string
  aspect: string
  quality: string
  mode: string
  hand: boolean
  transition: string
  transition_secs: number
  draw_speed: number
  voice: string
  rate: string
  pitch: string
  music_volume: number
  duck: boolean
  sfx: boolean
  sfx_volume: number
  captions: boolean
  progress_bar: boolean
  handle: string
  watermark_opacity: number
  scenes: ScriptScene[]
  music?: string
  logo?: string
  hand_image?: string
}

export interface WriteItem {
  kind: 'write'
  img: Canvas
  x: number
  y: number
  dir: 'h' | 'v'
  text: string
  t: [number, number]
}

export interface PopItem {
  kind: 'pop'
  img: Canvas
  cx: number
  cy: number
  img2?: Canvas
  t: [number, number]
}

export interface SketchItem {
  kind: 'sketch'
  prep: SketchPrep
  t: [number, number]
}

export type Item = WriteItem | PopItem | SketchItem

export interface Page {
  items: Item[]
  text: string
  outro?: boolean
  photo?: { name: string; top: number; zoom_in: boolean }
  strip_y?: number
  scene: ScriptScene
  scene_index: number
  page: number
  pages: number
  say: string
  heading: [string, string] | null
  transition: string
  label: string
  mp3?: string | null
  lead?: number
  t_head?: number
  total?: number
  end_all?: number
  start?: number
  speech_start?: number
  speech?: number
  click_t?: number
}

type Area = [number, number, number, number]

interface Row {
  img: Canvas
  text: string
}

function writeItem(img: Canvas, x: number, y: number, text = '', dir: 'h' | 'v' = 'h'): WriteItem {
  return { kind: 'write', img, x: Math.round(x), y: Math.round(y), dir, text, t: [0, 0] }
}

function popItem(img: Canvas, cx: number, cy: number, img2?: Canvas): PopItem {
  return { kind: 'pop', img, cx: Math.round(cx), cy: Math.round(cy), img2, t: [0, 0] }
}

function blockH(rows: Row[], gap: number) {
  return rows.reduce((s, r) => s + r.img.height, 0) + gap * Math.max(0, rows.length - 1)
}

function pack(rows: Row[], avail: number, gap: number): Row[][] {
  const pages: Row[][] = []
  let cur: Row[] = []
  let h = 0
  for (const r of rows) {
    const add = r.img.height + (cur.length ? gap : 0)
    if (cur.length && h + add > avail) {
      pages.push(cur)
      cur = []
      h = 0
      cur.push(r)
      h = r.img.height
    } else {
      cur.push(r)
      h += add
    }
  }
  if (cur.length) pages.push(cur)
  if (pages.length > 1) {
    const n = pages.length
    const per = Math.ceil(rows.length / n)
    const balanced: Row[][] = []
    for (let k = 0; k < rows.length; k += per) balanced.push(rows.slice(k, k + per))
    if (balanced.length === n && balanced.every((pg) => blockH(pg, gap) <= avail)) return balanced
  }
  return pages
}

function flowPages(e: Env, rows: Row[], area: Area, gap: number, align: string, valign: 'center' | 'top' = 'center'): Page[] {
  const [L, T, , B] = area
  const pages: Page[] = []
  for (const pg of pack(rows, B - T, gap)) {
    const bh = blockH(pg, gap)
    let y = T + (valign === 'center' ? Math.max(px(e, 6), Math.floor((B - T - bh) / 2)) : px(e, 10))
    const items: Item[] = []
    for (const r of pg) {
      const x = align === 'center' ? Math.floor((e.W - r.img.width) / 2) : L + px(e, 20)
      items.push(writeItem(r.img, x, y, r.text))
      y += r.img.height + gap
    }
    pages.push(asPage({ items, text: pg.map((r) => r.text).join(' ') }))
  }
  return pages
}

function asPage(p: Partial<Page> & { items: Item[]; text: string }): Page {
  return {
    ...p,
    scene: { type: 'lines' },
    scene_index: 0,
    page: 0,
    pages: 1,
    say: '',
    heading: null,
    transition: 'ink',
    label: '',
  }
}

async function shrinkRows(
  e: Env,
  make: (size: number) => Row[] | Promise<Row[]>,
  sizes: number[],
  area: Area,
  gapK: number,
): Promise<{ rows: Row[]; gap: number }> {
  const [L, T, R, B] = area
  void L
  void R
  let rows: Row[] = []
  let gap = 0
  for (const s of sizes) {
    rows = await make(px(e, s))
    gap = px(e, s * gapK)
    if (blockH(rows, gap) <= B - T) break
  }
  return { rows, gap }
}

function range(from: number, toExclusive: number, step: number) {
  const out: number[] = []
  for (let v = from; v > toExclusive; v += step) out.push(v)
  return out
}

function rangeDown(from: number, toInclusive: number, step: number) {
  const out: number[] = []
  for (let v = from; v >= toInclusive; v -= step) out.push(v)
  return out
}

async function layoutScene(e: Env, sc: ScriptScene, th: Theme, area: Area, sceneNo: number): Promise<Page[]> {
  const { W } = e
  const kind = sc.type || 'lines'
  const [L, T, R, B] = area
  const maxw = R - L - px(e, 30)
  const lines = sc.lines ?? []
  const align = sc.align || (kind === 'title' || kind === 'outro' ? 'center' : 'left')

  if (kind === 'story') {
    const text = sc.text ?? ''
    const { rows, gap } = await shrinkRows(
      e,
      (s) => wrapText(text, s, maxw - px(e, 20)).map((t) => asRow(makeLine(e, t, th, s, maxw, { markup: false }))),
      range(62, 35, -2),
      area,
      0.08,
    )
    return flowPages(e, rows, area, gap, align, 'top')
  }

  if (kind === 'lines') {
    const { rows, gap } = await shrinkRows(
      e,
      (s) => lines.map((t) => asRow(makeLine(e, t, th, s, maxw, { minimum: px(e, 40) }))),
      range(78, 45, -4),
      area,
      0.3,
    )
    return flowPages(e, rows, area, gap, align)
  }

  if (kind === 'title') {
    const title = (sc.text || lines[0] || '').trim()
    const subs = sc.text ? lines : lines.slice(1)
    const sizes = rangeDown(120, 56, 8)
    let rows: Row[] = []
    for (const size of sizes) {
      rows = wrapText(title, px(e, size), maxw - px(e, 20)).map((t) =>
        asRow(makeLine(e, t, th, px(e, size), maxw, { markup: false, color: th.ink })),
      )
      if (rows.length <= 3 && blockH(rows, 0) <= (B - T) * 0.6) break
    }
    const subRows = subs.map((t) =>
      asRow(makeLine(e, '*~!-+'.includes(t[0]) ? t : `~${t}`, th, px(e, 52), maxw)),
    )
    const widest = Math.max(...rows.map((r) => r.img.width), px(e, 200))
    const sw = Math.floor(widest * 0.75)
    const swoosh = makeCanvas(Math.max(sw, 10), px(e, 34))
    const sctx = ctx2d(swoosh)
    const pts: [number, number][] = []
    for (let i = 0; i <= 20; i++) {
      pts.push([
        px(e, 6) + (i * (sw - px(e, 12))) / 20,
        px(e, 20) - Math.sin((i / 20) * Math.PI) * px(e, 12) + (i / 20) * px(e, 6),
      ])
    }
    sctx.strokeStyle = rgb(th.accent)
    sctx.lineWidth = Math.max(3, px(e, 9))
    sctx.lineJoin = 'round'
    sctx.lineCap = 'round'
    sctx.beginPath()
    pts.forEach(([x, y], i) => (i === 0 ? sctx.moveTo(x, y) : sctx.lineTo(x, y)))
    sctx.stroke()
    const total =
      blockH(rows, 0) + swoosh.height + px(e, 20) + blockH(subRows, px(e, 10)) + (subRows.length ? px(e, 20) : 0)
    let y = T + Math.max(px(e, 6), Math.floor((B - T - total) / 2))
    const items: Item[] = []
    for (const r of rows) {
      items.push(writeItem(r.img, Math.floor((W - r.img.width) / 2), y, r.text))
      y += r.img.height
    }
    items.push(writeItem(swoosh, Math.floor((W - swoosh.width) / 2), y + px(e, 4)))
    y += swoosh.height + px(e, 30)
    for (const r of subRows) {
      items.push(writeItem(r.img, Math.floor((W - r.img.width) / 2), y, r.text))
      y += r.img.height + px(e, 10)
    }
    return [asPage({ items, text: [title, ...subs].join(' ') })]
  }

  if (kind === 'quote') {
    const text = sc.text ?? ''
    const author = (sc.author ?? '').trim()
    const qSize = px(e, 190)
    const qimg = makeCanvas(px(e, 120), px(e, 150))
    const qctx = ctx2d(qimg)
    drawTextBox(qctx, '\u201c', 0, -px(e, 30), qSize, 'hand', rgb(th.accent), 'left', 'top')
    const qw = maxw - px(e, 110)
    const { rows, gap } = await shrinkRows(
      e,
      (s) => wrapText(text, s, qw - px(e, 20)).map((t) => asRow(makeLine(e, t, th, s, qw, { markup: false }))),
      range(60, 35, -2),
      [L, T, R, B - px(e, 80)],
      0.06,
    )
    const pages: Page[] = []
    const packs = pack(rows, B - T - px(e, 80), gap)
    packs.forEach((pg, pi) => {
      const isLast = pi === packs.length - 1
      const bh = blockH(pg, gap) + (author && isLast ? px(e, 80) : 0)
      let y = T + Math.max(px(e, 6), Math.floor((B - T - bh) / 2))
      const items: Item[] = pi === 0 ? [popItem(qimg, L + px(e, 60), y + px(e, 60))] : []
      for (const r of pg) {
        items.push(writeItem(r.img, L + px(e, 110), y, r.text))
        y += r.img.height + gap
      }
      if (author && isLast) {
        const aim = makeLine(e, `\u2014 ${author}`, th, px(e, 44), qw, { markup: false, color: th.alt })
        items.push(writeItem(aim.img, R - aim.img.width - px(e, 10), y + px(e, 10), author))
      }
      pages.push(asPage({ items, text: pg.map((r) => r.text).join(' ') }))
    })
    return pages
  }

  if (kind === 'compare') {
    const left = lines
    const right = sc.right ?? []
    const mid = Math.floor((L + R) / 2)
    const colw = Math.floor((R - L) / 2) - px(e, 60)
    const lh = makeLine(e, `*${left[0] ?? 'Left'}`, th, px(e, 60), colw)
    const rh = makeLine(e, `~${right[0] ?? 'Right'}`, th, px(e, 60), colw)
    const lrows = left.slice(1)
    const rrows = right.slice(1)
    const n = Math.max(lrows.length, rrows.length)
    const headH = Math.max(lh.img.height, rh.img.height) + px(e, 24)
    const avail = B - T - headH
    let size = 46
    while (size > 30) {
      const tryRowH = Math.floor(px(e, size) * 1.45) + px(e, 10)
      if (tryRowH * n <= avail) break
      size -= 2
    }
    const rowh = Math.floor(px(e, size) * 1.45) + px(e, 10)
    const per = Math.max(1, Math.floor(avail / rowh))
    const divH = Math.max(px(e, 20), B - T - headH + px(e, 10))
    const divider = makeCanvas(px(e, 10), divH)
    const dctx = ctx2d(divider)
    const dpts: [number, number][] = []
    for (let i = 0; i < 13; i++) dpts.push([px(e, 5) + Math.sin(i * 0.9) * px(e, 2), (i * (divH - 1)) / 12])
    dctx.strokeStyle = rgb(th.ink)
    dctx.lineWidth = Math.max(2, px(e, 4))
    dctx.lineJoin = 'round'
    dctx.beginPath()
    dpts.forEach(([x, y], i) => (i === 0 ? dctx.moveTo(x, y) : dctx.lineTo(x, y)))
    dctx.stroke()
    const vs = makeCanvas(px(e, 96), px(e, 96))
    const vctx = ctx2d(vs)
    ellipse(vctx, 0, 0, px(e, 95), px(e, 95), rgb(th.accent))
    const vf = px(e, 44)
    drawTextBox(vctx, 'VS', (px(e, 96) - textW('VS', vf, 'hand')) / 2, px(e, 14), vf, 'hand', '#fff', 'left', 'top')
    const pages: Page[] = []
    const chunks: number[][] = []
    for (let i = 0; i < Math.max(n, 1); i += per) {
      const chunk: number[] = []
      for (let r = i; r < Math.min(n, i + per); r++) chunk.push(r)
      chunks.push(chunk)
    }
    for (const chunk of chunks) {
      const items: Item[] = [
        writeItem(lh.img, L + px(e, 10), T),
        popItem(vs, mid, T + lh.img.height / 2),
        writeItem(rh.img, mid + px(e, 60), T),
        writeItem(divider, mid - px(e, 5), T + headH - px(e, 14), '', 'v'),
      ]
      let y = T + headH
      const txt = [lh.text, rh.text]
      for (const r of chunk) {
        for (const [col, x] of [
          [lrows, L + px(e, 10)],
          [rrows, mid + px(e, 60)],
        ] as const) {
          if (r < col.length) {
            const line = makeLine(e, col[r], th, px(e, size), colw)
            items.push(writeItem(line.img, x, y, line.text))
            txt.push(line.text)
          }
        }
        y += rowh
      }
      pages.push(asPage({ items, text: txt.join(' ') }))
    }
    return pages
  }

  if (kind === 'outro') {
    const rowsSrc = lines.length ? lines : ['Thanks for watching!', '~See you in the next one']
    const { rows, gap } = await shrinkRows(
      e,
      (s) => rowsSrc.map((t) => asRow(makeLine(e, t, th, s, maxw))),
      range(84, 47, -4),
      [L, T, R, B - px(e, 130)],
      0.2,
    )
    const bw = px(e, 330)
    const bh = px(e, 86)
    const bf = px(e, 38)
    const button = (label: string, fill: string) => {
      const im = makeCanvas(bw, bh)
      const d = ctx2d(im)
      roundRect(d, 0, 0, bw - 1, bh - 1, px(e, 16))
      d.fillStyle = fill
      d.fill()
      drawTextBox(d, label, (bw - textW(label, bf, 'sans')) / 2, (bh - px(e, 38) * 1.2) / 2, bf, 'sans', '#fff', 'left', 'top')
      return im
    }
    const bell = makeCanvas(px(e, 80), px(e, 80))
    const bd = ctx2d(bell)
    const c = rgb(th.ink)
    bd.fillStyle = c
    bd.beginPath()
    bd.ellipse(px(e, 40), px(e, 39), px(e, 26), px(e, 31), 0, Math.PI, Math.PI * 2)
    bd.fill()
    bd.fillRect(px(e, 14), px(e, 38), px(e, 52), px(e, 20))
    pathPolygon(bd, [
      [px(e, 6), px(e, 62)],
      [px(e, 74), px(e, 62)],
      [px(e, 66), px(e, 52)],
      [px(e, 14), px(e, 52)],
    ])
    bd.fill()
    ellipse(bd, px(e, 32), px(e, 60), px(e, 48), px(e, 76), c)
    ellipse(bd, px(e, 35), 0, px(e, 45), px(e, 12), c)
    const bhTotal = blockH(rows, gap) + px(e, 40) + bh
    let y = T + Math.max(px(e, 6), Math.floor((B - T - bhTotal) / 2))
    const items: Item[] = []
    for (const r of rows) {
      items.push(writeItem(r.img, Math.floor((W - r.img.width) / 2), y, r.text))
      y += r.img.height + gap
    }
    const by = y + px(e, 40) + bh / 2
    items.push(popItem(button('SUBSCRIBE', 'rgb(204,0,0)'), W / 2 - px(e, 40), by, button('SUBSCRIBED', 'rgb(110,110,110)')))
    items.push(popItem(bell, W / 2 - px(e, 40) + bw / 2 + px(e, 60), by))
    return [asPage({ items, text: rows.map((r) => r.text).join(' '), outro: true })]
  }

  // image / sketch: picture plus optional captions at the bottom
  const imgName = sc.image ?? ''
  const capMaxw = W - px(e, 160)
  const white: [number, number, number] = [255, 255, 255]
  const caps = lines.map((t) =>
    makeLine(e, t, th, px(e, 52), capMaxw, {
      color: kind === 'sketch' ? undefined : t.startsWith('*') ? th.highlight : white,
    }),
  )
  const capH = blockH(
    caps.map((c) => asRow(c)),
    px(e, 8),
  )
  const page = asPage({ items: [], text: caps.map((c) => c.text).join(' ') })
  let y0 = B - capH
  if (kind === 'image') {
    page.photo = {
      name: imgName,
      top: T - px(e, 10),
      zoom_in: (sc.zoom || (sceneNo % 2 === 0 ? 'in' : 'out')) !== 'out',
    }
    if (caps.length) page.strip_y = y0 - px(e, 30)
  } else {
    const bottom = caps.length ? y0 - px(e, 16) : B
    let region: [number, number, number, number] = [L + px(e, 70), T + px(e, 20), R - px(e, 70), bottom - px(e, 14)]
    if (region[3] - region[1] < px(e, 120)) {
      warn(e, `Scene ${sceneNo}: caption is long, the sketch picture had very little room.`)
      region = [region[0], region[1], region[2], region[1] + px(e, 120)]
    }
    const prep = await prepSketch(e, imgName, region)
    if (prep) page.items.push({ kind: 'sketch', prep, t: [0, 0] })
  }
  for (const c of caps) {
    page.items.push(writeItem(c.img, Math.floor((W - c.img.width) / 2), y0, c.text))
    y0 += c.img.height + px(e, 8)
  }
  return [page]
}

function asRow(l: LineImage): Row {
  return { img: l.img, text: l.text }
}

export function cleanText(t: string | undefined) {
  return t ? parseMarkup(t).text : ''
}

export function sceneLabel(sc: ScriptScene, i: number) {
  if (sc.title) return sc.title
  if (sc.type === 'title') return cleanText(sc.text || sc.lines?.[0] || '') || 'Intro'
  if (sc.type === 'outro') return 'Outro'
  const first = sc.lines?.length ? cleanText(sc.lines[0]) : ''
  if (first) return first.slice(0, 50)
  return (sc.text || `Scene ${i + 1}`).slice(0, 50).trim()
}

export function splitSay(say: string, weights: number[]) {
  const n = weights.length
  if (n === 1) return [say]
  const sents = say
    .trim()
    .split(/(?<=[.!?])\s+/)
    .filter(Boolean)
  const units = sents.length >= n ? sents : say.split(/\s+/).filter(Boolean)
  if (units.length < n) return [say, ...Array<string>(n - 1).fill('')]
  const total = units.reduce((s, u) => s + u.length, 0)
  const wsum = weights.reduce((s, w) => s + w, 0) || 1
  const out: string[][] = []
  let idx = 0
  let cum = 0
  for (let k = 0; k < n; k++) {
    const target = (total * weights.slice(0, k + 1).reduce((s, w) => s + w, 0)) / wsum
    const part: string[] = []
    while (idx < units.length && (cum < target || !part.length) && units.length - idx > n - k - 1) {
      part.push(units[idx])
      cum += units[idx].length
      idx++
    }
    out.push(part)
  }
  out[out.length - 1].push(...units.slice(idx))
  return out.map((p) => p.join(' '))
}

export function captionChunks(say: string, start: number, speech: number): [number, number, string][] {
  const words = say.split(/\s+/).filter(Boolean)
  const chunks: string[] = []
  let cur: string[] = []
  for (const w of words) {
    cur.push(w)
    if (cur.length >= 7 || cur.join(' ').length > 40 || '.!?'.includes(w.slice(-1))) {
      chunks.push(cur.join(' '))
      cur = []
    }
  }
  if (cur.length) chunks.push(cur.join(' '))
  const total = chunks.reduce((s, c) => s + c.length, 0) || 1
  const out: [number, number, string][] = []
  let t = start
  for (const c of chunks) {
    const d = (speech * c.length) / total
    out.push([t, t + d, c])
    t += d
  }
  return out
}

export function schedule(items: Item[], t0: number, writeTotal: number) {
  const pops = items.filter((it) => it.kind === 'pop')
  const sketches = items.filter((it) => it.kind === 'sketch')
  const writes = items.filter((it): it is WriteItem => it.kind === 'write')
  const popTime = POP_SECS * pops.length
  const rest = Math.max(0.4, writeTotal - popTime)
  const skTime = sketches.length ? rest * (writes.length ? 0.65 : 1.0) : 0
  const wrTime = rest - skTime
  const wsum = writes.reduce((s, it) => s + Math.max(1, it.dir === 'h' ? it.img.width : it.img.height), 0) || 1
  let t = t0
  for (const it of items) {
    let d: number
    if (it.kind === 'pop') d = POP_SECS
    else if (it.kind === 'sketch') d = skTime
    else d = (wrTime * Math.max(1, it.dir === 'h' ? it.img.width : it.img.height)) / wsum
    it.t = [t, t + Math.max(d, 0.05)]
    t += Math.max(d, 0.05)
  }
  return t
}

export interface BuildOptions {
  top: number
  reserve: number
}

export function layoutOptions(e: Env, script: Script): BuildOptions {
  const bannerText = (script.banner || '').trim()
  return {
    top: bannerText ? px(e, 22) + px(e, 104) : 0,
    reserve: script.captions ? px(e, 72) : 0,
  }
}

export async function buildSegments(e: Env, script: Script, th: Theme): Promise<Page[]> {
  const { W, H } = e
  const { top, reserve } = layoutOptions(e, script)
  const segs: Page[] = []
  const defaultTrans = script.transition || 'auto'
  let autoI = 0
  const storyMode = !!script.story_mode
  const scenes = script.scenes ?? []
  for (let i = 0; i < scenes.length; i++) {
    const sc = scenes[i]
    const title = (sc.title || '').trim().slice(0, 60)
    const areaHead: Area = [px(e, 70), top + px(e, 70), W - px(e, 70), H - px(e, 36) - reserve]
    const areaPlain: Area = [px(e, 70), top + px(e, 10), W - px(e, 70), H - px(e, 36) - reserve]
    let pages: Page[]
    if (storyMode) {
      const narration = (sc.say || sc.text || '').trim()
      pages = [asPage({ items: [], text: narration })]
    } else {
      pages = await layoutScene(e, sc, th, title ? areaHead : areaPlain, i + 1)
      if (pages.length > 1 && !title) pages = await layoutScene(e, sc, th, areaHead, i + 1)
      if (pages.length > 1) warn(e, `Scene ${i + 1} is long, it was split into ${pages.length} boards.`)
    }
    let trans: string = sc.transition || defaultTrans
    if (trans === 'auto') {
      trans = AUTO_ORDER[autoI % AUTO_ORDER.length]
      autoI++
    }
    if (!(TRANSITIONS as readonly string[]).includes(trans)) trans = 'ink'
    const say = (sc.say || '').trim()
    const texts = say ? splitSay(say, pages.map((p) => Math.max(1, p.text.length))) : pages.map((p) => p.text)
    pages.forEach((pg, k) => {
      const chip = pages.length > 1 ? `PART ${k + 1}/${pages.length}` : ''
      const headTitle = title || (k > 0 ? 'Continued' : '')
      pg.scene = sc
      pg.scene_index = i
      pg.page = k
      pg.pages = pages.length
      pg.say = (texts[k] ?? '').trim()
      pg.heading = storyMode ? null : headTitle || chip ? [headTitle, chip] : null
      pg.transition = k === 0 ? trans : 'scroll'
      pg.label = sceneLabel(sc, i)
      segs.push(pg)
    })
  }
  void defaultTrans
  return segs
}

export type { TransitionName }
