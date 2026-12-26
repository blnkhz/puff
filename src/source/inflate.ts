/**
 * Turns a flat picture (text, a doodle or SVG, already rasterized) into a balloon.
 *
 * The height field comes from solving a Poisson equation over the shape with the
 * outline pinned to zero: ∇²p = -4. For a disc that gives p = R² - r², so √p is an
 * exact hemisphere, and any other outline gets the shape a membrane would take.
 * Adding a -p/λ² term limits how far from the edge it keeps rising, which turns the
 * balloon into a pillow with a flat top.
 */

export interface Raster {
  width: number
  height: number
  /** Unpremultiplied sRGB, as returned by getImageData */
  data: Uint8ClampedArray
  /** Text only: every letter by itself */
  letters?: Letter[]
  /** Doodles only: how much of each pixel is a drawn line on top of a filled shape, 0..255 */
  lines?: Uint8ClampedArray
}

/** A cut-out of one letter, in the same units as the whole picture. */
export interface Letter {
  x: number
  y: number
  width: number
  height: number
  data: Uint8ClampedArray
  /** Has its own colors, as emoji do */
  own: boolean
}

export interface InflateOptions {
  mask: 'alpha' | 'dark' | 'light'
  /** Outline offset, as a fraction of the short side */
  grow: number
  /** Corner melting, 0..1 */
  soften: number
  /** 0..1, how far the bulge reaches in from the edge. 1 is unlimited. */
  spread: number
  /** 0..1, how strongly color boundaries are pinched in */
  seams: number
  /** How far lines stand out from the shape they're on. 1 is as high as they're wide. */
  raise: number
  /** Makes every letter a balloon of its own */
  letterwise: boolean
}

export interface InflatedShape {
  /** Vertex positions in pixels, centered, y up. Outline vertices come last. */
  xy: Float32Array
  /** Solved height² per vertex, 0 on the outline */
  p: Float32Array
  /** ∇p per vertex, y up */
  grad: Float32Array
  /** Linear RGB per vertex */
  rgb: Float32Array
  /** Which letter each vertex is part of */
  letter: Float32Array | null
  /** Middle and size of every letter, in the same units as xy */
  letters: { x: number; y: number; size: number; own: boolean }[]
  /** Front-facing triangles */
  tris: Uint32Array
  /** Outline as directed vertex pairs */
  rim: Uint32Array
  /** Index of the first outline vertex */
  rimStart: number
  pMax: number
  contentWidth: number
  contentHeight: number
  /** True when the artwork is all one color */
  mono: boolean
  /** True when that color is black, white or a gray */
  plain: boolean
}

const INF = 1e20

/** 1D squared distance transform (Felzenszwalb & Huttenlocher), keeping the nearest index. */
function edt1d(
  grid: Float64Array,
  near: Int32Array,
  offset: number,
  stride: number,
  length: number,
  f: Float64Array,
  v: Int32Array,
  z: Float64Array,
) {
  v[0] = 0
  z[0] = -INF
  z[1] = INF
  f[0] = grid[offset]
  for (let q = 1, k = 0; q < length; q++) {
    f[q] = grid[offset + q * stride]
    let s: number
    do {
      const r = v[k]
      s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2
    } while (s <= z[k] && --k > -1)
    k++
    v[k] = q
    z[k] = s
    z[k + 1] = INF
  }
  for (let q = 0, k = 0; q < length; q++) {
    while (z[k + 1] < q) k++
    const r = v[k]
    grid[offset + q * stride] = f[r] + (q - r) * (q - r)
    near[offset + q * stride] = r
  }
}

/** In-place squared distance transform. Returns the index of the nearest source pixel. */
function edt(grid: Float64Array, w: number, h: number): Int32Array {
  const n = Math.max(w, h)
  const f = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  const near = new Int32Array(w * h)
  for (let x = 0; x < w; x++) edt1d(grid, near, x, w, h, f, v, z)
  const rows = near.slice()
  for (let y = 0; y < h; y++) {
    edt1d(grid, near, y * w, 1, w, f, v, z)
    for (let x = 0; x < w; x++) {
      const col = near[y * w + x]
      near[y * w + x] = rows[y * w + col] * w + col
    }
  }
  return near
}

