import { useEffect, useRef } from 'react'
import { DEFAULTS } from '../settings'
import { getSettings, patch } from '../store'
import { studio } from '../studio'

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** The artwork. Drag to orbit, shift- or right-drag to shift, wheel or pinch to zoom. */
export function Stage() {
  const host = useRef<HTMLDivElement>(null)

  useEffect(() => studio.mount(host.current!), [])

  useEffect(() => {
    const el = host.current!
    const pointers = new Map<number, { x: number; y: number }>()
    let pinch = 0

    const spread = () => {
      const [a, b] = [...pointers.values()]
      return Math.hypot(a.x - b.x, a.y - b.y)
    }
    const down = (e: PointerEvent) => {
      if (e.button === 1) return
      el.setPointerCapture(e.pointerId)
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY })
      if (pointers.size === 2) pinch = spread()
      el.classList.add('dragging')
    }
    const move = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId)
      if (!last) return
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
      if (!pointers.size) el.classList.remove('dragging')
    }
    const wheel = (e: WheelEvent) => {
      e.preventDefault()
      const step = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY
      patch({ zoom: clamp(getSettings().zoom * Math.exp(-step * (e.ctrlKey ? 0.01 : 0.0015)), 0.2, 6) })
    }
    const menu = (e: Event) => e.preventDefault()
    const recentre = () =>
      patch({
        camAz: DEFAULTS.camAz,
        camEl: DEFAULTS.camEl,
        camRoll: DEFAULTS.camRoll,
        zoom: DEFAULTS.zoom,
        panX: DEFAULTS.panX,
        panY: DEFAULTS.panY,
      })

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
      title="Drag to orbit, shift-drag to move, scroll to zoom, double-click to recentre"
    />
  )
}
