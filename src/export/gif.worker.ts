import { quantize, type Rgb } from 'gifenc'
import { GifFile, NOTHING, type Box } from './gifFile'

export interface GifSetup {
  type: 'start'
  /** Size of the picture, and where the grid of characters starts in it */
  width: number
  height: number
  left: number
  top: number
  /** Cut the picture down to the artwork */
  trim: boolean
  cols: number
  rows: number
  sheet: Sheet
  /** Hundredths of a second per frame */
  delay: number
  paper: Rgb
  background: boolean
  /** Only whole pixels of ink, with no shades between ink and paper */
  crisp: boolean
}

/** Every character side by side, as the amount of ink in each pixel. */
export interface Sheet {
  ink: Uint8Array
  width: number
  columns: number
  cellWidth: number
  cellHeight: number
}

/** `cells` holds the character in the top byte and its color in the rest, bottom row first. */
export type GifRequest = GifSetup | { type: 'frame'; cells: Uint32Array } | { type: 'finish' }
export type GifReply =
  | { type: 'progress'; done: number }
  | { type: 'empty' }
  | { type: 'done'; bytes: Uint8Array<ArrayBuffer>; width: number; height: number }

const post = self.postMessage.bind(self) as (m: GifReply, transfer?: Transferable[]) => void

/** More inks than this looks no better on something as small as a character. */
const MAX_INKS = 64
/** Steps from paper to ink. More than this can't be told apart on characters, but costs a third more. */
const SMOOTH_STEPS = 3
/** From here on, a pixel counts as ink when there are no steps. */
const INKED = 0.42 * 255
/**
 * How far a character's color may drift before it's stored again, and how far it may be from
 * its neighbor's to share it. Distances in Oklab, where 0.02 is about the least one can see
 * with two large patches side by side.
 */
const DRIFT = 0.04
const ALIKE = 0.03

const PAPER = 1

let setup: GifSetup
const frames: Uint32Array[] = []

self.onmessage = ({ data }: MessageEvent<GifRequest>) => {
  if (data.type === 'start') setup = data
  else if (data.type === 'frame') frames.push(data.cells)
  else make()
}

