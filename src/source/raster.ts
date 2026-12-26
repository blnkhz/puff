import { boundsOf, paintDoodle, paintLines, type Line, type PaintOptions } from '../doodle'
import type { Letter, Raster } from './inflate'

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
    ctx.direction = 'ltr'
  }
  setup(probe, EM)

  const placed = lines.map((line, i) => {
    const m = probe.measureText(line)
    // Trailing letter-spacing would push centered text off center.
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
  const letters: Letter[] = []
  for (const l of visible) {
    const x = (l.x - left) * scale + pad
    const y = (l.y - top) * scale + pad
    ctx.fillText(l.line, x, y)
    const spots = placeLetters(l.line, ctx.font, ctx.letterSpacing, ctx.measureText(l.line).width)
    for (const spot of spots) {
      const letter = cutLetter(spot.text, x + spot.x, y, (c) => setup(c, EM * scale))
      if (letter) letters.push(letter)
    }
  }
  const { width, height, data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return { width, height, data, letters }
}

/** Letters, or whole words in Arabic script, where letters join up. */
function splitLetters(line: string) {
  const out: { text: string; index: number }[] = []
  for (const run of line.matchAll(/[\p{Script=Arabic}\p{M}\u200c\u200d]+|[^\p{Script=Arabic}]+/gu)) {
    if (/\p{Script=Arabic}/u.test(run[0])) out.push({ text: run[0], index: run.index })
    else {
      for (const l of new Intl.Segmenter().segment(run[0])) {
        out.push({ text: l.segment, index: run.index + l.index })
      }
    }
  }
  return out.filter((l) => l.text.trim())
}

/**
 * Where the letters of a line go, measured from its left. The page works it out, as it
 * knows about kerning and about scripts that run from right to left.
 */
function placeLetters(line: string, font: string, spacing: string, width: number) {
  const span = document.createElement('span')
  span.style.cssText = `all: initial; direction: ltr; position: absolute; visibility: hidden; white-space: pre`
  span.style.font = font
  span.style.letterSpacing = spacing
  span.textContent = line
  document.documentElement.append(span)
  try {
    const whole = span.getBoundingClientRect()
    const scale = width / (whole.width || 1)
    const range = document.createRange()
    return splitLetters(line).map(({ text, index }) => {
      range.setStart(span.firstChild!, index)
      range.setEnd(span.firstChild!, index + text.length)
      return { text, x: (range.getBoundingClientRect().left - whole.left) * scale }
    })
  } finally {
    span.remove()
  }
}

/** Draws one letter by itself, on the same pixel grid as the whole text. */
function cutLetter(text: string, x: number, y: number, setup: (ctx: CanvasRenderingContext2D) => void): Letter | null {
  const { canvas, ctx } = canvas2d(1, 1)
  setup(ctx)
  const m = ctx.measureText(text)
  const x0 = Math.floor(x - m.actualBoundingBoxLeft) - 1
  const y0 = Math.floor(y - m.actualBoundingBoxAscent) - 1
  const width = Math.ceil(x + m.actualBoundingBoxRight) + 1 - x0
  const height = Math.ceil(y + m.actualBoundingBoxDescent) + 1 - y0
  if (!(width > 2 && height > 2)) return null
  // Resizing clears the canvas and its settings.
  canvas.width = width
  canvas.height = height
  setup(ctx)
  ctx.fillStyle = '#fff'
  ctx.fillText(text, x - x0, y - y0)
  const { data } = ctx.getImageData(0, 0, width, height)
  // Emoji and color fonts ignore the white they're asked for.
  let own = false
  for (let i = 0; i < data.length && !own; i += 4) {
    own = data[i + 3] > 250 && Math.min(data[i], data[i + 1], data[i + 2]) < 200
  }
  return { x: x0, y: y0, width, height, data, own }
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
  // The markup may lack the xmlns that XML parsing needs to recognize the root as SVG.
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

export function rasterizeDoodle(lines: Line[], paint: PaintOptions, target: number): Raster | null {
  if (!lines.length) return null
  const { x0, y0, x1, y1 } = boundsOf(lines.map((l) => l.points))
  const edge = (lines.reduce((most, l) => l.points.reduce((m, p) => Math.max(m, p.w), most), 0) * paint.scale) / 2
  const w = x1 - x0 + 2 * edge
  const h = y1 - y0 + 2 * edge
  const { scale, pad } = fit(w, h, target)
  const draw = (what: (ctx: CanvasRenderingContext2D, lines: Line[], paint: PaintOptions) => void) => {
    const { canvas, ctx } = canvas2d(w * scale + 2 * pad, h * scale + 2 * pad)
    ctx.translate(pad, pad)
    ctx.scale(scale, scale)
    ctx.translate(edge - x0, edge - y0)
    what(ctx, lines, paint)
    return ctx.getImageData(0, 0, canvas.width, canvas.height)
  }
  const { width, height, data } = draw(paintDoodle)
  if (!paint.fill || !lines.some((l) => l.closed)) return { width, height, data }
  const over = draw(paintLines).data
  return { width, height, data, lines: Uint8ClampedArray.from({ length: width * height }, (_, i) => over[i * 4 + 3]) }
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
