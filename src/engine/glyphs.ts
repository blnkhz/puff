import {
  CanvasTexture,
  DataTexture,
  FloatType,
  NearestFilter,
  NoColorSpace,
  RGBAFormat,
} from 'three'

export interface GlyphOptions {
  charset: string
  sortByInk: boolean
  edgeChars: string
  backdrop: string
  family: string
  weight: number
  /** Font size in device pixels */
  size: number
  letterSpacing: number
  lineHeight: number
}

export interface GlyphAtlas {
  /** Glyph index → character. 0 is always a blank. */
  chars: string[]
  cellWidth: number
  cellHeight: number
  columns: number
  /** Number of steps in the light-to-dense ramp */
  rampLength: number
  /** Index of the first of the four outline characters: | / - \ */
  edgeStart: number
  backdropIndex: number
  atlas: CanvasTexture
  /** Row 0-1: ink per 2×3 region and overall. Row 2: ramp step → glyph index. */
  data: DataTexture
  dispose(): void
}

export const MAX_RAMP = 240
const COLUMNS = 16

const segmenter = new Intl.Segmenter(undefined, { granularity: 'grapheme' })
export const splitChars = (s: string) =>
  Array.from(segmenter.segment(s.replace(/[\r\n\t]/g, '')), (g) => g.segment)

const isBlock = (c: string) => /^[\u2580-\u259f]$/.test(c)
const isBraille = (c: string) => /^[\u2800-\u28ff]$/.test(c)

/**
 * Braille is drawn by hand. Some system fonts show the unset dots as well, which makes
 * every pattern look the same. Six-dot patterns fill the cell as 2×3, others as 2×4.
 */
function drawBraille(ctx: CanvasRenderingContext2D, c: string, w: number, h: number, rows: 3 | 4) {
  const bits = c.charCodeAt(0) - 0x2800
  const radius = Math.min(w / 2, h / rows) * 0.36
  // Bit order runs down each column, with the eight-dot row added at the end.
  const order = [[0, 0], [0, 1], [0, 2], [1, 0], [1, 1], [1, 2], [0, 3], [1, 3]]
  order.forEach(([x, y], bit) => {
    if (!(bits & (1 << bit))) return
    ctx.beginPath()
    ctx.arc((x + 0.5) * (w / 2), (y + 0.5) * (h / rows), radius, 0, Math.PI * 2)
    ctx.fill()
  })
}

