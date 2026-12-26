import { patch, useSetting } from '../store'

const rad = Math.PI / 180

/** A ball lit from wherever you drag. The rim is light from the side; past it is behind. */
export function LightPad() {
  const az = useSetting('lightAz')
  const el = useSetting('lightEl')
  const x = Math.sin(az * rad) * Math.cos(el * rad)
  const y = Math.sin(el * rad)
  const behind = Math.cos(az * rad) < 0

  const aim = (e: React.PointerEvent<HTMLDivElement>) => {
    const box = e.currentTarget.getBoundingClientRect()
    let px = ((e.clientX - box.left) / box.width) * 2 - 1
    let py = 1 - ((e.clientY - box.top) / box.height) * 2
    const r = Math.hypot(px, py)
    if (r > 0.999) {
      px *= 0.999 / r
      py *= 0.999 / r
    }
    const lightEl = Math.asin(py)
    const lightAz = Math.asin(Math.max(-1, Math.min(1, px / Math.cos(lightEl))))
    patch({ lightAz: Math.round(lightAz / rad), lightEl: Math.round(lightEl / rad) })
  }

  return (
    <div
      className="lightpad"
      aria-hidden="true"
      style={
        {
          '--x': `${50 + x * 50}%`,
          '--y': `${50 - y * 50}%`,
          '--lit': behind ? 0.25 : 1,
        } as React.CSSProperties
      }
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        aim(e)
      }}
      onPointerMove={(e) => {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) aim(e)
      }}
    >
      <i />
    </div>
  )
}
