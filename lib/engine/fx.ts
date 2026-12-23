import type { Canvas } from '@napi-rs/canvas'
import {
  clamp,
  ctx2d,
  easeInOut,
  imageDataFrom,
  makeCanvas,
  mulberry32,
  px,
  rgb,
  roundRect,
  type Env,
  type RGB,
  type Theme,
} from './core'

function sm(e0: number, e1: number, x: number) {
  const t = clamp((x - e0) / (e1 - e0), 0, 1)
  return t * t * (3 - 2 * t)
}

export class Fx {
  private W: number
  private H: number
  private noise: Float32Array
  private fine: Float32Array
  private dist: Float32Array
  private accent: RGB
  private dark: RGB
  private eraser: Canvas | null = null

  constructor(private e: Env, th: Theme) {
    const { W, H } = e
    this.W = W
    this.H = H
    const rng = mulberry32(1111)
    // Low frequency noise, 12x20 upsampled, matching the original wipe textures.
    const small = makeCanvas(20, 12)
    const sctx = ctx2d(small)
    const smallData = new Uint8ClampedArray(20 * 12 * 4)
    for (let i = 0; i < 20 * 12; i++) {
      const v = Math.floor(rng() * 255)
      smallData[i * 4] = v
      smallData[i * 4 + 1] = v
      smallData[i * 4 + 2] = v
      smallData[i * 4 + 3] = 255
    }
    sctx.putImageData(imageDataFrom(sctx, 20, 12, smallData), 0, 0)
    const big = makeCanvas(W, H)
    const bctx = ctx2d(big)
    bctx.drawImage(small, 0, 0, W, H)
    const bigData = bctx.getImageData(0, 0, W, H).data
    this.noise = new Float32Array(W * H)
    this.fine = new Float32Array(W * H)
    this.dist = new Float32Array(W * H)
    const ar = W / H
    const maxDist = Math.sqrt((ar / 2) ** 2 + 0.25)
    for (let y = 0; y < H; y++) {
      const gy = y / H
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        this.noise[i] = bigData[i * 4] / 255
        this.fine[i] = rng()
        const gx = x / W
        this.dist[i] = Math.sqrt(((gx - 0.5) * ar) ** 2 + (gy - 0.5) ** 2) / maxDist
      }
    }
    this.accent = th.accent
    this.dark = [th.bg_bot[0] * 0.45, th.bg_bot[1] * 0.45, th.bg_bot[2] * 0.45]
  }

  private makeEraser() {
    if (this.eraser) return this.eraser
    const e = this.e
    const w = px(e, 170)
    const h = px(e, 72)
    const base = makeCanvas(w, h)
    const d = ctx2d(base)
    roundRect(d, 0, 0, px(e, 169), px(e, 52), px(e, 12))
    d.fillStyle = 'rgb(48,64,112)'
    d.fill()
    roundRect(d, px(e, 6), px(e, 44), px(e, 157), px(e, 27), px(e, 8))
    d.fillStyle = 'rgb(226,224,216)'
    d.fill()
    d.strokeStyle = 'rgb(90,110,160)'
    d.lineWidth = Math.max(1, px(e, 4))
    d.lineCap = 'round'
    d.beginPath()
    d.moveTo(px(e, 20), px(e, 16))
    d.lineTo(px(e, 150), px(e, 16))
    d.stroke()
    d.lineCap = 'butt'
    const angle = (10 * Math.PI) / 180
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const rw = Math.ceil(w * cos + h * sin)
    const rh = Math.ceil(w * sin + h * cos)
    const out = makeCanvas(rw, rh)
    const octx = ctx2d(out)
    octx.translate(rw / 2, rh / 2)
    octx.rotate(angle)
    octx.drawImage(base, -w / 2, -h / 2)
    this.eraser = out
    return out
  }

  private canvasFrom(data: Uint8ClampedArray) {
    const c = makeCanvas(this.W, this.H)
    const ctx = ctx2d(c)
    ctx.putImageData(imageDataFrom(ctx, this.W, this.H, data), 0, 0)
    return c
  }

  private zoomImg(img: Canvas, k: number, fill?: RGB) {
    const { W, H } = this
    const out = makeCanvas(W, H)
    const ctx = ctx2d(out)
    if (k >= 1) {
      const cw = W / k
      const ch = H / k
      const sx = Math.trunc((W - cw) / 2)
      const sy = Math.trunc((H - ch) / 2)
      ctx.drawImage(img, sx, sy, Math.trunc(cw), Math.trunc(ch), 0, 0, W, H)
    } else {
      if (fill) {
        ctx.fillStyle = rgb([Math.trunc(fill[0]), Math.trunc(fill[1]), Math.trunc(fill[2])])
        ctx.fillRect(0, 0, W, H)
      }
      const sw = Math.max(1, Math.trunc(W * k))
      const sh = Math.max(1, Math.trunc(H * k))
      ctx.drawImage(img, Math.trunc((W - sw) / 2), Math.trunc((H - sh) / 2), sw, sh)
    }
    return out
  }

  apply(style: string, A: Uint8ClampedArray, B: Uint8ClampedArray, p: number): Canvas {
    const { W, H } = this
    const n = W * H
    const outC = makeCanvas(W, H)
    const outCtx = ctx2d(outC)
    const out = new Uint8ClampedArray(n * 4)
    for (let i = 0; i < n; i++) out[i * 4 + 3] = 255

    if (style === 'cut') {
      out.set(B)
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    if (style === 'erase') {
      const e = p * 1.3 - 0.15
      let eraserAt: [number, number] | null = null
      for (let y = 0; y < H; y++) {
        const gy = y / H
        for (let x = 0; x < W; x++) {
          const i = y * W + x
          const gx = x / W
          const wob = 0.025 * Math.sin(gy * 22 + p * 9) + 0.03 * (this.noise[i] - 0.5)
          const m = sm(-0.02, 0.02, e + wob - gx)
          const j = i * 4
          out[j] = A[j] + (B[j] - A[j]) * m
          out[j + 1] = A[j + 1] + (B[j + 1] - A[j + 1]) * m
          out[j + 2] = A[j + 2] + (B[j + 2] - A[j + 2]) * m
        }
      }
      const ex = e * W
      if (ex > -px(this.e, 100) && ex < W + px(this.e, 100)) {
        eraserAt = [ex, H * (0.5 + 0.34 * Math.sin(p * Math.PI * 7))]
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      if (eraserAt) {
        const er = this.makeEraser()
        outCtx.drawImage(er, Math.trunc(eraserAt[0] - er.width / 2), Math.trunc(eraserAt[1] - er.height / 2))
      }
      return outC
    }

    if (style === 'ink') {
      const denom = W + H * 0.7
      const e = p * 1.5 - 0.25
      const [ar, ag, ab] = this.accent
      for (let y = 0; y < H; y++) {
        const gy = y / H
        for (let x = 0; x < W; x++) {
          const i = y * W + x
          const j = i * 4
          const s = (x + gy * H * 0.7) / denom
          const edge = e - s + 0.06 * (this.noise[i] - 0.5) + 0.012 * (this.fine[i] - 0.5)
          const band = sm(0, 0.01, edge)
          const reveal = sm(0.09, 0.11, edge)
          const r = A[j] + (ar - A[j]) * band
          const g = A[j + 1] + (ag - A[j + 1]) * band
          const b = A[j + 2] + (ab - A[j + 2]) * band
          out[j] = r + (B[j] - r) * reveal
          out[j + 1] = g + (B[j + 1] - g) * reveal
          out[j + 2] = b + (B[j + 2] - b) * reveal
        }
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    if (style === 'iris') {
      const r = easeInOut(p) * 1.08
      const [ar, ag, ab] = this.accent
      for (let i = 0; i < n; i++) {
        const j = i * 4
        const d = r - this.dist[i]
        const ring = sm(0, 0.004, d) * (1 - sm(0.016, 0.022, d))
        const reveal = sm(0.016, 0.024, d)
        const cr = A[j] + (ar - A[j]) * ring
        const cg = A[j + 1] + (ag - A[j + 1]) * ring
        const cb = A[j + 2] + (ab - A[j + 2]) * ring
        out[j] = cr + (B[j] - cr) * reveal
        out[j + 1] = cg + (B[j + 1] - cg) * reveal
        out[j + 2] = cb + (B[j + 2] - cb) * reveal
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    if (style === 'blinds') {
      const bands = 8
      for (let y = 0; y < H; y++) {
        const gy = y / H
        const gyN = gy * bands
        const k = Math.floor(gyN)
        let local = clamp(p * 1.7 - (k / bands) * 0.7, 0, 1)
        local = local * local * (3 - 2 * local)
        const m = sm(-0.02, 0.02, local - (gyN - k))
        for (let x = 0; x < W; x++) {
          const j = (y * W + x) * 4
          out[j] = A[j] + (B[j] - A[j]) * m
          out[j + 1] = A[j + 1] + (B[j + 1] - A[j + 1]) * m
          out[j + 2] = A[j + 2] + (B[j + 2] - A[j + 2]) * m
        }
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    if (style === 'dissolve') {
      const t = p * 1.2 - 0.1
      const [ar, ag, ab] = this.accent
      for (let i = 0; i < n; i++) {
        const j = i * 4
        const v = 0.65 * this.noise[i] + 0.35 * this.fine[i]
        const m = sm(-0.04, 0, t - v)
        const glow = sm(-0.07, -0.04, t - v) * (1 - m) * 0.85
        const cr = A[j] + (ar - A[j]) * glow
        const cg = A[j + 1] + (ag - A[j + 1]) * glow
        const cb = A[j + 2] + (ab - A[j + 2]) * glow
        out[j] = cr + (B[j] - cr) * m
        out[j + 1] = cg + (B[j + 1] - cg) * m
        out[j + 2] = cb + (B[j + 2] - cb) * m
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    const e = easeInOut(p)

    if (style === 'slide') {
      const off = Math.trunc(e * W)
      const sw = Math.min(px(this.e, 40), W - off)
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4
          let src: Uint8ClampedArray
          let sx: number
          let shade = 1
          if (x < W - off) {
            src = A
            sx = x + off
          } else {
            src = B
            sx = x - (W - off)
            if (off > 0 && off < W && x < W - off + sw) {
              shade = 0.65 + (0.35 * (x - (W - off))) / Math.max(1, sw - 1)
            }
          }
          const s = (y * W + sx) * 4
          out[o] = src[s] * shade
          out[o + 1] = src[s + 1] * shade
          out[o + 2] = src[s + 2] * shade
        }
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    if (style === 'page') {
      const off = Math.trunc((1 - e) * W)
      const dim = 1 - 0.35 * e
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < W; x++) {
          const o = (y * W + x) * 4
          let r: number
          let g: number
          let b: number
          if (x >= off) {
            const s = (y * W + (x - off)) * 4
            r = B[s]
            g = B[s + 1]
            b = B[s + 2]
          } else {
            r = A[o] * dim
            g = A[o + 1] * dim
            b = A[o + 2] * dim
          }
          if (off > 0 && x >= off - Math.min(px(this.e, 60), off) && x < off) {
            const sw = Math.min(px(this.e, 60), off)
            const shade = 1 - (0.45 * (x - (off - sw))) / Math.max(1, sw - 1)
            r *= shade
            g *= shade
            b *= shade
          }
          const hw = Math.min(px(this.e, 14), W - off)
          if (hw > 0 && x >= off && x < off + hw) {
            r = r * 0.7 + 255 * 0.3
            g = g * 0.7 + 255 * 0.3
            b = b * 0.7 + 255 * 0.3
          }
          out[o] = r
          out[o + 1] = g
          out[o + 2] = b
        }
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    if (style === 'split') {
      const half = Math.floor(H / 2)
      const off = Math.trunc(e * half)
      out.set(B)
      for (let i = 0; i < n; i++) out[i * 4 + 3] = 255
      if (off < half) {
        for (let y = 0; y < half - off; y++) {
          const dst = y
          const src = y + off
          out.set(A.subarray(src * W * 4, (src + 1) * W * 4), dst * W * 4)
        }
        for (let y = half + off; y < H; y++) {
          const src = y - off
          out.set(A.subarray(src * W * 4, (src + 1) * W * 4), y * W * 4)
        }
        const edge = Math.min(px(this.e, 24), half - off)
        if (edge > 0) {
          for (let k = 0; k < edge; k++) {
            const yTop = half - off - edge + k
            const shadeTop = 1 - (0.4 * k) / Math.max(1, edge - 1)
            const yBot = half + off + k
            const shadeBot = 0.6 + (0.4 * k) / Math.max(1, edge - 1)
            for (let x = 0; x < W; x++) {
              for (const [yy, shade] of [
                [yTop, shadeTop],
                [yBot, shadeBot],
              ] as const) {
                const j = (yy * W + x) * 4
                out[j] *= shade
                out[j + 1] *= shade
                out[j + 2] *= shade
              }
            }
          }
        }
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    if (style === 'zoom') {
      const aCanvas = this.canvasFrom(A)
      const bCanvas = this.canvasFrom(B)
      const ka = 1 + 0.18 * e
      const kb = 0.88 + 0.12 * e
      const za = this.zoomImg(aCanvas, ka)
      const zb = this.zoomImg(bCanvas, kb, this.dark)
      const m = sm(0.15, 0.85, p)
      outCtx.drawImage(za, 0, 0)
      outCtx.globalAlpha = m
      outCtx.drawImage(zb, 0, 0)
      outCtx.globalAlpha = 1
      return outC
    }

    if (style === 'flip') {
      const srcIsA = p < 0.5
      const src = srcIsA ? A : B
      const k = srcIsA ? Math.cos(p * Math.PI) : -Math.cos(p * Math.PI)
      const w = Math.max(1, Math.trunc(W * k))
      const srcCanvas = this.canvasFrom(src)
      const temp = makeCanvas(w, H)
      const tctx = ctx2d(temp)
      tctx.imageSmoothingQuality = 'medium'
      tctx.drawImage(srcCanvas, 0, 0, W, H, 0, 0, w, H)
      const td = tctx.getImageData(0, 0, w, H).data
      const bright = 0.55 + 0.45 * k
      for (let i = 0; i < n; i++) {
        const j = i * 4
        out[j] = this.dark[0]
        out[j + 1] = this.dark[1]
        out[j + 2] = this.dark[2]
      }
      const x0 = Math.floor((W - w) / 2)
      for (let y = 0; y < H; y++) {
        for (let x = 0; x < w; x++) {
          const s = (y * w + x) * 4
          const d = (y * W + (x + x0)) * 4
          out[d] = td[s] * bright
          out[d + 1] = td[s + 1] * bright
          out[d + 2] = td[s + 2] * bright
          out[d + 3] = 255
        }
      }
      outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
      return outC
    }

    out.set(B)
    for (let i = 0; i < n; i++) out[i * 4 + 3] = 255
    outCtx.putImageData(imageDataFrom(outCtx, W, H, out), 0, 0)
    return outC
  }
}

/* Scroll transition inside long scenes, ported from the renderer. */
export function scrollTransition(
  e: Env,
  A: Uint8ClampedArray,
  B: Uint8ClampedArray,
  p: number,
  band: number,
): Canvas {
  const { W, H } = e
  const out = new Uint8ClampedArray(B)
  const outCanvas = makeCanvas(W, H)
  const octx = ctx2d(outCanvas)
  const k = easeInOut(p)
  const offy = Math.trunc(k * (H - band))
  // out[band:H-offy] = A[band+offy:H]; out[H-offy:H] = B[band:band+offy]
  if (H - offy > band) {
    const rows = H - offy - band
    out.set(A.subarray((band + offy) * W * 4, (band + offy + rows) * W * 4), band * W * 4)
  }
  if (offy > 0) {
    out.set(B.subarray(band * W * 4, (band + offy) * W * 4), (H - offy) * W * 4)
  }
  const seam = Math.min(px(e, 26), H - offy - band)
  if (offy > 0 && offy < H - band && seam > 0) {
    for (let r = 0; r < seam; r++) {
      const y = H - offy - seam + r
      const shade = 1 - (0.3 * r) / Math.max(1, seam - 1)
      for (let x = 0; x < W; x++) {
        const j = (y * W + x) * 4
        out[j] *= shade
        out[j + 1] *= shade
        out[j + 2] *= shade
      }
    }
  }
  for (let i = 0; i < W * H; i++) out[i * 4 + 3] = 255
  octx.putImageData(imageDataFrom(octx, W, H, out), 0, 0)
  return outCanvas
}
