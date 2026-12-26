import { useEffect, useState } from 'react'
import { redo, undo, useSetting } from './store'
import { studio, useStudio } from './studio'
import { DoodlePad } from './ui/DoodlePad'
import { FormatBar, ShotOverlay } from './ui/FormatBar'
import { Panel } from './ui/Panel'
import { Stage } from './ui/Stage'
import { Transport } from './ui/Transport'
import { themeVars } from './ui/theme'

const typing = (t: EventTarget | null) =>
  t instanceof HTMLElement && !!t.closest('input:not([type=range]), textarea, select, button, summary')

export default function App() {
  const ink = useSetting('ink')
  const paper = useSetting('paper')
  const background = useSetting('exportBackground')
  const error = useStudio('error')
  const busy = useStudio('busy')
  const notice = useStudio('notice')
  const drawing = useStudio('drawing')
  const source = useSetting('source')
  const doodle = useSetting('doodle')
  /** With nothing drawn yet there's nothing else to show. */
  const padOpen = source === 'doodle' && (drawing || !doodle)
  const [panelOpen, setPanelOpen] = useState(true)
  const [dropping, setDropping] = useState(false)

  useEffect(() => {
    for (const [k, v] of Object.entries(themeVars(ink, paper))) {
      document.documentElement.style.setProperty(k, v)
    }
  }, [ink, paper])

  useEffect(() => {
    let depth = 0
    const hasFiles = (e: DragEvent) => !!e.dataTransfer?.types.includes('Files')
    const enter = (e: DragEvent) => {
      if (hasFiles(e) && ++depth === 1) setDropping(true)
    }
    const leave = (e: DragEvent) => {
      if (hasFiles(e) && --depth <= 0) {
        depth = 0
        setDropping(false)
      }
    }
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault()
    }
    const drop = (e: DragEvent) => {
      if (!hasFiles(e)) return
      e.preventDefault()
      depth = 0
      setDropping(false)
      void studio.addFiles([...e.dataTransfer!.files])
    }
    const paste = (e: ClipboardEvent) => {
      if (typing(e.target)) return
      const files = [...(e.clipboardData?.files ?? [])]
      const text = e.clipboardData?.getData('text/plain').trim() ?? ''
      if (/<svg[\s>]/i.test(text)) studio.setSvg(text.slice(text.search(/<svg[\s>]/i)))
      else if (files.length) void studio.addFiles(files)
    }
    const key = (e: KeyboardEvent) => {
      const letter = e.key.toLowerCase()
      if ((e.metaKey || e.ctrlKey) && !e.altKey && (letter === 'z' || letter === 'y')) {
        // While typing, the browser's own undo is what people expect.
        if (e.target instanceof HTMLElement && e.target.closest('textarea, input:not([type=range], [type=checkbox], [type=radio], [type=color])')) return
        e.preventDefault()
        if (letter === 'y' || e.shiftKey) redo()
        else undo()
        return
      }
      if (e.code !== 'Space' || e.metaKey || e.ctrlKey || typing(e.target)) return
      e.preventDefault()
      studio.togglePlaying()
    }
    window.addEventListener('dragenter', enter)
    window.addEventListener('dragleave', leave)
    window.addEventListener('dragover', over)
    window.addEventListener('drop', drop)
    window.addEventListener('paste', paste)
    window.addEventListener('keydown', key)
    return () => {
      window.removeEventListener('dragenter', enter)
      window.removeEventListener('dragleave', leave)
      window.removeEventListener('dragover', over)
      window.removeEventListener('drop', drop)
      window.removeEventListener('paste', paste)
      window.removeEventListener('keydown', key)
    }
  }, [])

  return (
    <div className={panelOpen ? 'app' : 'app bare'}>
      <main>
        {!padOpen && <FormatBar />}
        <div className={background ? 'view' : 'view clear'}>
          <Stage />
          <ShotOverlay />
          {padOpen && <DoodlePad />}
          <div className="messages" aria-live="polite">
            {busy && <p className="message">{busy}</p>}
            {notice && <p className="message">{notice}</p>}
            {error && (
              <p className="message error" role="alert">
                {error}
                <button type="button" className="chip" onClick={studio.dismissError}>
                  Dismiss
                </button>
              </p>
            )}
          </div>
        </div>
        {dropping && <div className="dropzone">Drop a model, SVG, image or font</div>}
        <Transport panelOpen={panelOpen} onTogglePanel={() => setPanelOpen(!panelOpen)} />
      </main>
      {panelOpen && <Panel />}
    </div>
  )
}
