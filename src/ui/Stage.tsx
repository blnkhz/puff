import { useEffect, useRef } from 'react'
import { SLOP, type Poke } from '../engine/poke'
import { DEFAULTS } from '../settings'
import { getSettings, patch, useSetting } from '../store'
import { studio } from '../studio'

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Zooming and moving belong to the format while there is one, and to the camera otherwise. */
function zoomBy(factor: number) {
  const s = getSettings()
  if (s.format === 'window') patch({ zoom: clamp(s.zoom * factor, 0.2, 6) })
  else patch({ shotZoom: clamp(s.shotZoom * factor, 0.2, 6) })
}
function moveBy(dx: number, dy: number, el: HTMLElement) {
  const s = getSettings()
  const { width, height } = studio.state.shotBox ?? { width: el.clientWidth, height: el.clientHeight }
  const x = (dx / width) * 2
  const y = (-dy / height) * 2
  if (s.format === 'window') patch({ panX: clamp(s.panX + x, -1.5, 1.5), panY: clamp(s.panY + y, -1.5, 1.5) })
  else patch({ shotX: clamp(s.shotX + x, -1.5, 1.5), shotY: clamp(s.shotY + y, -1.5, 1.5) })
}

/** The artwork. Drag to orbit, press to dent it if that's on, shift- or right-drag to shift, wheel or pinch to zoom. */
export function Stage() {
  const host = useRef<HTMLDivElement>(null)
  const poke = useSetting('poke')

  useEffect(() => studio.mount(host.current!), [])

  useEffect(() => {
    const el = host.current!
    const pointers = new Map<number, { x: number; y: number }>()
    let pinch = 0
    let poke: Poke | null = null
    /** Where a press began, until it turns out to be a drag */
    let pressed: { x: number; y: number } | null = null
    const release = () => {
      if (poke) poke.held = false
      poke = pressed = null
    }
    const spot = (e: MouseEvent) => {
      const box = el.getBoundingClientRect()
      return [e.clientX - box.left, e.clientY - box.top] as const
    }

    const spread = () => {
      const [a, b] = [...pointers.values()]
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    const down = (e: PointerEvent) => {
      if (e.button === 1) return
      el.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2) pinch = spread()
      release()
      if (pointers.size === 1 && e.button === 0 && !e.shiftKey) {
        poke = studio.engine?.press(...spot(e)) ?? null
        pressed = { x: e.clientX, y: e.clientY }
      }
      el.classList.add('dragging')
    }
    const move = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId)
      if (!last) return
      if (pressed) {
        // A finger is never quite still, and a press shouldn't nudge the camera.
        if (Math.hypot(e.clientX - pressed.x, e.clientY - pressed.y) < SLOP) return
        release()
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
        return
      }
      const dx = e.clientX - last.x
      const dy = e.clientY - last.y
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const s = getSettings()
      if (pointers.size === 2) {
        const now = spread()
        if (pinch > 0) zoomBy(now / pinch)
        pinch = now
        // Each finger brings half of the movement.
        moveBy(dx / 2, dy / 2, el)
      } else if (e.shiftKey || e.buttons & 2) {
        moveBy(dx, dy, el)
      } else {
        patch({ camAz: wrap(s.camAz - dx * 0.4), camEl: clamp(s.camEl + dy * 0.4, -89, 89) })
      }
    }
    const up = (e: PointerEvent) => {
      pointers.delete(e.pointerId)
      pinch = 0
      release()
      if (!pointers.size) el.classList.remove('dragging')
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      zoomBy(Math.exp(-step * (e.ctrlKey ? 0.01 : 0.0015)))
    }
    const menu = (e: Event) => e.preventDefault()
    const recenter = (e: MouseEvent) => {
      // Two quick pokes aren't a request to move the camera.
      if (getSettings().poke && studio.engine?.pick(...spot(e))) return
      if (getSettings().format !== 'window') return studio.fitShot()
      patch({
        camAz: DEFAULTS.camAz,
        camEl: DEFAULTS.camEl,
        camRoll: DEFAULTS.camRoll,
        zoom: DEFAULTS.zoom,
        panX: DEFAULTS.panX,
        panY: DEFAULTS.panY,
      })
    }

    el.addEventListener('pointerdown', down)
    el.addEventListener('pointermove', move)
    el.addEventListener('pointerup', up)
    el.addEventListener('pointercancel', up)
    el.addEventListener('wheel', wheel, { passive: false })
    el.addEventListener('contextmenu', menu)
    el.addEventListener('dblclick', recenter)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('contextmenu', menu)
      el.removeEventListener('dblclick', recenter)
    }
  }, [])

  return (
    <div
      ref={host}
      className="stage"
      role="img"
      aria-label="Animated ASCII artwork"
      title={
        poke
          ? 'Press to poke, drag to orbit, shift-drag to move, scroll to zoom. Double-click the background to recenter.'
          : 'Drag to orbit, shift-drag to move, scroll to zoom, double-click to recenter.'
      }
    />
  )
}
