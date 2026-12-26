import { useEffect, useRef, useState } from 'react'
import { slugOf } from '../embed/bake'
import { pieceName, save, size } from '../export'
import { from256, hasWide, makeTerminalFile, record, to256, type Take, type TerminalFile } from '../export/terminal'
import { getSettings, useSetting } from '../store'
import { studio } from '../studio'
import { Segmented, Slider, Toggle } from './controls'
import { Code, Dialog, NameField } from './Dialog'

const ABOUT = {
  shell: 'A script for macOS and Linux. Nothing to install.',
  node: 'Run it, or import play() into your own command-line tool. Picks colours the terminal can show.',
  cast: 'An asciinema recording, for its web player or for turning into a GIF.',
  frame: 'One picture with colours, for a login message or the top of a script.',
}

/** Recordings share the one engine, so each waits for the last to let go of it. */
let queue: Promise<unknown> = Promise.resolve()

export default function TerminalDialog({ onClose }: { onClose: () => void }) {
  const cols = useSetting('terminalCols')
  const colors = useSetting('terminalColors')
  const format = useSetting('terminalFormat')
  const background = useSetting('exportBackground')
  const [name, setName] = useState(pieceName)
  const [take, setTake] = useState<Take | null>(null)
  const [file, setFile] = useState<TerminalFile | null>(null)
  const [error, setError] = useState('')
  const slug = slugOf(name)

  useEffect(() => {
    const abort = new AbortController()
    const timer = setTimeout(() => {
      queue = queue.then(async () => {
        if (abort.signal.aborted || !studio.engine) return
        try {
          const next = await record(studio.engine, getSettings(), cols, { signal: abort.signal })
          setTake(next)
          setError('')
        } catch (err) {
          if (!abort.signal.aborted) setError(err instanceof Error ? err.message : String(err))
        }
      })
    }, 150)
    return () => {
      clearTimeout(timer)
      abort.abort()
    }
  }, [cols, background])

  useEffect(() => {
    if (!take) return
    let current = true
    makeTerminalFile(take, slug, format, colors).then(
      (f) => current && setFile(f),
      (err: unknown) => current && setError(String(err)),
    )
    return () => void (current = false)
  }, [take, slug, format, colors])

  return (
    <Dialog title="Play in a terminal" onClose={onClose}>
      <div className="preview terminal">{take && <Screen take={take} colors={colors} still={format === 'frame'} />}</div>
      <p className="note" role="status">
        {error || (take && file ? `${take.cols} × ${take.rows} characters, ${size(file.blob.size)}` : 'Recording')}
      </p>
      <div className="rows">
        <Segmented
          k="terminalFormat"
          label="Format"
          hideLabel
          options={[
            { value: 'shell', label: 'Shell' },
            { value: 'node', label: 'Node' },
            { value: 'cast', label: 'asciinema' },
            { value: 'frame', label: 'One frame' },
          ]}
        />
        <Slider k="terminalCols" label="Width" hint="In characters. Most windows start at 80." />
        <Segmented
          k="terminalColors"
          label="Colours"
          options={[
            { value: 'full', label: 'All' },
            { value: '256', label: '256' },
            { value: 'none', label: 'None' },
          ]}
        />
        <Toggle k="exportBackground" label="Background" hint="Off keeps the terminal's own" />
        <NameField value={name} onChange={setName} />
      </div>
      <div className="rows steps">
        <p>
          {ABOUT[format]}
          {hasWide(getSettings()) && ' Emoji and other double-width characters are left out, as they would break the rows.'}
        </p>
        <div className="chips">
          <button type="button" className="chip solid" disabled={!file} onClick={() => file && save(file.blob, file.name)}>
            Download {file?.name}
          </button>
        </div>
        {file && <Code>{file.command}</Code>}
      </div>
    </Dialog>
  )
}

/** Plays a recording the way a terminal would show it. */
function Screen({ take, colors, still }: { take: Take; colors: 'full' | '256' | 'none'; still: boolean }) {
  const ref = useRef<HTMLPreElement>(null)
  useEffect(() => {
    const pre = ref.current!
    const css = (c: number) => {
      const shown = colors === '256' ? from256(to256((c >> 16) & 255, (c >> 8) & 255, c & 255)) : c
      return `#${shown.toString(16).padStart(6, '0')}`
    }
    pre.style.background = colors === 'none' || take.paper === null ? '' : css(take.paper)
    const show = (n: number) => {
      const { chars, colors: inks } = take.frames[n]
      const out = document.createDocumentFragment()
      let run = ''
      let ink = -1
      const flush = () => {
        if (!run) return
        const span = document.createElement('span')
        if (colors !== 'none' && ink >= 0) span.style.color = css(ink)
        span.textContent = run
        out.append(span)
        run = ''
      }
      chars.forEach((c, i) => {
        const next = c === ' ' ? ink : (inks?.[i] ?? take.ink)
        if (next !== ink) flush()
        ink = next
        run += (i && i % take.cols === 0 ? '\n' : '') + c
      })
      flush()
      pre.replaceChildren(out)
    }
    if (still || matchMedia('(prefers-reduced-motion: reduce)').matches) return show(take.still)
    let shown = -1
    let raf = requestAnimationFrame(function tick(now) {
      const n = Math.floor((now / 1000) * take.fps) % take.frames.length
      if (n !== shown) show((shown = n))
      raf = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(raf)
  }, [take, colors, still])
  // Sized so the full width always fits: a character is 0.6 em wide.
  const fit = `min(${(100 / (take.cols * 0.6)).toFixed(4)}cqw, ${(230 / (take.rows * 1.2)).toFixed(3)}px)`
  return <pre ref={ref} className="mono" aria-hidden="true" style={{ fontSize: fit }} />
}
