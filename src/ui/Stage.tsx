import { useEffect, useRef } from 'react'
import { SLOP, type Poke } from '../engine/poke'
import { DEFAULTS } from '../settings'
import { getSettings, patch } from '../store'
import { studio } from '../studio'

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** The artwork. Press to dent it, drag to orbit, shift- or right-drag to shift, wheel or pinch to zoom. */
export function Stage() {
  const host = useRef<HTMLDivElement>(null)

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
        if (poke) pressed = { x: e.clientX, y: e.clientY }
      }
      el.classList.add('dragging')
    }
    const move = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId)
      if (!last) return
      if (pressed) {
        // A finger is never quite still, and a poke shouldn't nudge the camera.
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
        if (pinch > 0) patch({ zoom: clamp((s.zoom * now) / pinch, 0.2, 6) })
        pinch = now
      } else if (e.shiftKey || e.buttons & 2) {
        patch({
          panX: clamp(s.panX + (dx / el.clientWidth) * 2, -1.5, 1.5),
          panY: clamp(s.panY - (dy / el.clientHeight) * 2, -1.5, 1.5),
        })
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
      patch({ zoom: clamp(getSettings().zoom * Math.exp(-step * (e.ctrlKey ? 0.01 : 0.0015)), 0.2, 6) })
    }
    const menu = (e: Event) => e.preventDefault()
    const recentre = (e: MouseEvent) => {
      // Two quick pokes aren't a request to move the camera.
      if (getSettings().squish && studio.engine?.pick(...spot(e))) return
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
    el.addEventListener('dblclick', recentre)
    return () => {
      el.removeEventListener('pointerdown', down)
      el.removeEventListener('pointermove', move)
      el.removeEventListener('pointerup', up)
      el.removeEventListener('pointercancel', up)
      el.removeEventListener('wheel', wheel)
      el.removeEventListener('contextmenu', menu)
      el.removeEventListener('dblclick', recentre)
    }
  }, [])

  return (
    <div
      ref={host}
      className="stage"
      role="img"
      aria-label="Animated ASCII artwork"
      title="Press to poke, drag to orbit, shift-drag to move, scroll to zoom. Double-click the background to recentre."
    />
  )
}
