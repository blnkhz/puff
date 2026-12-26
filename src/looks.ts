import { DEFAULTS, type Settings } from './settings'

export const CHARSETS: { label: string; chars: string }[] = [
  { label: 'Classic', chars: ' .:-=+*#%@' },
  {
    label: 'Keyboard',
    chars: Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)).join(''),
  },
  { label: 'Blocks', chars: ' ░▒▓█' },
  { label: 'Quadrants', chars: ' ▘▝▖▗▀▄▌▐▚▞▛▜▙▟█' },
  {
    label: 'Stipple',
    chars: ' ' + Array.from({ length: 63 }, (_, i) => String.fromCharCode(0x2801 + i)).join(''),
  },
  { label: 'Dots', chars: ' ·•●' },
  { label: 'Binary', chars: ' 01' },
  { label: 'Strokes', chars: " '-_/\\|+X" },
  { label: 'Katakana', chars: ' ･ｰｸﾉｼﾝﾀﾗｳﾘﾃｦﾈﾎﾑｻ' },
]

const LOOK_KEYS = [
  'brightness', 'contrast', 'gamma', 'floor', 'levels', 'dither', 'depthFade', 'textureMix', 'invert',
  'charset', 'sortByInk', 'match', 'sharpness', 'steady', 'shimmer', 'outline', 'outlineThreshold',
  'edgeChars', 'backdrop', 'font', 'fontWeight', 'fontSize', 'letterSpacing', 'lineHeight',
  'ink', 'paper', 'colorMode', 'ink2', 'gradientAngle', 'saturation', 'shadowFade', 'trails', 'key', 'ambient', 'rim', 'gloss',
] as const satisfies (keyof Settings)[]

const base = Object.fromEntries(LOOK_KEYS.map((k) => [k, DEFAULTS[k]])) as Partial<Settings>
const charset = (label: string) => CHARSETS.find((c) => c.label === label)!.chars

/** Each look sets every styling option, so switching never leaves bits of the last one behind. */
export const LOOKS: { label: string; sample: string; settings: Partial<Settings> }[] = [
  { label: 'Bubblegum', sample: '*#@', settings: base },
  {
    label: 'Newsprint',
    sample: '%&?',
    settings: {
      ...base,
      ink: '#1b1a1f', paper: '#ecebe6', ink2: '#c8402f', invert: true, charset: charset('Keyboard'), fontSize: 9,
      fontWeight: 400, contrast: 1.5, brightness: 1.05, floor: 0.02, rim: 0, gloss: 0.2, font: 'IBM Plex Mono',
      outline: 'over', outlineThreshold: 0.7,
    },
  },
  {
    label: 'Blueprint',
    sample: '/-\\',
    settings: {
      ...base,
      ink: '#e8f1ff', paper: '#0f4c9c', ink2: '#ffd166', outline: 'only', outlineThreshold: 0.28, backdrop: '·', fontSize: 11,
    },
  },
  {
    label: 'Mosaic',
    sample: '▚▞▙',
    settings: {
      ...base,
      ink: '#ff5a36', paper: '#26110f', charset: charset('Quadrants'), colorMode: 'tone', ink2: '#8a1f3d',
      fontSize: 9, levels: 6, letterSpacing: 1.1, sharpness: 2.2,
    },
  },
  {
    label: 'Oil slick',
    sample: '0Q8',
    settings: {
      ...base,
      ink: '#f4f0ff', paper: '#17131f', colorMode: 'iridescent', charset: charset('Keyboard'), fontSize: 9,
      saturation: 1.25,
    },
  },
  {
    label: 'Full color',
    sample: '@%#',
    settings: {
      ...base,
      ink: '#fff3dc', paper: '#143a35', colorMode: 'source', charset: charset('Keyboard'), fontSize: 9,
      textureMix: 0.25, ambient: 0.25, saturation: 1.15,
    },
  },
  {
    label: 'Mint chip',
    sample: '⠿⠻⠷',
    settings: {
      ...base,
      ink: '#0b3d2e', paper: '#a9e5bb', ink2: '#1d5fa8', invert: true, charset: charset('Stipple'), fontSize: 11, dither: 0.8,
      contrast: 1.4, sharpness: 2.5, rim: 0, outline: 'off', font: 'System mono',
    },
  },
  {
    label: 'Ketchup',
    sample: '+X|',
    settings: {
      ...base,
      ink: '#ffe45c', paper: '#b3261e', ink2: '#ffb3d1', charset: charset('Strokes'), fontSize: 16, font: 'Space Mono',
      letterSpacing: 0.9, lineHeight: 0.8, contrast: 1.4,
    },
  },
]

/** The third is for gradients and shadows. */
export const PALETTES: [ink: string, paper: string, ink2: string][] = [
  ['#ffc2dd', '#2417b8', '#7d8bff'],
  ['#1b1a1f', '#ecebe6', '#c8402f'],
  ['#ffe45c', '#b3261e', '#ffb3d1'],
  ['#2b2bff', '#ffd1e3', '#d11f6f'],
  ['#c8ffd9', '#14442f', '#ffd45c'],
  ['#ffb46b', '#2a1230', '#e0559f'],
  ['#ffffff', '#000000', '#6f7dff'],
]
