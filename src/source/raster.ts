import { PAINTS } from '../paints'
import type { Raster } from './inflate'

/** Empty pixels kept around the artwork: the solver needs a border, and "grow" needs room. */
const PAD = 0.2
const MAX_SIDE = 2048

export const TARGET_PIXELS = { draft: 60_000, normal: 160_000, fine: 420_000 } as const

function canvas2d(width: number, height: number) {
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(width))
  canvas.height = Math.max(1, Math.round(height))
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx) throw new Error('This browser could not create a 2D canvas')
  return { canvas, ctx }
}

/** Scale that fits w × h (plus padding) into the pixel budget. */
function fit(w: number, h: number, target: number) {
  const pad = PAD * Math.min(w, h)
  const W = w + 2 * pad
  const H = h + 2 * pad
  const scale = Math.min(Math.sqrt(target / (W * H)), MAX_SIDE / Math.max(W, H))
  return { scale, pad: Math.max(4, pad * scale) }
}

export interface TextOptions {
  text: string
  /** CSS font-family list */
  family: string
  weight: number
  spacing: number
  leading: number
  align: 'left' | 'center' | 'right'
}

export async function rasterizeText(o: TextOptions, target: number): Promise<Raster | null> {
  const lines = o.text.replace(/\s+$/, '').split('\n')
  if (!lines.some((l) => l.trim())) return null
  const EM = 100
  const font = (px: number) => `${o.weight} ${px}px ${o.family}`
  await document.fonts.load(font(EM), o.text).catch(() => [])

  const { ctx: probe } = canvas2d(1, 1)
  const setup = (ctx: CanvasRenderingContext2D, px: number) => {
    ctx.font = font(px)
    ctx.letterSpacing = `${(o.spacing * px).toFixed(3)}px`
    ctx.textBaseline = 'alphabetic'
    ctx.textAlign = 'left'
  }
  setup(probe, EM)

  const placed = lines.map((line, i) => {
    const m = probe.measureText(line)
    // Trailing letter-spacing would push centred text off centre.
    const advance = m.width - (line ? o.spacing * EM : 0)
    const x = o.align === 'left' ? 0 : o.align === 'right' ? -advance : -advance / 2
    const y = i * EM * o.leading
    return {
      line,
      x,
      y,
      left: x - m.actualBoundingBoxLeft,
      right: x + m.actualBoundingBoxRight,
      top: y - m.actualBoundingBoxAscent,
      bottom: y + m.actualBoundingBoxDescent,
    }
  })
  const visible = placed.filter((l) => l.line.trim())
  const left = Math.min(...visible.map((l) => l.left))
  const right = Math.max(...visible.map((l) => l.right))
  const top = Math.min(...visible.map((l) => l.top))
  const bottom = Math.max(...visible.map((l) => l.bottom))
  if (!(right > left && bottom > top)) return null

  const { scale, pad } = fit(right - left, bottom - top, target)
  const { canvas, ctx } = canvas2d((right - left) * scale + 2 * pad, (bottom - top) * scale + 2 * pad)
  setup(ctx, EM * scale)
  ctx.fillStyle = '#fff'
  const at = (l: (typeof visible)[number]) => [(l.x - left) * scale + pad, (l.y - top) * scale + pad] as const
  for (const l of visible) ctx.fillText(l.line, ...at(l))
  const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height)

  // Again in colour. Emoji bring their own and ignore these.
  ctx.clearRect(0, 0, width, height)
  let count = 0
  for (const l of visible) count = colorLetters(ctx, l.line, ...at(l), count)
  return { width, height, data, letters: ctx.getImageData(0, 0, width, height).data }
}