function blur(src: Float32Array, w: number, h: number, sigma: number): Float32Array {
  const r = Math.max(1, Math.ceil(sigma * 2.5))
  const kernel = new Float32Array(2 * r + 1)
  let sum = 0
  for (let i = -r; i <= r; i++) sum += kernel[i + r] = Math.exp((-i * i) / (2 * sigma * sigma))
  for (let i = 0; i < kernel.length; i++) kernel[i] /= sum
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let s = 0
      for (let i = -r; i <= r; i++) {
        const xx = x + i
        if (xx >= 0 && xx < w) s += src[y * w + xx] * kernel[i + r]
      }
      tmp[y * w + x] = s
    }
  }
  for (let y = 0; y < h; y++) {
    for (let i = -r; i <= r; i++) {
      const yy = y + i
      if (yy < 0 || yy >= h) continue
      const k = kernel[i + r]
      for (let x = 0; x < w; x++) out[y * w + x] += tmp[yy * w + x] * k
    }
  }
  return out
}

function halve(src: Float32Array, w: number, h: number): Float32Array {
  const W = Math.ceil(w / 2)
  const H = Math.ceil(h / 2)
  const out = new Float32Array(W * H)
  for (let y = 0; y < H; y++) {
    const y0 = 2 * y
    const y1 = Math.min(h - 1, y0 + 1)
    for (let x = 0; x < W; x++) {
      const x0 = 2 * x
      const x1 = Math.min(w - 1, x0 + 1)
      out[y * W + x] =
        (src[y0 * w + x0] + src[y0 * w + x1] + src[y1 * w + x0] + src[y1 * w + x1]) / 4
    }
  }
  return out
}

/** Coarse-to-fine solve of ∇²p - p/λ² = -4 with p held at 0 outside the shape. */
function solve(
  cover: Float32Array,
  seam: Float32Array | null,
  w: number,
  h: number,
  invLambda2: number,
): Float32Array {
  const levels = [{ a: cover, s: seam, w, h }]
  while (Math.min(levels.at(-1)!.w, levels.at(-1)!.h) > 14) {
    const l = levels.at(-1)!
    levels.push({
      a: halve(l.a, l.w, l.h),
      s: l.s && halve(l.s, l.w, l.h),
      w: Math.ceil(l.w / 2),
      h: Math.ceil(l.h / 2),
    })
  }

  let prev: Float32Array | null = null
  let pw = 0
  let ph = 0
  for (let li = levels.length - 1; li >= 0; li--) {
    const { a, s, w: lw, h: lh } = levels[li]
    const step2 = 4 ** li
    const p = new Float32Array(lw * lh)
    if (prev) {
      for (let y = 0; y < lh; y++) {
        const fy = Math.min(ph - 1, Math.max(0, (y - 0.5) / 2))
        const y0 = Math.floor(fy)
        const y1 = Math.min(ph - 1, y0 + 1)
        const ty = fy - y0
        for (let x = 0; x < lw; x++) {
          const fx = Math.min(pw - 1, Math.max(0, (x - 0.5) / 2))
          const x0 = Math.floor(fx)
          const x1 = Math.min(pw - 1, x0 + 1)
          const tx = fx - x0
          p[y * lw + x] =
            (prev[y0 * pw + x0] * (1 - tx) + prev[y0 * pw + x1] * tx) * (1 - ty) +
            (prev[y1 * pw + x0] * (1 - tx) + prev[y1 * pw + x1] * tx) * ty
        }
      }
    }

    // Pre-compute 1/diagonal. The penalty term pulls p to 0 outside and along seams.
    const inv = new Float32Array(lw * lh)
    for (let i = 0; i < inv.length; i++) {
      const out = 1 - a[i]
      inv[i] = a[i] < 0.02 ? 0 : 1 / (4 + step2 * (invLambda2 + 8 * out * out + (s ? s[i] : 0)))
    }

    const sweeps = li === levels.length - 1 ? 120 : 36
    const omega = 1.7
    for (let k = 0; k < sweeps; k++) {
      for (let y = 1; y < lh - 1; y++) {
        for (let x = 1; x < lw - 1; x++) {
          const i = y * lw + x
          if (inv[i] === 0) {
            p[i] = 0
            continue
          }
          const target =
            (p[i - 1] + p[i + 1] + p[i - lw] + p[i + lw] + 4 * step2 * a[i]) * inv[i]
          p[i] += omega * (target - p[i])
        }
      }
    }
    prev = p
    pw = lw
    ph = lh
  }
  return prev!
}

