import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  BOARD,
  MAX_DOODLE,
  distanceTo,
  linesOf,
  meets,
  mirrorAngles,
  paintDoodle,
  readDoodle,
  reflections,
  simplify,
  trace,
  writeDoodle,
  type Point,
  type Stroke,
  type Symmetry,
} from '../doodle'
import { RANGES, type Settings } from '../settings'
import { getSettings, patch, undo, useCanUndo, useSettings } from '../store'
import { studio } from '../studio'
import { Slider, Toggle } from './controls'

type Tool = 'draw' | 'erase'

const symmetryOf = (s: Settings): Symmetry => ({ mirror: s.doodleMirror, copies: s.doodleCopies, angle: s.doodleAngle })

/** How near the eraser has to come, and how close the mirror's handles are grabbed, in screen pixels */
const REACH = 12
/** Where the mirror's handles sit, from the middle */
const HANDLE = BOARD * 0.44

const polar = (degrees: number, far: number): Point => ({
  x: Math.cos((degrees * Math.PI) / 180) * far,
  y: Math.sin((degrees * Math.PI) / 180) * far,
})

/** Keeps a straight line on the nearest 15°. */
function straighten(from: Point, to: Point): Point {
  const step = Math.PI / 12
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step
  const far = Math.hypot(to.x - from.x, to.y - from.y)
  return { x: from.x + Math.cos(angle) * far, y: from.y + Math.sin(angle) * far }
}

