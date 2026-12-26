import { quantize, type Rgb } from 'gifenc'
import type { AsciiEngine, Backing } from '../engine/AsciiEngine'
import type { Settings } from '../settings'
import type { ExportControl } from '../studio'
import type { GifReply, GifRequest } from './gif.worker'
import { extend, toRows, type Crop } from './text'

/** GIF timing comes in hundredths of a second. 4 is 25 frames a second. */
const SHORTEST_DELAY = 4

export async function makeGif(
  engine: AsciiEngine,
  s: Settings,
  { signal, progress }: ExportControl,
): Promise<{ blob: Blob; width: number; height: number }> {
  const backing: Backing = s.exportBackground ? 'screen' : 'cutout'
  const delay = Math.max(SHORTEST_DELAY, Math.round(100 / s.fps))
  const fps = 100 / delay

  const encoder = new Encoder()
  try {
    engine.exportRatio = Number(s.gifScale)

    // First time round: find the space the artwork needs and the colours it uses.
    const paper = [1, 3, 5].map((i) => parseInt(s.paper.slice(i, i + 2), 16)) as Rgb
    const colors = new Map<number, number>()
    let crop: Crop | null = null
    await engine.exportLoop(
      fps,
      (i, count) => {
        const frame = engine.read(true)
        // A format has a fixed size. Otherwise trim to the artwork.
        if (!s.exportBackground && !engine.shot) crop = extend(crop, toRows(frame))
        const { cells, colors: rgba } = frame
        for (let o = 0; o < cells.length; o += 4) {
          if (cells[o] === 0) continue
          const a = rgba![o + 3] / 255
          const [r, g, b] = paper.map((p, c) => Math.round(rgba![o + c] * a + p * (1 - a)))
          const key = (r << 16) | (g << 8) | b
          colors.set(key, (colors.get(key) ?? 0) + 1)
        }
        progress(((i + 1) / count) * 0.2)
      },
      { signal, backing },
    )
    if (!colors.size) throw new Error('There is nothing on screen to export')

    const { width: canvasWidth, height: canvasHeight } = engine.canvas
    const rect = crop ? engine.rectOf(crop) : engine.picture
    const { width, height } = rect
    await encoder.send({
      type: 'start',
      width,
      height,
      delay: delay * 10,
      palette: makePalette(colors, paper, s.exportBackground),
      transparent: !s.exportBackground,
    })

    // Second time round: hand over the pixels, letting the encoder run one frame behind.
    let encoding: Promise<unknown> = Promise.resolve()
    await engine.exportLoop(
      fps,
      async (i, count) => {
        if (engine.canvas.width !== canvasWidth || engine.canvas.height !== canvasHeight) {
          throw new Error('The window changed size while the GIF was being made. Try again.')
        }
        const pixels = engine.readPixels(rect).buffer
        await encoding
        encoding = encoder.send({ type: 'frame', pixels }, [pixels])
        progress(0.2 + ((i + 1) / count) * 0.8)
      },
      { signal, backing },
    )
    await encoding
    const reply = await encoder.send({ type: 'finish' })
    if (reply.type !== 'done') throw new Error("Couldn't finish the GIF")
    return { blob: new Blob([reply.bytes], { type: 'image/gif' }), width, height }
  } finally {
    encoder.stop()
    engine.exportRatio = null
  }
}

/** More inks than this looks no better on something as small as a character. */
const MAX_INKS = 64

/**
 * One palette for the whole file: a slot for "nothing", the paper, then each ink. Keeping
 * the inks few makes neighbouring characters identical, which is what GIF compresses well.
 */
function makePalette(colors: Map<number, number>, paper: Rgb, background: boolean): Rgb[] {
  const room = 254
  // On a background, smooth edges need the shades between paper and ink as well.
  const fewest = background ? 5 : 1
  const limit = Math.min(MAX_INKS, Math.floor(room / fewest))

  let inks = [...colors.keys()].map(unpack)
  if (inks.length > limit) {
    const samples: number[] = []
    for (const [key, count] of colors) {
      // Common colours count for more, without drowning out the rare ones.
      for (let n = Math.ceil(Math.log2(count + 1)); n > 0; n--) samples.push(...unpack(key), 255)
    }
    inks = quantize(Uint8Array.from(samples), limit)
  }
  const steps = background ? Math.min(16, Math.floor(room / inks.length)) : 1
  const ramps = inks.flatMap((ink) =>
    Array.from({ length: steps }, (_, i) =>
      ink.map((v, c) => Math.round(paper[c] + ((v - paper[c]) * (i + 1)) / steps)) as Rgb,
    ),
  )
  return [[0, 0, 0], paper, ...ramps]
}

const unpack = (key: number): Rgb => [key >> 16, (key >> 8) & 255, key & 255]

class Encoder {
  private worker = new Worker(new URL('./gif.worker.ts', import.meta.url), { type: 'module' })

  /** One message at a time, each answered once. */
  send(message: GifRequest, transfer: Transferable[] = []) {
    return new Promise<GifReply>((resolve, reject) => {
      this.worker.onmessage = (e: MessageEvent<GifReply>) => resolve(e.data)
      this.worker.onerror = (e) => reject(new Error(e.message || 'The GIF encoder failed'))
      this.worker.postMessage(message, transfer)
    })
  }

  stop() {
    this.worker.terminate()
  }
}
