import { repeatsOf, seconds } from '../formats'
import { getSettings } from '../store'
import { makeLink } from '../share'
import { studio, type Upload } from '../studio'
import { extend, toRows, toText } from './text'

export function save(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

const nameOf = (uploads: Upload[], id: string) => uploads.find((u) => u.id === id)?.name ?? id

/** What the piece is about: its words, or the name of its file. */
export function pieceName() {
  const s = getSettings()
  const from =
    s.source === 'text'
      ? s.text
      : s.source === 'doodle'
        ? 'doodle'
        : s.source === 'svg'
          ? nameOf(studio.state.svgs, s.svgSample)
          : nameOf(studio.state.models, s.modelSample)
  return from.replace(/\.[a-z0-9]+$/i, '').replace(/\s+/g, ' ').trim().slice(0, 40)
}

function baseName() {
  const slug = pieceName()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-|-$/g, '')
  return `${slug || 'ascii'}-ascii`
}

export const size = (bytes: number) =>
  bytes > 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1e3))} KB`

const currentText = () => studio.engine?.snapshot(() => toText(studio.engine!.read())) ?? ''

export async function copyText() {
  try {
    const text = currentText()
    if (!text) throw new Error('There is nothing on screen to copy')
    await navigator.clipboard.writeText(text)
    studio.notify('Copied as text')
  } catch (err) {
    studio.fail(err)
  }
}

/** Copies a link that opens this piece, and says so if part of it had to stay behind. */
export async function copyLink() {
  try {
    const { url, missing } = makeLink(getSettings(), studio.currentMarkup())
    // Handing over the promise keeps Safari's "only after a click" rule happy.
    const text = url.then((u) => new Blob([u], { type: 'text/plain' }))
    await navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })])
    const left = await missing
    const instead = left.some((x) => x.startsWith('doodle')) ? 'It opens an empty pad' : 'A built-in one is used'
    studio.notify(
      left.length
        ? `Link copied, but it can't carry your ${left.join(' or ')}. ${instead} instead.`
        : 'Link copied. It opens exactly this piece.',
    )
  } catch (err) {
    studio.fail(err)
  }
}

export function saveText() {
  const text = currentText()
  if (!text) return studio.fail('There is nothing on screen to save')
  save(new Blob([text], { type: 'text/plain' }), `${baseName()}.txt`)
}

/** Browsers put a gray box behind a see-through picture that's opened by itself, which looks like a mistake here. */
const SEE_THROUGH = "If you open it by itself, the browser puts a gray box behind it. On a page it's see-through."

export function savePng() {
  const engine = studio.engine
  if (!engine) return
  const { exportBackground } = getSettings()
  const done = (blob: Blob | null) => {
    if (!blob) return studio.fail("Couldn't make the PNG")
    save(blob, `${baseName()}.png`)
    if (!exportBackground) studio.notify(`Saved transparent PNG. ${SEE_THROUGH}`)
  }
  engine.snapshot((canvas) => {
    // Without a background or a format there is no frame to respect, so trim to the artwork.
    const trim = !exportBackground && !engine.shot
    const crop = trim ? extend(null, toRows(engine.read())) : null
    if (trim && !crop) return studio.fail('There is nothing on screen to save')
    const { x, y, width, height } = crop ? engine.rectOf(crop) : engine.picture
    const out = document.createElement('canvas')
    out.width = width
    out.height = height
    out.getContext('2d')!.drawImage(canvas, -x, -(canvas.height - y - height))
    out.toBlob(done, 'image/png')
  }, exportBackground ? 'screen' : 'clear')
}

export const saveGif = () =>
  studio.export('Making GIF', async (engine, control) => {
    const { makeGif } = await import('./gif')
    const s = getSettings()
    const { blob, width, height } = await makeGif(engine, s, control)
    save(blob, `${baseName()}.gif`)
    const crisper = s.exportBackground && s.gifEdges === 'smooth' ? 'set GIF edges to Crisp, ' : ''
    const tip = blob.size > 8e6 ? ` For a smaller file, ${crisper}lower the frame rate or shorten the loop.` : ''
    const kind = s.exportBackground ? 'GIF' : 'transparent GIF'
    return `Saved ${kind}, ${width} × ${height}, ${size(blob.size)}.${s.exportBackground ? '' : ` ${SEE_THROUGH}`}${tip}`
  })

export const saveHtml = () =>
  studio.export('Making HTML', async (engine, control) => {
    const { makeHtml } = await import('./html')
    const html = await makeHtml(engine, getSettings(), baseName(), control)
    const blob = new Blob([html], { type: 'text/html' })
    save(blob, `${baseName()}.html`)
    return `Saved animated HTML, ${size(blob.size)}`
  })

export const saveVideo = () =>
  studio.export('Making video', async (engine, control) => {
    const { makeVideo } = await import('./video')
    const s = getSettings()
    const repeats = repeatsOf(s)
    const { blob, width, height } = await makeVideo(engine, s.fps, repeats, control)
    save(blob, `${baseName()}.mp4`)
    return `Saved video, ${width} × ${height}, ${seconds(s.loop * repeats)}, ${size(blob.size)}`
  })
