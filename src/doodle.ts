/**
 * Drawn outlines: how they're kept, mirrored, joined, smoothed and made to wobble. Works like
 * the doodle pad in Plotka. Nothing here needs a browser, except paintDoodle's canvas.
 *
 * Coordinates are measured from the middle of the pad, y down. The short side of the pad is
 * about BOARD long.
 */

import type { Settings } from './settings'

export interface Point {
  x: number
  y: number
}

export interface Symmetry {
  mirror: boolean
  /** Turned copies around the middle, 1 being just the stroke itself */
  copies: number
  /** The mirror line in degrees: 0 is level, 90 is upright */
  angle: number
}

/** A stroke as drawn, with the brush and the symmetry that were on at the time. One point is a dot. */
export interface Stroke {
  points: Point[]
  /** Of the brush */
  width: number
  symmetry: Symmetry
}

/** A point of a line and how wide the line is there. Strokes of different widths can be joined. */
export interface Dot extends Point {
  w: number
}

/** Something to fill or trace. Closed lines don't repeat their first point. */
export interface Line {
  points: Dot[]
  closed: boolean
  /** The stroke it started as. Reflections share it. */
  stroke: number
}

export interface LineOptions {
  /** 0..1 */
  smooth: number
  noise: number
  noiseSize: number
  /** Keeps sharp turns when smoothing */
  corners: boolean
  /** Ends this close join up */
  close: number
  /** Noise that respects each stroke's symmetry */
  even: boolean
}

export const BOARD = 1000
export const MAX_COPIES = 12
export const BRUSH = 44
export const MAX_BRUSH = 200
/** Most characters one doodle can take up */
export const MAX_DOODLE = 60_000
const LIMIT = 2047

const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
const middle = (a: Dot, b: Dot): Dot => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, w: (a.w + b.w) / 2 })

// --- Keeping it as text --------------------------------------------------------------
// Short and safe in links: strokes with dots between them. Each starts with its symmetry and
// brush, then the steps from point to point, five bits to a character.

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

function writeNumber(n: number) {
  let v = n < 0 ? -n * 2 - 1 : n * 2
  let out = ''
  while (v > 31) {
    out += DIGITS[(v & 31) | 32]
    v >>= 5
  }
  return out + DIGITS[v]
}

export function writeDoodle(strokes: Stroke[]): string {
  return strokes
    .map(({ points, width, symmetry: { mirror, copies, angle } }) => {
      let x = 0
      let y = 0
      let out = writeNumber(mirror ? copies : -copies) + writeNumber((Math.round(angle) % 360) + 360 * Math.round(width))
      for (const p of points) {
        const [px, py] = [p.x, p.y].map((v) => Math.min(LIMIT, Math.max(-LIMIT, Math.round(v))))
        out += writeNumber(px - x) + writeNumber(py - y)
        x = px
        y = py
      }
      return out
    })
    .join('.')
}

let lastRead: { text: string; strokes: Stroke[] } = { text: '', strokes: [] }

/** Reads what writeDoodle wrote. Leaves out anything damaged. */
export function readDoodle(text: string): Stroke[] {
  if (text === lastRead.text) return lastRead.strokes
  const strokes: Stroke[] = []
  for (const part of text.split('.')) {
    const numbers: number[] = []
    let v = 0
    let shift = 0
    for (const c of part) {
      const d = DIGITS.indexOf(c)
      if (d < 0 || shift > 20) {
        numbers.length = 0
        break
      }
      v |= (d & 31) << shift
      shift += 5
      if (d & 32) continue
      numbers.push(v & 1 ? -(v + 1) / 2 : v / 2)
      v = shift = 0
    }
    const [copies, look, ...steps] = numbers
    if (!copies || Math.abs(copies) > MAX_COPIES || look < 0 || steps.length < 2) continue
    const points: Point[] = []
    let x = 0
    let y = 0
    for (let i = 0; i + 1 < steps.length; i += 2) {
      x = Math.min(LIMIT, Math.max(-LIMIT, x + steps[i]))
      y = Math.min(LIMIT, Math.max(-LIMIT, y + steps[i + 1]))
      points.push({ x, y })
    }
    strokes.push({
      points,
      // Doodles from before the brush could be changed say nothing about it.
      width: Math.min(MAX_BRUSH, Math.floor(look / 360) || BRUSH),
      symmetry: { mirror: copies > 0, copies: Math.abs(copies), angle: look % 360 },
    })
  }
  lastRead = { text, strokes }
  return strokes
}