const toLinear = new Float32Array(256)
for (let i = 0; i < 256; i++) {
  const c = i / 255
  toLinear[i] = c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

/** How solid each pixel is. */
function readMask({ data }: Raster, mask: InflateOptions['mask']) {
  const a = new Float32Array(data.length / 4)
  for (let i = 0; i < a.length; i++) {
    const alpha = data[i * 4 + 3] / 255
    if (mask === 'alpha') {
      a[i] = alpha
    } else {
      const lum =
        (0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2]) / 255
      // Stretch around mid-gray so near-white and near-black land cleanly on 0 and 1.
      const t = Math.min(1, Math.max(0, (lum - 0.5) * 2 + 0.5))
      a[i] = alpha * (mask === 'light' ? t : 1 - t)
    }
  }
  return a
}

export function inflate(raster: Raster, opts: InflateOptions): InflatedShape | null {
  const mask = readMask(raster, opts.mask)
  const box = bounds(mask, raster.width, raster.height)
  if (!box) return null
  const whole = Math.min(box.w, box.h)
  const { letters = [] } = raster

  if (opts.letterwise && letters.length) {
    // Thickening and softening go by the size of a letter, not of a whole block of text. On a
    // single line that's much the same, so splitting it up doesn't change how it looks.
    const sizes = letters.map((l) => Math.max(l.width, l.height)).sort((a, b) => a - b)
    const unit = Math.min(whole, sizes[sizes.length >> 1])
    const room = Math.ceil(Math.max(0, opts.grow) * unit + blurSize(opts, unit) * 2.5) + 3
    const parts = letters.map((l) => {
      const roomy = addRoom(l, room)
      return balloon(roomy, readMask(roomy, opts.mask), opts, unit, l.x - room, l.y - room)
    })
    return join(parts, letters, (part) => part)
  }

  const part = balloon(raster, mask, opts, whole, 0, 0)
  if (!letters.length) return join([part], letters)
  // Joined letters and thickened outlines reach past the cut-outs, so go by the nearest one.
  const { width: w, height: h } = raster
  const owner = new Int16Array(w * h)
  const gap = new Float64Array(w * h).fill(INF)
  letters.forEach((l, id) => {
    for (let y = Math.max(0, -l.y); y < Math.min(l.height, h - l.y); y++) {
      for (let x = Math.max(0, -l.x); x < Math.min(l.width, w - l.x); x++) {
        if (l.data[(y * l.width + x) * 4 + 3] < 128) continue
        const i = (y + l.y) * w + x + l.x
        owner[i] = id
        gap[i] = 0
      }
    }
  })
  const nearest = edt(gap, w, h)
  return join([part], letters, (_, pixel) => owner[nearest[pixel]])
}

const blurSize = (opts: InflateOptions, unit: number) => 0.7 + opts.soften * unit * 0.06

function addRoom({ width, height, data }: Letter, room: number): Raster {
  const w = width + 2 * room
  const h = height + 2 * room
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < height; y++) {
    out.set(data.subarray(y * width * 4, (y + 1) * width * 4), ((y + room) * w + room) * 4)
  }
  return { width: w, height: h, data: out }
}