function make() {
  const { cols, rows, sheet, background, delay } = setup
  const { cellWidth: cw, cellHeight: ch } = sheet
  const steps = background && !setup.crisp ? SMOOTH_STEPS : 1
  const glyphs = new Glyphs(sheet, steps)
  const inks = new Inks(setup.paper)

  let x0 = cols
  let x1 = -1
  let y0 = rows
  let y1 = -1
  for (const cells of frames) {
    for (let i = 0; i < cells.length; i++) {
      const glyph = cells[i] >>> 24
      if (!glyph) continue
      glyphs.count(glyph)
      inks.count(cells[i] & 0xffffff)
      if (!setup.trim || glyphs.blank(glyph)) continue
      const x = i % cols
      const y = rows - 1 - (i - x) / cols
      x0 = Math.min(x0, x)
      x1 = Math.max(x1, x)
      y0 = Math.min(y0, y)
      y1 = Math.max(y1, y)
    }
  }
  if (!inks.some || (setup.trim && x1 < 0)) return post({ type: 'empty' })

  let { width, height, left, top } = setup
  if (setup.trim) {
    width = (x1 - x0 + 1) * cw
    height = (y1 - y0 + 1) * ch
    left = -x0 * cw
    top = -y0 * ch
  }

  const shades = glyphs.settle()
  // One palette for the whole file: "nothing", the paper, then each ink with its shades.
  const palette: Rgb[] = [[0, 0, 0], setup.paper]
  for (const ink of inks.settle(Math.min(MAX_INKS, Math.floor(254 / steps)))) {
    for (const s of shades) palette.push(setup.paper.map((p, c) => Math.round(p + (ink[c] - p) * s)) as Rgb)
  }
  const file = new GifFile(width, height, palette)

  /** What each cell shows: its character and its ink, or -1 for neither */
  const shown = new Int32Array(cols * rows).fill(-1)
  const inkOf = new Int16Array(cols * rows).fill(-1)
  /** The same in pixels, only needed when frames build on each other */
  const screen = new Uint8Array(width * height).fill(PAPER)
  const pixels = new Uint8Array(width * height)

  frames.forEach((cells, f) => {
    const first = f === 0
    let changed = first
    const stale: number[] = []
    for (let i = 0; i < cells.length; i++) {
      const glyph = cells[i] >>> 24
      // Repeating a color saves space only where the last frame is built on.
      const had = background ? inkOf[i] : -1
      const beside = background && i % cols ? inkOf[i - 1] : -1
      inkOf[i] = glyph ? inks.pick(cells[i] & 0xffffff, had, beside) : -1
      const now = glyph ? (glyph << 8) | inkOf[i] : -1
      if (now === shown[i]) continue
      shown[i] = now
      changed = true
      stale.push(i)
    }
    if (f % 8 === 0) post({ type: 'progress', done: f / frames.length })
    if (!changed) return file.hold(delay)

    // A see-through GIF can't take ink away, only wipe a frame and start over. With a
    // background, only the pixels that changed are stored.
    const box = new Bounds()
    const draw = (i: number) => {
      const x = left + (i % cols) * cw
      const y = top + (rows - 1 - Math.floor(i / cols)) * ch
      const glyph = shown[i] < 0 ? 0 : shown[i] >> 8
      const tile = glyphs.tile(glyph)
      const base = PAPER + (shown[i] & 255) * steps
      for (let ty = Math.max(0, -y); ty < ch && y + ty < height; ty++) {
        for (let tx = Math.max(0, -x); tx < cw && x + tx < width; tx++) {
          const shade = tile[ty * cw + tx]
          const at = (y + ty) * width + x + tx
          if (background) {
            const v = shade ? base + shade : PAPER
            if (screen[at] === v) continue
            screen[at] = pixels[at] = v
          } else {
            if (!shade) continue
            pixels[at] = base + shade
          }
          box.add(x + tx, y + ty)
        }
      }
    }
    if (background) stale.forEach(draw)
    else for (let i = 0; i < shown.length; i++) if (shown[i] >= 0) draw(i)

    if (first && background) {
      file.frame({ x: 0, y: 0, width, height }, screen, delay, false)
    } else if (box.empty) {
      // One character swapped for another that looks the same, or a moment with nothing on show
      if (background) file.hold(delay)
      else file.frame({ x: 0, y: 0, width: 1, height: 1 }, new Uint8Array([NOTHING]), delay, true)
    } else {
      const area = box.box
      file.frame(area, cut(pixels, width, area), delay, !background)
    }
    pixels.fill(NOTHING)
  })

  const bytes = file.finish()
  post({ type: 'done', bytes, width, height }, [bytes.buffer])
}

function cut(pixels: Uint8Array, stride: number, { x, y, width, height }: Box) {
  const out = new Uint8Array(width * height)
  for (let r = 0; r < height; r++) {
    const from = (y + r) * stride + x
    out.set(pixels.subarray(from, from + width), r * width)
  }
  return out
}

class Bounds {
  private x0 = Infinity
  private y0 = Infinity
  private x1 = -1
  private y1 = -1

  add(x: number, y: number) {
    if (x < this.x0) this.x0 = x
    if (x > this.x1) this.x1 = x
    if (y < this.y0) this.y0 = y
    if (y > this.y1) this.y1 = y
  }

  get empty() {
    return this.x1 < 0
  }

  get box(): Box {
    return { x: this.x0, y: this.y0, width: this.x1 - this.x0 + 1, height: this.y1 - this.y0 + 1 }
  }
}

/** The characters, with their soft edges brought down to a few shades. */
class Glyphs {
  private uses = new Float64Array(256)
  private shadeOf = new Uint8Array(256)
  private tiles = new Map<number, Uint8Array>()
  private sheet: Sheet
  private steps: number

  constructor(sheet: Sheet, steps: number) {
    this.sheet = sheet
    this.steps = steps
  }

  count(glyph: number) {
    this.uses[glyph]++
  }

  blank(glyph: number) {
    return !this.raw(glyph).some((ink) => ink > INKED)
  }