/** Drops points that hardly matter, so a stroke is kept as drawn but takes little room. */
export function simplify(points: Point[], tolerance = 1): Point[] {
  if (points.length < 3) return points
  const keep = new Uint8Array(points.length)
  keep[0] = keep[points.length - 1] = 1
  const stack = [[0, points.length - 1]]
  while (stack.length) {
    const [i, j] = stack.pop()!
    let best = -1
    let most = tolerance
    for (let k = i + 1; k < j; k++) {
      const d = toSegment(points[k], points[i], points[j])
      if (d > most) {
        most = d
        best = k
      }
    }
    if (best < 0) continue
    keep[best] = 1
    stack.push([i, best], [best, j])
  }
  return points.filter((_, i) => keep[i])
}

function toSegment(p: Point, a: Point, b: Point) {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const l = dx * dx + dy * dy
  const t = l ? Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l)) : 0
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy)
}

/** The same doodle in no more than `most` characters, with a little less detail. Null if that can't be done. */
export function shorten(text: string, most: number): string | null {
  if (text.length <= most) return text
  const strokes = readDoodle(text)
  for (const tolerance of [1.5, 2.5, 4, 6, 9]) {
    const short = writeDoodle(strokes.map((s) => ({ ...s, points: simplify(s.points, tolerance) })))
    if (short.length <= most) return short
  }
  return null
}

/** How far a point is from a stroke's line. */
export function distanceTo(points: Point[], p: Point) {
  let least = dist(points[0], p)
  for (let i = 1; i < points.length; i++) least = Math.min(least, toSegment(p, points[i - 1], points[i]))
  return least
}

// --- Symmetry ------------------------------------------------------------------------

/** A turn, or a turn and a reflection: x' = ax + by, y' = cx + dy */
type Turn = [a: number, b: number, c: number, d: number]

const turnedBy = ([a, b, c, d]: Turn, { x, y }: Point): Point => ({ x: a * x + b * y, y: c * x + d * y })

/** Every way a stroke is repeated. The first leaves it where it is. */
function turnsOf({ mirror, copies, angle }: Symmetry): Turn[] {
  const out: Turn[] = []
  for (let k = 0; k < copies; k++) {
    const t = (k / copies) * Math.PI * 2
    out.push([Math.cos(t), -Math.sin(t), Math.sin(t), Math.cos(t)])
  }
  if (!mirror) return out
  for (let k = 0; k < copies; k++) {
    const t = (k / copies) * Math.PI * 2 - (angle * Math.PI) / 90
    out.push([Math.cos(t), Math.sin(t), Math.sin(t), -Math.cos(t)])
  }
  return out
}

/** The angles of the mirror lines, in degrees. The first is the one that was set. */
export const mirrorAngles = ({ mirror, copies, angle }: Symmetry) =>
  mirror ? Array.from({ length: copies }, (_, k) => angle + (k * 180) / copies) : []

/** A stroke and all its reflections, as they're drawn. */
export const reflections = ({ points, symmetry }: Pick<Stroke, 'points' | 'symmetry'>): Point[][] =>
  turnsOf(symmetry).map((t) => points.map((p) => turnedBy(t, p)))

/** Whether two strokes lie on top of each other, as a line along the mirror and its reflection do. */
function same(a: Point[], b: Point[]) {
  const near = 5
  const center = (l: Point[]) => {
    const s = l.reduce((sum, p) => ({ x: sum.x + p.x, y: sum.y + p.y }), { x: 0, y: 0 })
    return { x: s.x / l.length, y: s.y / l.length }
  }
  return dist(center(a), center(b)) < near && b.every((p) => distanceTo(a, p) < near)
}

