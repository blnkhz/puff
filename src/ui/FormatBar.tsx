import { FORMATS, FORMAT_SCALE, GUIDES, formatOf, guideOf } from '../formats'
import { useSettings } from '../store'
import { studio, useStudio } from '../studio'
import { Segmented, Slider } from './controls'

/** Choosing the shape of videos, images and GIFs. Also in the Export menu, which is where people find it. */
export function FormatPicker() {
  return (
    <Segmented
      k="format"
      label="Format"
      hideLabel
      options={[
        { value: 'window', label: 'Window' },
        ...Object.entries(FORMATS).map(([value, f]) => ({ value: value as keyof typeof FORMATS, label: f.label })),
      ]}
    />
  )
}

/** Framing for the chosen format, above the artwork. */
export function FormatBar() {
  const s = useSettings()
  const format = formatOf(s)
  if (!format) return null
  return (
    <div className="formatbar" role="group" aria-label="Format">
      <FormatPicker />
      <span className="note" title={format.use}>
        {format.width * FORMAT_SCALE} × {format.height * FORMAT_SCALE}
      </span>
      <Slider k="shotZoom" label="Zoom" unit="×" hint="Only for this format. Scrolling over the artwork does the same." />
      <button type="button" className="chip" title="Center it, clear of the guides if they're on" onClick={studio.fitShot}>
        Fit
      </button>
      {s.format === 'story' && (
        <Segmented
          k="guide"
          label="Keep clear for"
          options={[
            { value: 'off', label: 'Off' },
            ...Object.entries(GUIDES).map(([value, g]) => ({ value: value as keyof typeof GUIDES, label: g.label })),
          ]}
        />
      )}
    </div>
  )
}

/** Dims what won't be in the picture, and marks where apps cover it. */
export function ShotOverlay() {
  const s = useSettings()
  const box = useStudio('shotBox')
  if (!box || !formatOf(s)) return null
  const guide = guideOf(s)
  const percent = (share: number) => `${share * 100}%`
  return (
    <div className="shot" style={box} aria-hidden="true">
      {guide && (
        <div
          className="guide"
          style={{
            top: percent(guide.top),
            right: percent(guide.right),
            bottom: percent(guide.bottom),
            left: percent(guide.left),
          }}
        />
      )}
    </div>
  )
}