export function buildAtlas(o: GlyphOptions): GlyphAtlas {
  let ramp = splitChars(o.charset).slice(0, MAX_RAMP)
  if (!ramp.some((c) => c.trim())) ramp = [' ', '#']

  const edges = splitChars(o.edgeChars)
  const edgeSet = ['|', '/', '-', '\\'].map((fallback, i) => edges[i] ?? fallback)
  const backdrop = splitChars(o.backdrop)[0] ?? ' '

  const chars = [' ']
  const indexOf = new Map([[' ', 0]])
  const add = (c: string) => {
    let i = indexOf.get(c)
    if (i === undefined) {
      i = chars.push(c) - 1
      indexOf.set(c, i)
    }
    return i
  }
  let rampIndex = ramp.map(add)
  const backdropIndex = add(backdrop)
  // Outline characters get their own slots so they can be told apart by index.
  const edgeStart = chars.length
  chars.push(...edgeSet)

  const font = `${o.weight} ${o.size}px ${o.family}`
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!
  ctx.font = font
  const advance = ctx.measureText('0').width || o.size * 0.6
  const cw = Math.max(2, Math.round(advance * o.letterSpacing))
  const ch = Math.max(2, Math.round(o.size * 1.2 * o.lineHeight))
  canvas.width = COLUMNS * cw
  canvas.height = Math.ceil(chars.length / COLUMNS) * ch

  ctx.font = font
  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'alphabetic'
  const metrics = ctx.measureText('Mg|')
  const ascent = metrics.fontBoundingBoxAscent
  const descent = metrics.fontBoundingBoxDescent
  const baseline = Math.round((ch - (ascent + descent)) / 2 + ascent)

  const brailleRows = chars.some((c) => isBraille(c) && c > '\u283f') ? 4 : 3
  chars.forEach((c, i) => {
    if (c === ' ') return
    const x = (i % COLUMNS) * cw
    const y = Math.floor(i / COLUMNS) * ch
    ctx.save()
    ctx.beginPath()
    ctx.rect(x, y, cw, ch)
    ctx.clip()
    if (isBraille(c)) {
      ctx.translate(x, y)
      drawBraille(ctx, c, cw, ch, brailleRows)
    } else if (isBlock(c)) {
      // Block elements must fill the cell edge to edge, whatever the spacing.
      const full = ctx.measureText('█')
      const w = full.actualBoundingBoxRight + full.actualBoundingBoxLeft
      const h = full.actualBoundingBoxAscent + full.actualBoundingBoxDescent
      ctx.translate(x, y)
      ctx.scale(cw / w, ch / h)
      ctx.fillText(c, full.actualBoundingBoxLeft, full.actualBoundingBoxAscent)
    } else {
      const w = ctx.measureText(c).width
      // Full-width characters are squeezed to fit a single cell.
      const squeeze = w > advance * 1.15 ? advance / w : 1
      ctx.translate(x + (cw - w * squeeze) / 2, y + baseline)
      ctx.scale(squeeze, 1)
      ctx.fillText(c, 0, 0)
    }
    ctx.restore()
  })

  // Measure how much ink each glyph puts in each sixth of its cell.
  const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data
  const ink = chars.map((_, i) => {
    const x0 = (i % COLUMNS) * cw
    const y0 = Math.floor(i / COLUMNS) * ch
    const sum = new Float64Array(6)
    const count = new Float64Array(6)
    let total = 0
    for (let y = 0; y < ch; y++) {
      const ry = Math.min(2, Math.floor((y * 3) / ch))
      for (let x = 0; x < cw; x++) {
        const a = pixels[((y0 + y) * canvas.width + x0 + x) * 4 + 3] / 255
        const r = ry * 2 + Math.min(1, Math.floor((x * 2) / cw))
        sum[r] += a
        count[r]++
        total += a
      }
    }
    return { regions: Array.from(sum, (s, r) => s / Math.max(1, count[r])), total: total / (cw * ch) }
  })

  if (o.sortByInk) rampIndex = rampIndex.toSorted((a, b) => ink[a].total - ink[b].total)

  const densest = Math.max(1e-4, ...rampIndex.map((i) => ink[i].total))
  const width = Math.max(chars.length, rampIndex.length)
  const table = new Float32Array(width * 3 * 4)
  ink.forEach(({ regions, total }, i) => {
    const r = regions.map((v) => Math.min(1.25, v / densest))
    table.set(r.slice(0, 4), i * 4)
    table.set([r[4], r[5], total / densest, 0], (width + i) * 4)
  })
  rampIndex.forEach((g, i) => (table[(2 * width + i) * 4] = g))

  const atlas = new CanvasTexture(canvas)
  atlas.flipY = false
  atlas.generateMipmaps = false
  atlas.minFilter = atlas.magFilter = NearestFilter
  atlas.colorSpace = NoColorSpace
  // Straight alpha is all we read, so don't let the upload multiply it in.
  atlas.premultiplyAlpha = false

  const data = new DataTexture(table, width, 3, RGBAFormat, FloatType)
  data.needsUpdate = true

  return {
    chars,
    cellWidth: cw,
    cellHeight: ch,
    columns: COLUMNS,
    rampLength: rampIndex.length,
    edgeStart,
    backdropIndex,
    atlas,
    data,
    dispose() {
      atlas.dispose()
      data.dispose()
    },
  }
}