// --- From strokes to outlines --------------------------------------------------------

const lengthOf = (l: Point[]) => l.reduce((sum, p, i) => (i ? sum + dist(p, l[i - 1]) : 0), 0)

interface Piece extends Line {
  turns: Turn[]
}

/** Whether a stroke's own ends meet. A long way round, it's easy to miss the start by more. */
export function meets(points: Point[], close: number) {
  if (points.length < 3) return false
  const length = lengthOf(points)
  const near = Math.min(close * 2.5, Math.max(close, length * 0.05))
  return length > 3 * close && dist(points[0], points[points.length - 1]) <= near
}

function closeUp(line: Piece, close: number): Piece {
  if (line.closed || !meets(line.points, close)) return line
  const { points } = line
  return { ...line, closed: true, points: [middle(points[0], points[points.length - 1]), ...points.slice(1, -1)] }
}

/** Joins open lines where two ends meet. Where several do, there's no telling which belong together. */
function joinUp(lines: Piece[], close: number): Piece[] {
  if (close <= 0) return lines
  const open = lines.filter((l) => !l.closed && l.points.length > 1)
  const at = (end: number) => {
    const { points } = open[end >> 1]
    return end & 1 ? points[points.length - 1] : points[0]
  }
  const ends = open.length * 2
  const partner = new Int32Array(ends).fill(-1)
  const near = Array.from({ length: ends }, () => [] as number[])
  // Sorted into squares, so only ends in neighboring ones have to be compared.
  const squares = new Map<string, number[]>()
  for (let i = 0; i < ends; i++) {
    const { x, y } = at(i)
    const [sx, sy] = [Math.floor(x / close), Math.floor(y / close)]
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const j of squares.get(`${sx + dx},${sy + dy}`) ?? []) {
          if (i >> 1 === j >> 1 || dist(at(i), at(j)) > close) continue
          near[i].push(j)
          near[j].push(i)
        }
      }
    }
    const here = squares.get(`${sx},${sy}`)
    if (here) here.push(i)
    else squares.set(`${sx},${sy}`, [i])
  }
  /** The nearest end, unless another is about as near */
  const mate = near.map((others, i) => {
    const away = others.map((j) => ({ j, d: dist(at(i), at(j)) })).sort((a, b) => a.d - b.d)
    return away.length && (away.length < 2 || away[1].d > away[0].d * 2 + 4) ? away[0].j : -1
  })
  mate.forEach((j, i) => {
    if (j >= 0 && mate[j] === i) partner[i] = j
  })

  const used = new Uint8Array(open.length)
  const joined: Piece[] = []
  const walk = (start: number) => {
    // `start` is the end where the line begins.
    const first = open[start >> 1]
    const points: Dot[] = []
    let stroke = first.stroke
    let from = start
    for (;;) {
      const line = open[from >> 1]
      used[from >> 1] = 1
      stroke = Math.min(stroke, line.stroke)
      const run = from & 1 ? [...line.points].reverse() : line.points
      if (points.length) points[points.length - 1] = middle(points[points.length - 1], run[0])
      points.push(...run.slice(points.length ? 1 : 0))
      const next = partner[from ^ 1]
      if (next < 0) break
      if (used[next >> 1]) {
        // Back at the beginning.
        points[0] = middle(points[0], points.pop()!)
        joined.push({ points, closed: true, stroke, turns: first.turns })
        return
      }
      from = next
    }
    joined.push({ points, closed: false, stroke, turns: first.turns })
  }
  for (let i = 0; i < ends; i++) if (!used[i >> 1] && partner[i] < 0) walk(i)
  for (let i = 0; i < open.length; i++) if (!used[i]) walk(i * 2)
  return [...lines.filter((l) => l.closed || l.points.length < 2), ...joined]
}

/** Spacing of points before smoothing */
const STEP = 4