  /** Picks the shades that suit the characters in use, as parts of the full ink. */
  settle(): number[] {
    if (this.steps === 1) {
      this.shadeOf = this.shadeOf.map((_, ink) => (ink > INKED ? 1 : 0))
      return [1]
    }
    const pixels = new Float64Array(256)
    this.uses.forEach((n, glyph) => {
      if (n) for (const ink of this.raw(glyph)) pixels[ink] += n
    })
    // Start evenly spaced, then keep moving each shade to the middle of the pixels nearest
    // to it. No ink and full ink stay put, so the colors that were picked come out exactly.
    const shades = Array.from({ length: this.steps + 1 }, (_, i) => (255 * i) / this.steps)
    const assign = () => {
      this.shadeOf = this.shadeOf.map((_, ink) =>
        shades.reduce((best, s, i) => (Math.abs(s - ink) < Math.abs(shades[best] - ink) ? i : best), 0),
      )
    }
    for (let round = 0; round < 30; round++) {
      assign()
      for (let i = 1; i < this.steps; i++) {
        let sum = 0
        let total = 0
        for (let ink = 0; ink < 256; ink++) {
          if (this.shadeOf[ink] !== i) continue
          sum += ink * pixels[ink]
          total += pixels[ink]
        }
        if (total) shades[i] = sum / total
      }
    }
    assign()
    return shades.slice(1).map((s) => s / 255)
  }

  tile(glyph: number) {
    let tile = this.tiles.get(glyph)
    if (!tile) this.tiles.set(glyph, (tile = this.raw(glyph).map((ink) => this.shadeOf[ink])))
    return tile
  }

  private raw(glyph: number) {
    const { ink, width, columns, cellWidth, cellHeight } = this.sheet
    const out = new Uint8Array(cellWidth * cellHeight)
    if (!glyph) return out
    const x = (glyph % columns) * cellWidth
    const y = Math.floor(glyph / columns) * cellHeight
    for (let r = 0; r < cellHeight; r++) {
      const from = (y + r) * width + x
      out.set(ink.subarray(from, from + cellWidth), r * cellWidth)
    }
    return out
  }
}

type Lab = [number, number, number]

/** The colors of the characters, brought down to a set that fits in the file. */
class Inks {
  private counts = new Map<number, number>()
  private labs: Lab[] = []
  private known = new Map<number, { lab: Lab; nearest: number; off: number }>()
  private paper: Rgb

  constructor(paper: Rgb) {
    this.paper = paper
  }

  count(color: number) {
    this.counts.set(color, (this.counts.get(color) ?? 0) + 1)
  }

  get some() {
    return this.counts.size > 0
  }

  settle(limit: number): Rgb[] {
    let inks = [...this.counts.keys()].map(unpack)
    if (inks.length > limit) {
      const samples: number[] = []
      for (const [color, count] of this.counts) {
        // Common colors count for more, without drowning out the rare ones.
        for (let n = Math.ceil(Math.log2(count + 1)); n > 0; n--) samples.push(...unpack(color), 255)
      }
      inks = quantize(Uint8Array.from(samples), limit).map(([r, g, b]) => [r, g, b])
    }
    if (!inks.length) inks = [this.paper]
    this.labs = inks.map(toLab)
    return inks
  }

  /**
   * The ink for a color. Sticks with the one the cell already had, or else its neighbor's,
   * when that's too close to tell apart. -1 for either means there is none to stick with.
   */
  pick(color: number, had: number, beside: number) {
    let c = this.known.get(color)
    if (!c) {
      const lab = toLab(unpack(color))
      const offs = this.labs.map((ink) => distance(lab, ink))
      const off = Math.min(...offs)
      this.known.set(color, (c = { lab, nearest: offs.indexOf(off), off }))
    }
    if (had >= 0 && distance(c.lab, this.labs[had]) <= Math.max(DRIFT, c.off)) return had
    if (beside >= 0 && distance(c.lab, this.labs[beside]) <= Math.max(ALIKE, c.off)) return beside
    return c.nearest
  }
}

const unpack = (color: number): Rgb => [color >> 16, (color >> 8) & 255, color & 255]
const distance = (a: Lab, b: Lab) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2])

/** sRGB to Oklab, where equal distances look about equally different. */
function toLab(rgb: Rgb): Lab {
  const [r, g, b] = rgb.map((v) => (v <= 10.31475 ? v / 3294.6 : ((v / 255 + 0.055) / 1.055) ** 2.4))
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