/** Covers the stage while a doodle is being drawn. */
export function DoodlePad() {
  const s = useSettings()
  const canUndo = useCanUndo()
  const [tool, setTool] = useState<Tool>('draw')
  const wrap = useRef<HTMLDivElement>(null)
  /** What's been drawn, and on top of that what's changing: the current stroke and the guides */
  const base = useRef<HTMLCanvasElement>(null)
  const top = useRef<HTMLCanvasElement>(null)
  const empty = !s.doodle

  const {
    doodle, doodleSmooth, doodleNoise, doodleNoiseSize, doodleCorners, doodleJoin, doodleEven,
    doodleFill, doodleOutline, doodleScale, doodleHoles, doodleBrush, doodleMirror, doodleCopies, doodleAngle, ink, paper,
  } = s
  const lines = useMemo(
    () => linesOf(getSettings()),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- everything linesOf reads
    [doodle, doodleSmooth, doodleNoise, doodleNoiseSize, doodleCorners, doodleJoin, doodleEven],
  )

  /** Sizes a canvas to the pad, puts 0,0 in the middle and wipes it. */
  const ready = useCallback((canvas: HTMLCanvasElement) => {
    const { clientWidth: w, clientHeight: h } = wrap.current!
    const ratio = window.devicePixelRatio || 1
    const [W, H] = [Math.round(w * ratio), Math.round(h * ratio)]
    if (canvas.width !== W || canvas.height !== H) Object.assign(canvas, { width: W, height: H })
    const ctx = canvas.getContext('2d')!
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, W, H)
    const scale = Math.min(W, H) / BOARD
    ctx.setTransform(scale, 0, 0, scale, W / 2, H / 2)
    return { ctx, px: ratio / scale }
  }, [])

  const drawBase = useCallback(() => {
    const { ctx, px } = ready(base.current!)
    if (doodleFill || doodleOutline) {
      const both = doodleFill && doodleOutline
      paintDoodle(ctx, lines, {
        fill: doodleFill,
        outline: doodleOutline,
        scale: doodleScale,
        holes: doodleHoles,
        fillColor: () => (both ? `color-mix(in srgb, ${ink} 35%, ${paper})` : ink),
        lineColor: () => ink,
      })
      return
    }
    // Nothing would show, but the strokes are still there.
    ctx.strokeStyle = ink
    ctx.lineWidth = 1.5 * px
    ctx.setLineDash([5 * px, 5 * px])
    ctx.beginPath()
    for (const l of lines) trace(ctx, l.points, l.closed)
    ctx.stroke()
    ctx.setLineDash([])
  }, [ready, lines, doodleFill, doodleOutline, doodleScale, doodleHoles, ink, paper])

  /** The stroke being drawn */
  const live = useRef<Point[] | null>(null)
  /** Where the mouse is, to show the size of the brush there */
  const hover = useRef<Point | null>(null)
  /** Shows the brush in the middle of the pad while its slider is being moved */
  const showing = useRef(false)

  const drawTop = useCallback(() => {
    const { ctx, px } = ready(top.current!)
    const symmetry = { mirror: doodleMirror, copies: doodleCopies, angle: doodleAngle }
    ctx.strokeStyle = ctx.fillStyle = ink
    ctx.lineCap = ctx.lineJoin = 'round'
    // As wide as it will be once it's drawn
    const width = doodleBrush * doodleScale

    if (live.current) {
      ctx.lineWidth = width
      for (const copy of reflections({ points: live.current, symmetry })) {
        ctx.beginPath()
        trace(ctx, copy, false)
        ctx.stroke()
      }
      // Letting go here closes the shape.
      if (meets(live.current, doodleJoin)) {
        const [first] = live.current
        ctx.lineWidth = 2 * px
        ctx.beginPath()
        ctx.arc(first.x, first.y, width / 2 + 7 * px, 0, Math.PI * 2)
        ctx.stroke()
      }
    }

    if (showing.current) {
      ctx.beginPath()
      ctx.arc(0, 0, width / 2, 0, Math.PI * 2)
      ctx.fill()
    } else if (hover.current && !live.current) {
      ctx.lineWidth = 1.5 * px
      const [here, ...others] = reflections({ points: [hover.current], symmetry }).flat()
      for (const p of tool === 'draw' ? [here, ...others] : [here]) {
        ctx.globalAlpha = p === here ? 1 : 0.45
        ctx.beginPath()
        ctx.arc(p.x, p.y, tool === 'draw' ? width / 2 : REACH * px, 0, Math.PI * 2)
        ctx.stroke()
      }
      ctx.globalAlpha = 1
    }

    const far = BOARD * 3
    const mirrors = mirrorAngles(symmetry)
    ctx.lineWidth = 1.25 * px
    ctx.setLineDash([6 * px, 6 * px])
    ctx.globalAlpha = 0.55
    ctx.beginPath()
    for (const angle of mirrors) {
      const a = polar(angle, far)
      ctx.moveTo(-a.x, -a.y)
      ctx.lineTo(a.x, a.y)
    }
    if (!mirrors.length && doodleCopies > 1) {
      for (let k = 0; k < doodleCopies; k++) {
        const a = polar((k * 360) / doodleCopies - 90, far)
        ctx.moveTo(0, 0)
        ctx.lineTo(a.x, a.y)
      }
    }
    ctx.stroke()
    ctx.setLineDash([])
    ctx.globalAlpha = 1
    if (mirrors.length) {
      for (const h of [polar(mirrors[0], HANDLE), polar(mirrors[0], -HANDLE)]) {
        ctx.beginPath()
        ctx.arc(h.x, h.y, 7 * px, 0, Math.PI * 2)
        ctx.fillStyle = paper
        ctx.fill()
        ctx.lineWidth = 2 * px
        ctx.stroke()
      }
    }
  }, [ready, tool, doodleMirror, doodleCopies, doodleAngle, doodleBrush, doodleScale, doodleJoin, ink, paper])

  const latest = useRef({ drawBase, drawTop, tool })
  useEffect(() => {
    latest.current = { drawBase, drawTop, tool }
  })
  useEffect(drawBase, [drawBase])
  useEffect(drawTop, [drawTop])

  const brush = useRef(doodleBrush)
  useEffect(() => {
    if (brush.current === doodleBrush) return
    brush.current = doodleBrush
    // With the mouse over the pad it's already shown there.
    if (hover.current) return
    const show = (on: boolean) => {
      showing.current = on
      wrap.current?.classList.toggle('busy', on)
      latest.current.drawTop()
    }
    show(true)
    const timer = setTimeout(() => show(false), 900)
    return () => clearTimeout(timer)
  }, [doodleBrush])

  useEffect(() => {
    const el = wrap.current!
    const resize = new ResizeObserver(() => {
      latest.current.drawBase()
      latest.current.drawTop()
    })
    resize.observe(el)

    /** Only one finger draws. Others, and a resting palm, are ignored. */
    let pointer: number | null = null
    let turning = false
    let frame = 0
    const redraw = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => latest.current.drawTop())
      el.classList.toggle('busy', !!live.current)
    }
    const scale = () => Math.min(el.clientWidth, el.clientHeight) / BOARD
    const at = (e: PointerEvent): Point => {
      const box = el.getBoundingClientRect()
      const inside = (v: number, size: number) => (Math.min(size, Math.max(0, v)) - size / 2) / scale()
      return { x: inside(e.clientX - box.left, box.width), y: inside(e.clientY - box.top, box.height) }
    }
    const onHandle = (p: Point) => {
      const { doodleMirror: on, doodleAngle: angle } = getSettings()
      const reach = (REACH + 4) / scale()
      return on && [1, -1].some((side) => {
        const h = polar(angle, HANDLE * side)
        return Math.hypot(h.x - p.x, h.y - p.y) < reach
      })
    }
    const turn = (p: Point, snap: boolean) => {
      const angle = (Math.atan2(p.y, p.x) * 180) / Math.PI
      const step = snap ? 15 : 1
      patch({ doodleAngle: (((Math.round(angle / step) * step) % 180) + 180) % 180 })
    }
    let erased: Point | null = null
    /** Erases all the way from the last point, so a quick flick doesn't jump over anything. */
    const eraseTo = (p: Point) => {
      const from = erased ?? p
      const steps = Math.max(1, Math.ceil((Math.hypot(p.x - from.x, p.y - from.y) * scale()) / REACH))
      for (let i = 1; i <= steps; i++) erase({ x: from.x + ((p.x - from.x) * i) / steps, y: from.y + ((p.y - from.y) * i) / steps })
      erased = p
    }
    const erase = (p: Point) => {
      const { doodle: text, doodleScale } = getSettings()
      const strokes = readDoodle(text)
      const reach = REACH / scale()
      const left = strokes.filter(
        (x) => !reflections(x).some((copy) => distanceTo(copy, p) < (x.width * doodleScale) / 2 + reach),
      )
      if (left.length < strokes.length) patch({ doodle: writeDoodle(left) })
    }
    const finish = () => {
      const points = live.current
      live.current = null
      redraw()
      if (!points) return
      const now = getSettings()
      const stroke: Stroke = { points: simplify(points), width: now.doodleBrush, symmetry: symmetryOf(now) }
      const text = writeDoodle([...readDoodle(now.doodle), stroke])
      if (text.length > MAX_DOODLE) return studio.notify("That's as much as one doodle can hold. Erase something to make room.")
      studio.setDrawing(true)
      patch({ doodle: text }, true)
    }

    const down = (e: PointerEvent) => {
      if (pointer !== null || e.button > 0) return
      e.preventDefault()
      pointer = e.pointerId
      el.setPointerCapture(e.pointerId)
      const p = at(e)
      if (onHandle(p)) turning = true
      else if (latest.current.tool === 'erase') {
        studio.setDrawing(true)
        erased = null
        eraseTo(p)
      } else {
        live.current = [p]
        redraw()
      }
    }
    const move = (e: PointerEvent) => {
      if (e.pointerId === pointer || pointer === null) hover.current = e.pointerType === 'touch' ? null : at(e)
      if (e.pointerId !== pointer) {
        if (pointer !== null) return
        const grab = onHandle(at(e))
        if (grab) hover.current = null
        el.classList.toggle('grab', grab)
        return redraw()
      }
      if (turning) return turn(at(e), e.shiftKey)
      const events = e.getCoalescedEvents?.() ?? []
      for (const each of events.length ? events : [e]) {
        const p = at(each)
        const points = live.current
        if (!points) eraseTo(p)
        else if (e.shiftKey) live.current = [points[0], straighten(points[0], p)]
        else if (Math.hypot(p.x - points[points.length - 1].x, p.y - points[points.length - 1].y) * scale() > 1.5) points.push(p)
      }
      redraw()
    }
    const up = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return
      pointer = null
      turning = false
      finish()
    }
    const cancel = (e: PointerEvent) => {
      if (e.pointerId !== pointer) return
      pointer = null
      turning = false
      live.current = null
      redraw()
    }
    // Safari on iPhones scrolls the page under a finger unless this is refused as well.
    const still = (e: TouchEvent) => e.preventDefault()
    const leave = () => {
      hover.current = null
      redraw()
    }
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof HTMLElement && !!e.target.closest('input:not([type=range]), textarea, select')
      if ((e.key === '[' || e.key === ']') && !typing) {
        const { doodleBrush: now } = getSettings()
        const [min, max] = RANGES.doodleBrush!
        const next = now + (e.key === ']' ? 1 : -1) * Math.max(2, Math.round(now / 16) * 2)
        patch({ doodleBrush: Math.min(max, Math.max(min, next)) })
      }
      if (e.key !== 'Escape') return
      if (live.current) {
        live.current = null
        redraw()
      } else if (getSettings().doodle) studio.setDrawing(false)
    }

    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', cancel)
    el.addEventListener('pointerleave', leave)
    el.addEventListener('touchstart', still, { passive: false })
    el.addEventListener('touchmove', still, { passive: false })
    window.addEventListener('keydown', key)
    return () => {
      resize.disconnect()
      cancelAnimationFrame(frame)
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', cancel)
      el.removeEventListener('pointerleave', leave)
      el.removeEventListener('touchstart', still)
      el.removeEventListener('touchmove', still)
      window.removeEventListener('keydown', key)
    }
  }, [])

  return (
    <div className="doodle">
      <div className="toolbar" role="group" aria-label="Doodle tools">
        <div className="chips">
          {(['draw', 'erase'] as const).map((t) => (
            <button type="button" className="chip" key={t} aria-pressed={tool === t} onClick={() => setTool(t)}>
              {t === 'draw' ? 'Draw' : 'Erase'}
            </button>
          ))}
        </div>
        <Slider k="doodleBrush" label="Brush" hint="How thick the next stroke is. The [ and ] keys do the same." />
        <Toggle k="doodleMirror" label="Mirror" hint="Reflects each stroke as you draw it" />
        {doodleMirror && <Slider k="doodleAngle" label="Angle" unit="°" hint="Or drag the ends of the mirror line. Shift snaps to 15°." />}
        <Slider k="doodleCopies" label="Copies" hint="Repeats each stroke around the middle, like a snowflake" />
        <div className="chips">
          <button type="button" className="chip" disabled={!canUndo} onClick={undo}>
            Undo
          </button>
          <button type="button" className="chip" disabled={empty} onClick={() => patch({ doodle: '' }, true)}>
            Clear
          </button>
          <button type="button" className="chip solid" disabled={empty} onClick={() => studio.setDrawing(false)}>
            Done
          </button>
        </div>
      </div>
      <div ref={wrap} className={`pad ${tool}`} role="img" aria-label="Doodle pad">
        <canvas ref={base} />
        <canvas ref={top} />
        {empty && (
          <p>
            Draw an outline here.
            <small>
              End where you started to make a shape you can fill.<span> Hold Shift for straight lines.</span>
            </small>
          </p>
        )}
      </div>
    </div>
  )
}