function resample(points: Dot[], closed: boolean): Dot[] {
  const path = closed ? [...points, points[0]] : points
  const count = Math.max(closed ? 8 : 1, Math.round(lengthOf(path) / STEP))
  const step = lengthOf(path) / count
  const out = [path[0]]
  let along = 0
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]
    const b = path[i]
    const d = dist(a, b)
    while (out.length < count && out.length * step <= along + d) {
      const t = (out.length * step - along) / d
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, w: a.w + (b.w - a.w) * t })
    }
    along += d
  }
  if (!closed) out.push(path[path.length - 1])
  return out
}

/** Averages every point with its neighbors. The ends of an open line stay put. */
function blur(points: Dot[], sigma: number, closed: boolean): Dot[] {
  const n = points.length
  if (sigma < 0.3 || n < 3) return points
  const reach = Math.min(Math.ceil(sigma * 3), closed ? n >> 1 : n)
  const weights = Array.from({ length: reach + 1 }, (_, k) => Math.exp((-k * k) / (2 * sigma * sigma)))
  return points.map((p, i) => {
    const most = closed ? reach : Math.min(reach, i, n - 1 - i)
    let { x, y, w } = p
    let sum = 1
    for (let k = 1; k <= most; k++) {
      const a = points[(i - k + n) % n]
      const b = points[(i + k) % n]
      x += (a.x + b.x) * weights[k]
      y += (a.y + b.y) * weights[k]
      w += (a.w + b.w) * weights[k]
      sum += 2 * weights[k]
    }
    return { x: x / sum, y: y / sum, w: w / sum }
  })
}

/**
 * Points where the line turns by more than about 50° at once. The more it's to be smoothed, the
 * wider this looks, so that a shaky hand doesn't count as corners.
 */
function findCorners(raw: Dot[], closed: boolean, amount: number): number[] {
  const points = blur(raw, 2 + amount * 3, closed)
  const n = points.length
  const reach = Math.round(5 + amount * 7)
  const turnOver = (i: number, far: number) => {
    const p = points[i]
    const a = points[(i - far + n) % n]
    const b = points[(i + far) % n]
    const before = Math.atan2(p.y - a.y, p.x - a.x)
    const after = Math.atan2(b.y - p.y, b.x - p.x)
    const d = Math.abs(after - before)
    return Math.min(d, Math.PI * 2 - d)
  }
  const turn = points.map((_, i) => {
    if (n < reach * 3 || (!closed && (i < reach || i >= n - reach))) return 0
    const d = turnOver(i, reach)
    // A corner turns all at once. Something small and round turns only half as far over half the way.
    return turnOver(i, Math.ceil(reach / 2)) > d * 0.64 ? d : 0
  })
  const sharp = (50 * Math.PI) / 180
  return turn.flatMap((t, i) => {
    if (t < sharp) return []
    // The sharpest of its neighbors, and only the first if there's a tie.
    for (let k = 1; k <= reach; k++) {
      if (turn[(i - k + n) % n] >= t && (closed || i >= k)) return []
      if (turn[(i + k) % n] > t && (closed || i + k < n)) return []
    }
    return [i]
  })
}

function smoothLine(points: Dot[], closed: boolean, amount: number, corners: boolean): Dot[] {
  const soften = (run: Dot[], loop: boolean) =>
    // Small things would melt away at the strength that suits big ones.
    blur(run, Math.min(70 * amount * amount, run.length * STEP * 0.05) / STEP, loop)
  const cuts = corners ? findCorners(points, closed, amount) : []
  if (!cuts.length) return soften(points, closed)
  if (closed) {
    // Start at a corner and come back to it.
    const loop = [...points.slice(cuts[0]), ...points.slice(0, cuts[0] + 1)]
    return smoothRuns(loop, cuts.map((c) => c - cuts[0]), soften).slice(0, -1)
  }
  return smoothRuns(points, [0, ...cuts], soften)
}

function smoothRuns(points: Dot[], starts: number[], soften: (run: Dot[], loop: boolean) => Dot[]) {
  return starts.flatMap((from, i) => {
    const run = soften(points.slice(from, (starts[i + 1] ?? points.length - 1) + 1), false)
    return i ? run.slice(1) : run
  })
}

