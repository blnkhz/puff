declare module 'gifenc' {
  export type Rgb = [number, number, number]

  export interface FrameOptions {
    /** Needed on the first frame, where it becomes the palette for the whole file */
    palette?: Rgb[]
    /** Bits per pixel for compression, at least 2 and enough for every palette entry */
    colorDepth?: number
    transparent?: boolean
    transparentIndex?: number
    /** Milliseconds, stored in steps of 10 */
    delay?: number
    /** 0 repeats forever */
    repeat?: number
    /** 1 keeps the frame underneath the next one, 2 clears it first */
    dispose?: number
  }

  export function GIFEncoder(): {
    writeFrame(index: Uint8Array, width: number, height: number, options?: FrameOptions): void
    finish(): void
    bytes(): Uint8Array<ArrayBuffer>
  }

  export function quantize(rgba: Uint8Array, maxColors: number): Rgb[]
}