/** Draws a line with each letter in the next colour. Returns how many letters there have been so far. */
function colorLetters(ctx: CanvasRenderingContext2D, line: string, x: number, y: number, count: number) {
  const letters = [...new Intl.Segmenter().segment(line)]
  const upTo = (l: Intl.SegmentData) => ctx.measureText(line.slice(0, l.index + l.segment.length)).width
  const next = () => PAINTS[count++ % PAINTS.length]

  if (/[\u0590-\u08ff\ufb1d-\ufefc]/.test(line)) {
    // Hebrew and Arabic run the other way, and Arabic letters join up, so colour the
    // whole line in bands instead of drawing letters one at a time.
    const width = ctx.measureText(line).width
    const bands = ctx.createLinearGradient(x + width, 0, x, 0)
    let from = 0
    for (const l of letters) {
      if (!l.segment.trim()) continue
      const to = Math.min(1, Math.max(from, upTo(l) / width))
      const color = next()
      bands.addColorStop(from, color)
      bands.addColorStop(to, color)
      from = to
    }
    ctx.fillStyle = bands
    ctx.fillText(line, x, y)
    return count
  }

  for (const l of letters) {
    if (!l.segment.trim()) continue
    ctx.fillStyle = next()
    // Measured from the end of the letter, so kerning with the one before is included.
    ctx.fillText(l.segment, x + upTo(l) - ctx.measureText(l.segment).width, y)
  }
  return count
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('The browser could not draw this image'))
    img.src = url
  })
}

/** Finds the part of a drawn image that holds artwork, in 0..1 units. */
function contentBox(img: CanvasImageSource, w: number, h: number) {
  const s = Math.min(1, 512 / Math.max(w, h))
  const { canvas, ctx } = canvas2d(w * s, h * s)
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  let x0 = width
  let x1 = -1
  let y0 = height
  let y1 = -1
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (data[(y * width + x) * 4 + 3] < 8) continue
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
    }
  }
  if (x1 < 0) return null
  return { x: x0 / width, y: y0 / height, w: (x1 - x0 + 1) / width, h: (y1 - y0 + 1) / height }
}

function drawCropped(
  img: CanvasImageSource,
  w: number,
  h: number,
  box: { x: number; y: number; w: number; h: number },
  target: number,
): Raster {
  const { scale, pad } = fit(box.w * w, box.h * h, target)
  const { canvas, ctx } = canvas2d(box.w * w * scale + 2 * pad, box.h * h * scale + 2 * pad)
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, pad - box.x * w * scale, pad - box.y * h * scale, w * scale, h * scale)
  return ctx.getImageData(0, 0, canvas.width, canvas.height)
}

/** Parses SVG markup and works out its natural size. Throws with a readable message. */
export function parseSvg(markup: string) {
  const doc = new DOMParser().parseFromString(markup, 'image/svg+xml')
  const svg = doc.documentElement
  if (doc.querySelector('parsererror') || svg.nodeName.toLowerCase() !== 'svg') {
    throw new Error("That isn't valid SVG markup")
  }
  if (!svg.getAttribute('xmlns')) svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  const box = (svg.getAttribute('viewBox') ?? '').trim().split(/[\s,]+/).map(Number)
  const hasBox = box.length === 4 && box.every(Number.isFinite) && box[2] > 0 && box[3] > 0
  const length = (name: string) => {
    const raw = svg.getAttribute(name) ?? ''
    return raw.endsWith('%') ? NaN : parseFloat(raw)
  }
  const width = hasBox ? box[2] : length('width') || 300
  const height = hasBox ? box[3] : length('height') || 150
  if (!hasBox) svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  return { svg, width, height }
}

/** SVGs are drawn through <img>, so scripts inside them never run. */
export async function rasterizeSvg(markup: string, target: number): Promise<Raster | null> {
  // The markup may lack the xmlns that XML parsing needs to recognise the root as SVG.
  const source = /<svg[^>]*xmlns=/.test(markup)
    ? markup
    : markup.replace(/<svg\b/, '<svg xmlns="http://www.w3.org/2000/svg"')
  const { svg, width, height } = parseSvg(source)

  const draw = async (w: number, h: number) => {
    svg.setAttribute('width', String(w))
    svg.setAttribute('height', String(h))
    const text = new XMLSerializer().serializeToString(svg)
    const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }))
    try {
      return await loadImage(url)
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  const probe = 512 / Math.max(width, height)
  const box = contentBox(await draw(width * probe, height * probe), width * probe, height * probe)
  if (!box) return null
  // Second pass at the final size, so the vector is rendered sharp.
  const { scale } = fit(box.w * width, box.h * height, target)
  const W = width * scale
  const H = height * scale
  return drawCropped(await draw(W, H), W, H, box, target)
}

export async function rasterizeBitmap(blob: Blob, target: number): Promise<Raster | null> {
  const img = await createImageBitmap(blob)
  try {
    const box = contentBox(img, img.width, img.height)
    return box && drawCropped(img, img.width, img.height, box, target)
  } finally {
    img.close()
  }
}
