import { GIFEncoder, type Rgb } from 'gifenc'

export interface GifSetup {
  type: 'start'
  width: number
  height: number
  /** Milliseconds per frame */
  delay: number
  /** Entry 0 stands for "nothing here" and is never matched to a colour. */
  palette: Rgb[]
  transparent: boolean
}
export type GifRequest = GifSetup | { type: 'frame'; pixels: ArrayBuffer } | { type: 'finish' }
export type GifReply = { type: 'ready' } | { type: 'done'; bytes: Uint8Array<ArrayBuffer> }

const post = self.postMessage.bind(self) as (m: GifReply, transfer?: Transferable[]) => void
const encoder = GIFEncoder()
const exact = new Map<number, number>()
const nearby = new Int16Array(1 << 18).fill(-1)
let setup: GifSetup
/** What is on show after the last frame, as palette entries */
let shown: Uint8Array | null = null

/** Palette entry for a colour. Exact matches stay exact, so the paper never shifts shade. */
function match(r: number, g: number, b: number) {
  const hit = exact.get((r << 16) | (g << 8) | b)
  if (hit !== undefined) return hit
  const bucket = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2)
  if (nearby[bucket] >= 0) return nearby[bucket]
  let best = 1
  let least = Infinity
  for (let i = 1; i < setup.palette.length; i++) {
    const [pr, pg, pb] = setup.palette[i]
    const d = (pr - r) ** 2 * 2 + (pg - g) ** 2 * 4 + (pb - b) ** 2 * 3
    if (d < least) {
      least = d
      best = i
    }
  }
  return (nearby[bucket] = best)
}

function addFrame(buffer: ArrayBuffer) {
  const { width, height, transparent, delay, palette } = setup
  const bytes = new Uint8Array(buffer)
  const words = new Uint32Array(buffer)
  const index = new Uint8Array(width * height)
  const first = !shown
  shown ??= new Uint8Array(width * height)
  let lastWord = -1
  let lastIndex = 0
  for (let y = 0; y < height; y++) {
    // WebGL hands over the bottom row first.
    let from = (height - 1 - y) * width
    let to = y * width
    for (let x = 0; x < width; x++, from++, to++) {
      const word = words[from]
      if (word !== lastWord) {
        const o = from * 4
        lastWord = word
        lastIndex = bytes[o + 3] < 128 ? 0 : match(bytes[o], bytes[o + 1], bytes[o + 2])
      }
      // With a solid background only changes are stored; the rest shows through from before.
      if (transparent || shown[to] !== lastIndex) index[to] = lastIndex
      shown[to] = lastIndex
    }
  }
  encoder.writeFrame(index, width, height, {
    palette: first ? palette : undefined,
    delay,
    repeat: 0,
    // Fewer bits when there are few colours, which compresses better.
    colorDepth: Math.max(2, Math.ceil(Math.log2(palette.length))),
    transparent: transparent || !first,
    transparentIndex: 0,
    dispose: transparent ? 2 : 1,
  })
}

self.onmessage = ({ data }: MessageEvent<GifRequest>) => {
  if (data.type === 'start') {
    setup = data
    data.palette.forEach(([r, g, b], i) => i && exact.set((r << 16) | (g << 8) | b, i))
    post({ type: 'ready' })
  } else if (data.type === 'frame') {
    addFrame(data.pixels)
    post({ type: 'ready' })
  } else {
    encoder.finish()
    const bytes = encoder.bytes()
    post({ type: 'done', bytes }, [bytes.buffer])
  }
}
