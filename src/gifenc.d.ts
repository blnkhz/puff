declare module 'gifenc' {
  export type Rgb = [number, number, number]
  /** Picks the colors that represent a list of pixels best. */
  export function quantize(rgba: Uint8Array, maxColors: number): Rgb[]
}