/** Smooth random values from about -1 to 1. */
function noise(x: number, y: number) {
  const x0 = Math.floor(x)
  const y0 = Math.floor(y)
  const slope = (cx: number, cy: number) => {
    let h = Math.imul(cx, 374761393) ^ Math.imul(cy, 668265263)
    h = Math.imul(h ^ (h >>> 13), 1274126177)
    const a = ((h ^ (h >>> 16)) >>> 0) * ((Math.PI * 2) / 2 ** 32)
    return Math.cos(a) * (x - cx) + Math.sin(a) * (y - cy)
  }
  const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10)
  const u = ease(x - x0)
  const v = ease(y - y0)
  const top = slope(x0, y0) * (1 - u) + slope(x0 + 1, y0) * u
  const bottom = slope(x0, y0 + 1) * (1 - u) + slope(x0 + 1, y0 + 1) * u
  return (top * (1 - v) + bottom * v) * 1.5
}

/** Moves a line about, like a shaky hand. Lines that meet still meet, as they share one field. */
function shake(points: Dot[], turns: Turn[], { noise: amount, noiseSize, even }: LineOptions): Dot[] {
  const size = 40 * 8 ** noiseSize
  const far = amount * 60
  const push = (p: Point): Point => ({
    x: noise(p.x / size, p.y / size) * far,
    y: noise(p.x / size + 31.7, p.y / size + 17.3) * far,
  })
  const group = even ? turns : turns.slice(0, 1)
  // Averaging makes unrelated values smaller, so scale them back up.
  const scale = 1 / Math.sqrt(group.length)
  return points.map((p) => {
    let { x, y } = p
    for (const t of group) {
      const d = push(turnedBy(t, p))
      // Back the way it was turned, which for these is the same numbers with b and c swapped.
      x += (t[0] * d.x + t[2] * d.y) * scale
      y += (t[1] * d.x + t[3] * d.y) * scale
    }
    return { x, y, w: p.w }
  })
}

/** Halves of a shape that end this close to each other at the mirror join up, whatever `close` is. */
const MIRROR_GAP = 30

/** The finished outlines, in the order they were drawn. */
export function doodleLines(strokes: Stroke[], options: LineOptions): Line[] {
  const pieces = strokes.flatMap((stroke, index) => {
    const turns = turnsOf(stroke.symmetry)
    const copies: Point[][] = []
    for (const copy of reflections(stroke)) if (!copies.some((c) => same(c, copy))) copies.push(copy)
    const own = copies.map((copy) => {
      const points = copy.map((p) => ({ ...p, w: stroke.width }))
      return closeUp({ points, closed: false, stroke: index, turns }, options.close)
    })
    return joinUp(own, Math.max(options.close, MIRROR_GAP)).map((l) => closeUp(l, options.close))
  })
  return joinUp(pieces, options.close)
    .map((l) => closeUp(l, options.close))
    .sort((a, b) => a.stroke - b.stroke)
    .map(({ points, closed, stroke, turns }) => {
      if (points.length < 2) return { points, closed: false, stroke }
      let line = smoothLine(resample(points, closed), closed, options.smooth, options.corners)
      if (options.noise > 0) line = shake(line, turns, options)
      return { points: line, closed, stroke }
    })
}

export function boundsOf(lines: Point[][]) {
  const box = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity }
  for (const { x, y } of lines.flat()) {
    box.x0 = Math.min(box.x0, x)
    box.y0 = Math.min(box.y0, y)
    box.x1 = Math.max(box.x1, x)
    box.y1 = Math.max(box.y1, y)
  }
  return box
}

let lastLines: { key: string; lines: Line[] } = { key: '', lines: [] }