/** One closed surface, in the pixels of the whole picture. */
interface Part {
  xy: Float32Array
  p: Float32Array
  grad: Float32Array
  rgb: Float32Array
  /** The pixel each vertex came from */
  pixel: Uint32Array
  tris: number[]
  rim: number[]
  rimStart: number
  pMax: number
  box: { x: number; y: number; w: number; h: number }
  /** Darkest and lightest value of each channel */
  lo: number[]
  hi: number[]
}

/** Puts the parts in one mesh, centered, with all outline vertices at the end. */
function join(
  all: (Part | null)[],
  letters: Letter[],
  letterOf?: (part: number, pixel: number) => number,
): InflatedShape | null {
  const parts = all.filter((x) => x !== null)
  if (!parts.length) return null
  const x0 = Math.min(...parts.map((b) => b.box.x))
  const y0 = Math.min(...parts.map((b) => b.box.y))
  const contentWidth = Math.max(...parts.map((b) => b.box.x + b.box.w)) - x0
  const contentHeight = Math.max(...parts.map((b) => b.box.y + b.box.h)) - y0
  const cx = x0 + (contentWidth - 1) / 2
  const cy = y0 + (contentHeight - 1) / 2

  const rimStart = parts.reduce((n, x) => n + x.rimStart, 0)
  const total = parts.reduce((n, x) => n + x.p.length, 0)
  const xy = new Float32Array(total * 2)
  const p = new Float32Array(total)
  const grad = new Float32Array(total * 2)
  const rgb = new Float32Array(total * 3)
  const letter = letterOf ? new Float32Array(total) : null
  const tris = new Uint32Array(parts.reduce((n, x) => n + x.tris.length, 0))
  const rim = new Uint32Array(parts.reduce((n, x) => n + x.rim.length, 0))
  let inner = 0
  let outer = rimStart
  let t = 0
  let r = 0
  all.forEach((part, index) => {
    if (!part) return
    const split = part.rimStart
    const to = (i: number) => (i < split ? inner + i : outer + i - split)
    for (let i = 0; i < part.p.length; i++) {
      const o = to(i)
      xy[o * 2] = part.xy[i * 2] - cx
      xy[o * 2 + 1] = cy - part.xy[i * 2 + 1]
      p[o] = part.p[i]
      grad[o * 2] = part.grad[i * 2]
      grad[o * 2 + 1] = part.grad[i * 2 + 1]
      for (let c = 0; c < 3; c++) rgb[o * 3 + c] = part.rgb[i * 3 + c]
      if (letter) letter[o] = letterOf!(index, part.pixel[i])
    }
    for (const i of part.tris) tris[t++] = to(i)
    for (const i of part.rim) rim[r++] = to(i)
    inner += split
    outer += part.p.length - split
  })

  const lo = [0, 1, 2].map((c) => Math.min(...parts.map((x) => x.lo[c])))
  const hi = [0, 1, 2].map((c) => Math.max(...parts.map((x) => x.hi[c])))
  return {
    xy,
    p,
    grad,
    rgb,
    letter,
    letters: letters.map((l) => ({
      x: l.x + (l.width - 1) / 2 - cx,
      y: cy - l.y - (l.height - 1) / 2,
      size: Math.max(l.width, l.height) - 2,
      own: l.own,
    })),
    tris,
    rim,
    rimStart,
    pMax: Math.max(...parts.map((x) => x.pMax)),
    contentWidth,
    contentHeight,
    mono: Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) < 24,
    plain: Math.max(...hi) - Math.min(...lo) < 24,
  }
}

