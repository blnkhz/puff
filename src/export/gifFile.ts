import type { Rgb } from 'gifenc'

/** A palette entry of 0 means "nothing here", so whatever was there before shows through. */
export const NOTHING = 0

export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Writes an endlessly looping GIF, one frame at a time. */
export class GifFile {
  private bytes = new Uint8Array(1 << 18)
  private length = 0
  private delayAt = 0
  private delay = 0
  private readonly bits: number

  constructor(width: number, height: number, palette: Rgb[]) {
    this.bits = Math.max(2, Math.ceil(Math.log2(palette.length)))
    this.text('GIF89a')
    this.short(width)
    this.short(height)
    this.add([0xf0 | (this.bits - 1), 0, 0])
    for (let i = 0; i < 1 << this.bits; i++) this.add(palette[i] ?? [0, 0, 0])
    this.add([0x21, 0xff, 11])
    this.text('NETSCAPE2.0')
    this.add([3, 1, 0, 0, 0])
  }

  /** `clear` wipes the frame's box before the next one, which is the only way a GIF can remove a pixel. */
  frame({ x, y, width, height }: Box, pixels: Uint8Array, delay: number, clear: boolean) {
    this.add([0x21, 0xf9, 4, ((clear ? 2 : 1) << 2) | 1])
    this.delayAt = this.length
    this.delay = delay
    this.short(delay)
    this.add([NOTHING, 0, 0x2c])
    for (const v of [x, y, width, height]) this.short(v)
    this.add([0, this.bits])

    // Which of the two comes out smaller depends on how much the frame repeats itself.
    const keeping = compress(pixels, this.bits, false)
    const restarting = compress(pixels, this.bits, true)
    const data = restarting.length < keeping.length ? restarting : keeping
    for (let i = 0; i < data.length; i += 255) {
      const block = data.subarray(i, i + 255)
      this.add([block.length])
      this.add(block)
    }
    this.add([0])
  }

  /** Leaves the last frame up for longer. */
  hold(delay: number) {
    this.delay = Math.min(65535, this.delay + delay)
    this.bytes[this.delayAt] = this.delay & 255
    this.bytes[this.delayAt + 1] = this.delay >> 8
  }

  finish() {
    this.add([0x3b])
    return this.bytes.slice(0, this.length)
  }

  private add(data: ArrayLike<number>) {
    if (this.length + data.length > this.bytes.length) {
      const bigger = new Uint8Array((this.length + data.length) * 2)
      bigger.set(this.bytes)
      this.bytes = bigger
    }
    this.bytes.set(data, this.length)
    this.length += data.length
  }

  private short(v: number) {
    this.add([v & 255, v >> 8])
  }

  private text(s: string) {
    this.add([...s].map((c) => c.charCodeAt(0)))
  }
}

const MOST = 4096
/** For each known string and each color that could follow it, the string that makes, or 0. */
const longer = new Uint16Array(MOST * 256)
const used = new Int32Array(MOST)
let usedCount = 0

/**
 * GIF's own compression, LZW. It learns up to 4096 strings of pixels as it goes. `restart`
 * forgets them all when it's full. Keeping them is usually better here, since the same
 * characters come up all over the frame.
 */
function compress(pixels: Uint8Array, bits: number, restart: boolean): Uint8Array {
  const colors = 1 << bits
  const out = new Uint8Array(pixels.length * 2 + 64)
  let length = 0
  let pending = 0
  let pendingBits = 0
  let size = 0
  let next = 0

  const put = (code: number) => {
    pending |= code << pendingBits
    pendingBits += size
    while (pendingBits >= 8) {
      out[length++] = pending & 255
      pending >>>= 8
      pendingBits -= 8
    }
  }
  const reset = () => {
    for (let i = 0; i < usedCount; i++) longer[used[i]] = 0
    usedCount = 0
    size = bits + 1
    next = colors + 2
  }

  reset()
  put(colors)
  let string = pixels[0]
  for (let i = 1; i < pixels.length; i++) {
    const at = string * colors + pixels[i]
    if (longer[at]) {
      string = longer[at]
      continue
    }
    put(string)
    string = pixels[i]
    if (next < MOST) {
      longer[at] = next
      used[usedCount++] = at
      // Codes get a bit wider as soon as the newest one needs it.
      if (next++ === 1 << size) size++
    } else if (restart) {
      put(colors)
      reset()
    }
  }
  put(string)
  // Reading that last code can add a string too, which may widen the end marker.
  if (next === 1 << size && size < 12) size++
  put(colors + 1)
  if (pendingBits) out[length++] = pending & 255
  return out.subarray(0, length)
}
