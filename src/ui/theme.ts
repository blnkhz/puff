type RGB = [number, number, number]

const parse = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
const css = (c: RGB) => `rgb(${c.map(Math.round).join(' ')})`
const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((i) => a[i] + (b[i] - a[i]) * t) as RGB
const luminance = (c: RGB) => {
  const [r, g, b] = c.map((v) => {
    const s = v / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: RGB, b: RGB) => {
  const [x, y] = [luminance(a), luminance(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

/** Pushes a colour towards black or white until it can be read on the paper. */
function readable(c: RGB, paper: RGB, target: number): RGB {
  const black: RGB = [0, 0, 0]
  const white: RGB = [255, 255, 255]
  const goal = contrast(white, paper) > contrast(black, paper) ? white : black
  for (let t = 0; t < 1; t += 0.05) {
    const m = mix(c, goal, t)
    if (contrast(m, paper) >= target) return m
  }
  return goal
}

/**
 * The controls are printed in the same ink and paper as the artwork. Any pair can be
 * picked, so the interface version of the ink is adjusted to stay legible.
 */
export function themeVars(inkHex: string, paperHex: string): Record<string, string> {
  const paper = parse(paperHex)
  const ink = readable(parse(inkHex), paper, 6)
  return {
    '--paper': css(paper),
    '--ink': css(ink),
    '--muted': css(readable(mix(ink, paper, 0.3), paper, 4.6)),
    '--line': css(mix(paper, ink, 0.24)),
    '--track': css(mix(paper, ink, 0.34)),
    '--wash': css(mix(paper, ink, 0.09)),
    'color-scheme': luminance(paper) < 0.18 ? 'dark' : 'light',
  }
}
