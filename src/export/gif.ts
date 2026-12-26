import type { Rgb } from 'gifenc'
import type { AsciiEngine } from '../engine/AsciiEngine'
import type { Settings } from '../settings'
import type { ExportControl } from '../studio'
import type { GifReply, GifRequest } from './gif.worker'

/** GIF timing comes in hundredths of a second. 4 is 25 frames a second. */
const SHORTEST_DELAY = 4
/** How much of the wait is running the animation; the rest is writing the file */
const RUNNING = 0.7

/**
 * Runs the loop once and hands over the characters of each frame. The worker prints them
 * itself, so it knows exactly what changed, which is most of what keeps the file small.
 */
export async function makeGif(
  engine: AsciiEngine,
  s: Settings,
  { signal, progress }: ExportControl,
): Promise<{ blob: Blob; width: number; height: number }> {
  const delay = Math.max(SHORTEST_DELAY, Math.round(100 / s.fps))
  const paper = [1, 3, 5].map((i) => parseInt(s.paper.slice(i, i + 2), 16)) as Rgb
  const worker = new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' })
  const send = (message: GifRequest, transfer: Transferable[] = []) => worker.postMessage(message, transfer)

  try {
    const done = new Promise<GifReply & { type: 'done' }>((resolve, reject) => {
      worker.onmessage = ({ data }: MessageEvent<GifReply>) => {
        if (data.type === 'progress') progress(RUNNING + data.done * (1 - RUNNING))
        else if (data.type === 'done') resolve(data)
        else reject(new Error('There is nothing on screen to export'))
      }
      worker.onerror = (e) => reject(new Error(e.message || 'The GIF encoder failed'))
      signal?.addEventListener('abort', () => reject(signal.reason), { once: true })
    })
    // Stopping early is dealt with below as well, so this alone shouldn't count as unhandled.
    done.catch(() => {})

    engine.exportRatio = Number(s.gifScale)
    let size = 0
    await engine.exportLoop(
      100 / delay,
      (i, count) => {
        const { cols, rows, cells, colors } = engine.read(true)
        if (i === 0) {
          size = cols * rows
          const { picture } = engine
          const grid = engine.rectOf({ x0: 0, x1: cols - 1, y0: 0, y1: rows - 1 })
          send({
            type: 'start',
            width: picture.width,
            height: picture.height,
            left: grid.x - picture.x,
            top: picture.y + picture.height - (grid.y + grid.height),
            // A format has a fixed size. Otherwise trim to the artwork.
            trim: !s.exportBackground && !engine.shot,
            cols,
            rows,
            sheet: engine.sheet,
            delay,
            paper,
            background: s.exportBackground,
            crisp: s.gifEdges === 'crisp',
          })
        } else if (cols * rows !== size) {
          throw new Error('The window changed size while the GIF was being made. Try again.')
        }
        const packed = new Uint32Array(size)
        for (let c = 0; c < size; c++) {
          const o = c * 4
          if (!cells[o]) continue
          // Faint characters are stored as they look on the paper.
          const a = colors![o + 3] / 255
          const [r, g, b] = paper.map((p, k) => Math.round(colors![o + k] * a + p * (1 - a)))
          packed[c] = (cells[o] << 24) | (r << 16) | (g << 8) | b
        }
        send({ type: 'frame', cells: packed }, [packed.buffer])
        progress(((i + 1) / count) * RUNNING)
      },
      { signal, backing: s.exportBackground ? 'screen' : 'cutout' },
    )
    send({ type: 'finish' })
    const { bytes, width, height } = await done
    return { blob: new Blob([bytes], { type: 'image/gif' }), width, height }
  } finally {
    worker.terminate()
    engine.exportRatio = null
  }
}
