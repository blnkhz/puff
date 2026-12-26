import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import { copyLink, copyText, saveGif, saveHtml, savePng, saveText, saveVideo } from '../export'
import { useSetting } from '../store'
import { studio, useStudio } from '../studio'
import { Segmented, Toggle } from './controls'
import { useDismiss } from './useDismiss'

const EmbedDialog = lazy(() => import('./EmbedDialog'))
const TerminalDialog = lazy(() => import('./TerminalDialog'))

/** `clear` replaces the description while the background is switched off. */
const EXPORTS: { label: string; detail: string; clear?: string; run: () => unknown }[] = [
  { label: 'GIF', detail: 'Loops forever', clear: 'Loops forever, transparent', run: saveGif },
  { label: 'Animated HTML', detail: 'Real text, one file', clear: 'Real text, transparent', run: saveHtml },
  { label: 'Image', detail: 'PNG of this frame', clear: 'Transparent PNG of this frame', run: savePng },
  { label: 'Video', detail: 'MP4, one seamless loop', clear: 'MP4, always has a background', run: saveVideo },
  { label: 'Text file', detail: 'This frame as .txt', run: saveText },
]

export function Transport({ panelOpen, onTogglePanel }: { panelOpen: boolean; onTogglePanel: () => void }) {
  const playing = useStudio('playing')
  const exporting = useStudio('exporting')
  const cols = useStudio('cols')
  const rows = useStudio('rows')
  const loop = useSetting('loop')
  const background = useSetting('exportBackground')
  const [open, setOpen] = useState(false)
  const [dialog, setDialog] = useState<'embed' | 'terminal' | null>(null)
  const close = useCallback(() => setOpen(false), [])
  const menu = useDismiss(open, close)
  const scrub = useRef<HTMLInputElement>(null)

  // The playhead moves every frame, so it is written straight to the DOM.
  useEffect(() => {
    const id = requestAnimationFrame(function attach() {
      if (!studio.engine) return
      studio.engine.onPhase = (p) => {
        const el = scrub.current
        if (!el) return
        el.value = String(p)
        el.style.setProperty('--at', String(p))
      }
    })
    return () => {
      cancelAnimationFrame(id)
      if (studio.engine) studio.engine.onPhase = undefined
    }
  }, [])

  return (
    <div className="transport">
      {exporting ? (
        <>
          <span className="working" role="status">
            {exporting.label}
          </span>
          <progress value={exporting.progress} aria-label={exporting.label} />
          <button type="button" className="chip" onClick={studio.cancelExport}>
            Cancel
          </button>
        </>
      ) : (
        <>
          <button type="button" className="chip play" onClick={studio.togglePlaying}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <input
            ref={scrub}
            className="scrub"
            type="range"
            min={0}
            max={1}
            step={0.001}
            defaultValue={0}
            aria-label="Position in the loop"
            onChange={(e) => {
              studio.setPlaying(false)
              if (studio.engine) studio.engine.phase = e.target.valueAsNumber
            }}
          />
          <span className="readout">
            {loop} s, {cols} × {rows}
          </span>
          <button type="button" className="chip" onClick={() => void copyText()}>
            Copy text
          </button>
          <button type="button" className="chip" onClick={() => void copyLink()}>
            Copy link
          </button>
          <div className="menu" ref={menu}>
            <button
              type="button"
              className="chip solid"
              aria-expanded={open}
              aria-controls="export-menu"
              onClick={() => setOpen(!open)}
            >
              Export
            </button>
            {open && (
              <div id="export-menu">
                <div className="options">
                  <Toggle
                    k="exportBackground"
                    label="Background"
                    hint="Off leaves out the background and trims to the artwork, ready to place on a site"
                  />
                  <Segmented
                    k="gifScale"
                    label="GIF size"
                    options={[
                      { value: '1', label: '1×' },
                      { value: '2', label: '2×' },
                    ]}
                  />
                </div>
                <ul>
                  {EXPORTS.map((x) => (
                    <li key={x.label}>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false)
                          void x.run()
                        }}
                      >
                        {x.label}
                        <small>{(!background && x.clear) || x.detail}</small>
                      </button>
                    </li>
                  ))}
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false)
                        setDialog('embed')
                      }}
                    >
                      Live embed
                      <small>Runs on your site, reacts to visitors</small>
                    </button>
                  </li>
                  <li>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false)
                        setDialog('terminal')
                      }}
                    >
                      Terminal
                      <small>Shell script, Node or asciinema</small>
                    </button>
                  </li>
                </ul>
              </div>
            )}
          </div>
          <button type="button" className="chip" aria-pressed={!panelOpen} onClick={onTogglePanel}>
            {panelOpen ? 'Hide settings' : 'Show settings'}
          </button>
        </>
      )}
      <Suspense>
        {dialog === 'embed' && <EmbedDialog onClose={() => setDialog(null)} />}
        {dialog === 'terminal' && <TerminalDialog onClose={() => setDialog(null)} />}
      </Suspense>
    </div>
  )
}