function balloon(
  raster: Raster,
  mask: Float32Array,
  opts: InflateOptions,
  unit: number,
  left: number,
  top: number,
): Part | null {
  const { width: w, height: h, data } = raster
  const n = w * h
  let a = mask

  // Where to read each pixel's color. Changes when the outline is grown past the artwork.
  let colorAt: Int32Array | null = null
  if (Math.abs(opts.grow) > 1e-4) {
    const outer = new Float64Array(n)
    const inner = new Float64Array(n)
    for (let i = 0; i < n; i++) {
      outer[i] = a[i] >= 0.99 ? 0 : a[i] <= 0.01 ? INF : Math.max(0, 0.5 - a[i]) ** 2
      inner[i] = a[i] >= 0.99 ? INF : a[i] <= 0.01 ? 0 : Math.max(0, a[i] - 0.5) ** 2
    }
    colorAt = edt(outer, w, h)
    edt(inner, w, h)
    const by = opts.grow * unit
    for (let i = 0; i < n; i++) {
      const d = Math.sqrt(outer[i]) - Math.sqrt(inner[i])
      a[i] = Math.min(1, Math.max(0, 0.5 - (d - by)))
    }
  }

  // A light blur gives the outline a sub-pixel gradient to follow; more of it melts corners.
  const sigma = blurSize(opts, unit)
  a = blur(a, w, h, sigma)
  if (sigma > 1.2) {
    // Re-steepen so the solver still sees a crisp edge after heavy softening.
    for (let i = 0; i < n; i++) a[i] = Math.min(1, Math.max(0, (a[i] - 0.5) * sigma + 0.5))
  }

  const px = (i: number, c: number) => data[(colorAt && data[i * 4 + 3] < 128 ? colorAt[i] : i) * 4 + c]

  const seam = new Float32Array(n)
  let hasSeams = false
  if (opts.seams > 0) {
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x
        if (a[i] < 0.5) continue
        let d = 0
        for (const j of [i + 1, i + w]) {
          if (a[j] < 0.5) continue
          for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(px(i, c) - px(j, c)))
        }
        if (d > 20) {
          seam[i] = Math.min(1, d / 90) * 3
          hasSeams = true
        }
      }
    }
  }

  const lambda = opts.spread >= 0.995 ? Infinity : unit * (0.01 + 0.35 * opts.spread ** 2)
  const p = solve(a, null, w, h, 1 / (lambda * lambda))
  if (hasSeams) {
    // Pinning color edges all the way down would drag whole regions with them. Blending
    // with the unpinched dome keeps the overall roundness and leaves a crease.
    const pinched = solve(a, seam, w, h, 1 / (lambda * lambda))
    for (let i = 0; i < n; i++) p[i] += (pinched[i] - p[i]) * opts.seams
  }
  if (raster.lines && opts.raise > 0) {
    // Each line is a tube lying on the balloon. Heights are the roots of p, so add those up.
    const line = blur(Float32Array.from(raster.lines, (v) => v / 255), w, h, 0.8)
    const tube = solve(line.map((v, i) => Math.min(v, a[i])), null, w, h, 0)
    for (let i = 0; i < n; i++) p[i] = (Math.sqrt(p[i]) + opts.raise * Math.sqrt(tube[i])) ** 2
  }
  let pMax = 1e-6
  for (let i = 0; i < n; i++) if (p[i] > pMax) pMax = p[i]

  return triangulate(a, p, pMax, w, h, px, left, top)
}