/** What the settings make of the strokes. The pad and the balloon both ask, so the last answer is kept. */
export function linesOf(s: Settings): Line[] {
  const options: LineOptions = {
    smooth: s.doodleSmooth,
    noise: s.doodleNoise,
    noiseSize: s.doodleNoiseSize,
    corners: s.doodleCorners,
    close: s.doodleJoin,
    even: s.doodleEven,
  }
  const key = JSON.stringify([s.doodle, options])
  if (key !== lastLines.key) lastLines = { key, lines: doodleLines(readDoodle(s.doodle), options) }
  return lastLines.lines
}

// --- Drawing -------------------------------------------------------------------------

export interface PaintOptions {
  fill: boolean
  outline: boolean
  /** Makes every line wider or thinner */
  scale: number
  /** Shapes inside other shapes cut holes in them */
  holes: boolean
  /** Colors for the nth stroke */
  fillColor(n: number): string
  lineColor(n: number): string
}

export function trace(ctx: CanvasRenderingContext2D, points: Point[], closed: boolean) {
  const [first, ...rest] = points
  ctx.moveTo(first.x, first.y)
  // A dot needs some length, or nothing is drawn.
  if (!rest.length) ctx.lineTo(first.x + 0.01, first.y)
  for (const p of rest) ctx.lineTo(p.x, p.y)
  if (closed) ctx.closePath()
}

function contains(shape: Point[], { x, y }: Point) {
  let inside = false
  for (let i = 0, j = shape.length - 1; i < shape.length; j = i++) {
    const a = shape[i]
    const b = shape[j]
    if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

/** How many other shapes each one lies wholly inside of. Those that merely overlap don't count. */
function depths(shapes: Point[][]) {
  const boxes = shapes.map((s) => boundsOf([s]))
  return shapes.map((inner, i) => {
    const a = boxes[i]
    return shapes.filter((outer, j) => {
      const b = boxes[j]
      if (i === j || a.x0 <= b.x0 || a.y0 <= b.y0 || a.x1 >= b.x1 || a.y1 >= b.y1) return false
      const every = Math.max(1, Math.floor(inner.length / 24))
      return inner.every((p, k) => k % every || contains(outer, p))
    }).length
  })
}

/** Fills first, then lines on top. Open lines have nothing to fill, so they're always traced. */
export function paintDoodle(ctx: CanvasRenderingContext2D, lines: Line[], o: PaintOptions) {
  const order = [...new Set(lines.map((l) => l.stroke))]
  const closed = lines.filter((l) => l.closed)
  if (o.fill) {
    const depth = o.holes ? depths(closed.map((l) => l.points)) : closed.map(() => 0)
    const inward = closed.map((_, i) => i).sort((a, b) => depth[a] - depth[b])
    for (const i of inward) {
      ctx.globalCompositeOperation = depth[i] % 2 ? 'destination-out' : 'source-over'
      ctx.beginPath()
      trace(ctx, closed[i].points, true)
      ctx.fillStyle = o.fillColor(order.indexOf(closed[i].stroke))
      ctx.fill()
    }
    ctx.globalCompositeOperation = 'source-over'
  }
  paintLines(ctx, lines, o)
}

export function paintLines(ctx: CanvasRenderingContext2D, lines: Line[], o: PaintOptions) {
  const order = [...new Set(lines.map((l) => l.stroke))]
  ctx.lineCap = ctx.lineJoin = 'round'
  for (const l of lines) {
    if (l.closed && !o.outline) continue
    ctx.strokeStyle = o.lineColor(order.indexOf(l.stroke))
    const [first] = l.points
    if (l.points.every((p) => Math.abs(p.w - first.w) < 0.1)) {
      ctx.lineWidth = first.w * o.scale
      ctx.beginPath()
      trace(ctx, l.points, l.closed)
      ctx.stroke()
      continue
    }
    // One width at a time, so a thick stroke tapers into the thin one it's joined to.
    l.points.forEach((p, i) => {
      const from = l.points[i - 1] ?? (l.closed ? l.points[l.points.length - 1] : p)
      ctx.lineWidth = ((from.w + p.w) / 2) * o.scale
      ctx.beginPath()
      trace(ctx, [from, p], false)
      ctx.stroke()
    })
  }
}