function bounds(a: Float32Array, w: number, h: number) {
  let x0 = w
  let x1 = -1
  let y0 = h
  let y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (a[y * w + x] < 0.5) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

/** Marching squares at a = 0.5, sharing vertices between cells. */
function triangulate(
  a: Float32Array,
  p: Float32Array,
  pMax: number,
  w: number,
  h: number,
  px: (i: number, c: number) => number,
  left: number,
  top: number,
): Part | null {
  // The solver needs an empty border, so anything touching the frame is cut there.
  for (let x = 0; x < w; x++) a[x] = a[(h - 1) * w + x] = 0
  for (let y = 0; y < h; y++) a[y * w] = a[y * w + w - 1] = 0

  const box = bounds(a, w, h)
  if (!box) return null

  const inside = (i: number) => a[i] >= 0.5
  const gridId = new Int32Array(w * h).fill(-1)
  let gridCount = 0
  for (let i = 0; i < w * h; i++) if (inside(i)) gridId[i] = gridCount++

  // Outline vertices, keyed by the lower grid index of the edge they sit on.
  const hEdge = new Map<number, number>()
  const vEdge = new Map<number, number>()
  const edges: number[] = [] // pairs of grid indices
  const edgeVertex = (i: number, j: number) => {
    const lo = Math.min(i, j)
    const map = Math.abs(i - j) === 1 ? hEdge : vEdge
    let id = map.get(lo)
    if (id === undefined) {
      id = gridCount + edges.length / 2
      edges.push(i, j)
      map.set(lo, id)
    }
    return id
  }

  const tris: number[] = []
  const rim: number[] = []
  const poly: number[] = []
  const isEdge: boolean[] = []
  for (let y = 0; y < h - 1; y++) {
    for (let x = 0; x < w - 1; x++) {
      const i = y * w + x
      // Counter-clockwise once y is flipped to point up.
      const c = [i, i + w, i + w + 1, i + 1]
      const count = +inside(c[0]) + +inside(c[1]) + +inside(c[2]) + +inside(c[3])
      if (count === 0) continue
      poly.length = 0
      isEdge.length = 0
      for (let k = 0; k < 4; k++) {
        const here = c[k]
        const next = c[(k + 1) & 3]
        if (inside(here)) {
          poly.push(gridId[here])
          isEdge.push(false)
        }
        if (inside(here) !== inside(next)) {
          poly.push(edgeVertex(here, next))
          isEdge.push(true)
        }
      }
      for (let k = 1; k < poly.length - 1; k++) tris.push(poly[0], poly[k], poly[k + 1])
      if (count < 4) {
        for (let k = 0; k < poly.length; k++) {
          const m = (k + 1) % poly.length
          // Leaving then re-entering the shape: that stretch is the outline.
          if (isEdge[k] && isEdge[m]) rim.push(poly[k], poly[m])
        }
      }
    }
  }

  const total = gridCount + edges.length / 2
  const xy = new Float32Array(total * 2)
  const pv = new Float32Array(total)
  const grad = new Float32Array(total * 2)
  const rgb = new Float32Array(total * 3)
  const pixel = new Uint32Array(total)
  const gx = (i: number) => (p[i + 1] - p[i - 1]) / 2
  const gy = (i: number) => -(p[i + w] - p[i - w]) / 2
  const lo = [255, 255, 255]
  const hi = [0, 0, 0]

  for (let i = 0; i < w * h; i++) {
    const id = gridId[i]
    if (id < 0) continue
    xy[id * 2] = (i % w) + left
    xy[id * 2 + 1] = Math.floor(i / w) + top
    pixel[id] = i
    pv[id] = p[i]
    grad[id * 2] = gx(i)
    grad[id * 2 + 1] = gy(i)
    for (let c = 0; c < 3; c++) {
      const v = px(i, c)
      rgb[id * 3 + c] = toLinear[v]
      if (a[i] > 0.9) {
        if (v < lo[c]) lo[c] = v
        if (v > hi[c]) hi[c] = v
      }
    }
  }
  for (let e = 0; e < edges.length / 2; e++) {
    let i = edges[e * 2]
    let j = edges[e * 2 + 1]
    if (!inside(i)) [i, j] = [j, i]
    const t = (a[i] - 0.5) / (a[i] - a[j])
    const id = gridCount + e
    const xi = i % w
    const yi = Math.floor(i / w)
    xy[id * 2] = xi + ((j % w) - xi) * t + left
    xy[id * 2 + 1] = yi + (Math.floor(j / w) - yi) * t + top
    pixel[id] = i
    // The inner neighbor has the more reliable slope; the outer one is clamped to zero.
    grad[id * 2] = gx(i)
    grad[id * 2 + 1] = gy(i)
    for (let c = 0; c < 3; c++) rgb[id * 3 + c] = toLinear[px(i, c)]
  }

  return {
    xy,
    p: pv,
    grad,
    rgb,
    pixel,
    tris,
    rim,
    rimStart: gridCount,
    pMax,
    box: { ...box, x: box.x + left, y: box.y + top },
    lo,
    hi,
  }
}
