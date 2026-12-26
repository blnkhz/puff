import { BRUSH, MAX_BRUSH, MAX_COPIES, MAX_DOODLE } from './doodle'
import { PAINT_SETS, readPaints } from './paints'

export interface Settings {
  source: 'text' | 'doodle' | 'svg' | 'model'

  // Text
  text: string
  textFont: string
  textSpacing: number
  textLeading: number
  textAlign: 'left' | 'center' | 'right'

  // Doodle, see doodle.ts
  /** The strokes as drawn, before any of the changes below */
  doodle: string
  doodleFill: boolean
  doodleOutline: boolean
  /** Makes every line wider or thinner than its brush was */
  doodleScale: number
  /** How far lines stand out from filled shapes */
  doodleRaise: number
  doodleSmooth: number
  doodleNoise: number
  doodleNoiseSize: number
  doodleCorners: boolean
  /** Ends this close join up, where the short side of the pad is 1000 */
  doodleJoin: number
  doodleHoles: boolean
  doodleEven: boolean
  // For the next stroke. Each one remembers its own.
  /** Width of the brush, where the short side of the pad is 1000 */
  doodleBrush: number
  doodleMirror: boolean
  doodleCopies: number
  doodleAngle: number

  // SVG
  svgSample: string
  svgMask: 'alpha' | 'dark' | 'light'

  // Inflating (everything but models)
  inflate: number
  depth: number
  spread: number
  profile: number
  grow: number
  soften: number
  seams: number
  noise: number
  noiseSize: number
  quality: 'draft' | 'normal' | 'fine'

  // Model
  modelSample: string
  clip: number
  clipSpeed: number
  rotX: number
  rotY: number
  rotZ: number
  faceted: boolean

  // Motion
  motion: 'spin' | 'swing' | 'tumble' | 'still'
  loop: number
  turns: number
  reverse: boolean
  swingAngle: number
  bob: number
  breathe: number
  twist: number
  wave: number
  waveCount: number
  lightOrbit: boolean
  fps: number
  /** Inflating as part of the loop: down again at the end, or a bang */
  puff: 'off' | 'deflate' | 'pop'
  puffTime: number
  puffBounce: number
  puffBreaths: number
  puffCrinkle: number
  /** Text only: every letter is a balloon of its own */
  letterwise: boolean
  /** How far apart the first and last letter puff up, 1 being half the loop */
  stagger: number
  letterBob: number
  /** Whether it dents and jiggles when pressed */
  poke: boolean
  /** How far it dents */
  squish: number

  // Camera
  camAz: number
  camEl: number
  camRoll: number
  zoom: number
  panX: number
  panY: number
  fov: number

  // Light
  lightAz: number
  lightEl: number
  key: number
  ambient: number
  rim: number
  gloss: number
  lightLocked: boolean

  // Tone
  brightness: number
  contrast: number
  gamma: number
  floor: number
  levels: number
  dither: number
  depthFade: number
  textureMix: number
  invert: boolean

  // Characters
  charset: string
  sortByInk: boolean
  match: 'shape' | 'tone'
  sharpness: number
  steady: number
  shimmer: number
  outline: 'off' | 'over' | 'only'
  outlineThreshold: number
  edgeChars: string
  backdrop: string

  // Type
  font: string
  fontWeight: number
  fontSize: number
  letterSpacing: number
  lineHeight: number

  // Color
  ink: string
  paper: string
  /** Off leaves the paper out, on the stage and in everything but videos */
  exportBackground: boolean
  /** `vertical` is the gradient. It could only run downwards once, and links still use the name. */
  colorMode: 'solid' | 'tone' | 'vertical' | 'source' | 'iridescent'
  ink2: string
  /** Which way the gradient runs, from ink to ink2, as in CSS: 0 is up, 90 is to the right */
  gradientAngle: number
  /** Hex codes with dots between them. Colors for artwork that has none, see paints.ts. */
  paints: string
  saturation: number
  shadowFade: number
  trails: number

  // Export
  /** Shape of videos, images and GIFs, see formats.ts */
  format: 'window' | 'story' | 'portrait' | 'square' | 'wide'
  /** Zoom and position inside that shape, apart from the camera's own */
  shotZoom: number
  shotX: number
  shotY: number
  guide: 'off' | 'tiktok' | 'reels' | 'stories'
  /** Loops in one video */
  repeats: number
  gifScale: '1' | '2'
  /** Crisp uses only the colors that were picked, with no shades in between */
  gifEdges: 'smooth' | 'crisp'
  embedReact: 'follow' | 'drag' | 'none'
  embedIntro: boolean
  terminalFormat: 'shell' | 'node' | 'cast' | 'frame'
  terminalCols: number
  terminalColors: 'full' | '256' | 'none'
}

export const DEFAULTS: Settings = {
  source: 'text',

  text: 'puff',
  textFont: 'Bagel Fat One',
  textSpacing: 0,
  textLeading: 0.9,
  textAlign: 'center',

  doodle: '',
  doodleFill: true,
  doodleOutline: true,
  doodleScale: 1,
  doodleRaise: 1.5,
  doodleSmooth: 0.4,
  doodleNoise: 0,
  doodleNoiseSize: 0.4,
  doodleCorners: true,
  doodleJoin: 40,
  doodleHoles: true,
  doodleEven: true,
  doodleBrush: BRUSH,
  doodleMirror: false,
  doodleCopies: 1,
  doodleAngle: 90,

  svgSample: 'smiley',
  svgMask: 'alpha',

  inflate: 1,
  depth: 0.12,
  spread: 1,
  profile: 0.5,
  grow: 0,
  soften: 0.1,
  seams: 0.65,
  noise: 0,
  noiseSize: 0.5,
  quality: 'normal',

  modelSample: 'donut',
  clip: 0,
  clipSpeed: 1,
  rotX: 0,
  rotY: 0,
  rotZ: 0,
  faceted: false,

  motion: 'swing',
  loop: 6,
  turns: 1,
  reverse: false,
  swingAngle: 38,
  bob: 0,
  breathe: 0,
  twist: 0,
  wave: 0,
  waveCount: 1,
  lightOrbit: false,
  fps: 30,
  puff: 'off',
  puffTime: 1.4,
  puffBounce: 0.5,
  puffBreaths: 1,
  puffCrinkle: 0.35,
  letterwise: false,
  stagger: 0.5,
  letterBob: 0.35,
  poke: false,
  squish: 0.75,

  camAz: 0,
  camEl: 8,
  camRoll: 0,
  zoom: 1,
  panX: 0,
  panY: 0,
  fov: 32,

  lightAz: -35,
  lightEl: 48,
  key: 1.1,
  ambient: 0.17,
  rim: 0.15,
  gloss: 0.35,
  lightLocked: true,

  brightness: 1,
  contrast: 1.25,
  gamma: 1,
  floor: 0.06,
  levels: 0,
  dither: 0,
  depthFade: 0,
  textureMix: 0.75,
  invert: false,

  charset: ' .:-=+*#%@',
  sortByInk: true,
  match: 'shape',
  sharpness: 1.6,
  steady: 0.15,
  shimmer: 0,
  outline: 'off',
  outlineThreshold: 0.45,
  edgeChars: '|/-\\',
  backdrop: '',

  font: 'JetBrains Mono',
  fontWeight: 700,
  fontSize: 11,
  letterSpacing: 1,
  lineHeight: 1,

  ink: '#ffc2dd',
  paper: '#2417b8',
  exportBackground: true,
  colorMode: 'solid',
  ink2: '#7d8bff',
  gradientAngle: 180,
  paints: PAINT_SETS[0].paints,
  saturation: 1,
  shadowFade: 0,
  trails: 0,

  format: 'window',
  shotZoom: 1,
  shotX: 0,
  shotY: 0,
  guide: 'off',
  repeats: 1,
  gifScale: '1',
  gifEdges: 'smooth',
  embedReact: 'follow',
  embedIntro: true,
  terminalFormat: 'shell',
  terminalCols: 80,
  terminalColors: 'full',
}

type NumberKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings]

/** Smallest value, largest value and step for every number. Sliders and shared links both use these. */
export const RANGES: Partial<Record<NumberKey, [min: number, max: number, step: number]>> = {
  textSpacing: [-0.3, 0.8, 0.01],
  textLeading: [0.5, 2, 0.01],
  doodleScale: [0.25, 4, 0.05],
  doodleBrush: [10, MAX_BRUSH, 2],
  doodleRaise: [0, 3, 0.05],
  doodleSmooth: [0, 1, 0.01],
  doodleNoise: [0, 1, 0.01],
  doodleNoiseSize: [0, 1, 0.01],
  doodleJoin: [0, 150, 5],
  doodleCopies: [1, MAX_COPIES, 1],
  doodleAngle: [0, 180, 1],
  clip: [-1, 999, 1],
  clipSpeed: [0.1, 4, 0.01],
  rotX: [-180, 180, 1],
  rotY: [-180, 180, 1],
  rotZ: [-180, 180, 1],
  inflate: [0, 2, 0.01],
  depth: [0, 2, 0.01],
  spread: [0, 1, 0.01],
  noise: [0, 1, 0.01],
  noiseSize: [0, 1, 0.01],
  profile: [0.15, 1.5, 0.01],
  grow: [-0.15, 0.3, 0.005],
  soften: [0, 1, 0.01],
  seams: [0, 1, 0.01],
  loop: [1, 20, 0.5],
  swingAngle: [0, 90, 1],
  turns: [1, 6, 1],
  fps: [2, 60, 1],
  wave: [0, 1, 0.01],
  waveCount: [0.25, 5, 0.05],
  twist: [0, 180, 1],
  breathe: [0, 1, 0.01],
  bob: [0, 1, 0.01],
  puffTime: [0.2, 6, 0.1],
  puffBounce: [0, 1, 0.01],
  puffBreaths: [1, 6, 1],
  puffCrinkle: [0, 1, 0.01],
  stagger: [0, 1, 0.01],
  letterBob: [0, 1, 0.01],
  squish: [0, 1, 0.01],
  camAz: [-180, 180, 1],
  camEl: [-89, 89, 1],
  zoom: [0.2, 6, 0.01],
  fov: [5, 110, 1],
  camRoll: [-180, 180, 1],
  panX: [-1.5, 1.5, 0.01],
  panY: [-1.5, 1.5, 0.01],
  lightAz: [-180, 180, 1],
  lightEl: [-90, 90, 1],
  key: [0, 3, 0.01],
  ambient: [0, 1, 0.01],
  rim: [0, 1.5, 0.01],
  gloss: [0, 1, 0.01],
  contrast: [0, 4, 0.01],
  brightness: [0, 3, 0.01],
  gamma: [0.2, 3, 0.01],
  floor: [0, 0.6, 0.01],
  levels: [0, 12, 1],
  dither: [0, 1, 0.01],
  depthFade: [0, 1, 0.01],
  textureMix: [0, 1, 0.01],
  sharpness: [1, 6, 0.05],
  steady: [0, 0.8, 0.01],
  outlineThreshold: [0.05, 2, 0.01],
  shimmer: [0, 1, 0.01],
  fontSize: [3, 48, 0.5],
  fontWeight: [100, 900, 100],
  letterSpacing: [0.5, 2.5, 0.01],
  lineHeight: [0.4, 2, 0.01],
  gradientAngle: [0, 360, 1],
  saturation: [0, 2.5, 0.01],
  shadowFade: [0, 1, 0.01],
  trails: [0, 2, 0.01],
  shotZoom: [0.2, 6, 0.01],
  shotX: [-1.5, 1.5, 0.01],
  shotY: [-1.5, 1.5, 0.01],
  repeats: [1, 20, 1],
  terminalCols: [20, 200, 1],
}

const CHOICES = {
  source: ['text', 'doodle', 'svg', 'model'],
  textAlign: ['left', 'center', 'right'],
  svgMask: ['alpha', 'dark', 'light'],
  quality: ['draft', 'normal', 'fine'],
  motion: ['spin', 'swing', 'tumble', 'still'],
  match: ['shape', 'tone'],
  outline: ['off', 'over', 'only'],
  colorMode: ['solid', 'tone', 'vertical', 'source', 'iridescent'],
  format: ['window', 'story', 'portrait', 'square', 'wide'],
  guide: ['off', 'tiktok', 'reels', 'stories'],
  gifScale: ['1', '2'],
  gifEdges: ['smooth', 'crisp'],
  puff: ['off', 'deflate', 'pop'],
  embedReact: ['follow', 'drag', 'none'],
  terminalFormat: ['shell', 'node', 'cast', 'frame'],
  terminalColors: ['full', '256', 'none'],
} satisfies { [K in keyof Settings]?: Settings[K][] }

const MAX_LENGTH: Partial<Record<keyof Settings, number>> = {
  text: 500,
  doodle: MAX_DOODLE,
  charset: 400,
  edgeChars: 8,
  backdrop: 8,
}

/**
 * Keeps only known settings with usable values. Saved settings and shared links both come
 * through here, and a link can contain anything.
 */
export function sanitize(input: Record<string, unknown>): Partial<Settings> {
  const out: Record<string, unknown> = {}
  for (const [k, fallback] of Object.entries(DEFAULTS)) {
    const key = k as keyof Settings
    const v = Object.hasOwn(input, k) ? input[k] : undefined
    if (typeof v !== typeof fallback) continue
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) continue
      const [min, max] = RANGES[key as NumberKey] ?? [-1000, 1000]
      out[k] = Math.min(max, Math.max(min, v))
    } else if (typeof v === 'string') {
      if (typeof fallback === 'string' && fallback.startsWith('#')) {
        if (/^#[0-9a-f]{6}$/i.test(v)) out[k] = v.toLowerCase()
      } else if (k === 'paints') {
        const paints = readPaints(v)
        if (paints) out[k] = paints
      } else if (k in CHOICES) {
        if ((CHOICES[k as keyof typeof CHOICES] as string[]).includes(v)) out[k] = v
      } else {
        out[k] = v.slice(0, MAX_LENGTH[key] ?? 80)
      }
    } else {
      out[k] = v
    }
  }
  return out
}

/** How the next export or stroke is made. Not part of the artwork, so undo and links leave these alone. */
export const TOOL_KEYS = [
  'format',
  'shotZoom',
  'shotX',
  'shotY',
  'guide',
  'repeats',
  'gifScale',
  'gifEdges',
  'embedReact',
  'embedIntro',
  'terminalFormat',
  'terminalCols',
  'terminalColors',
  'doodleBrush',
  'doodleMirror',
  'doodleCopies',
  'doodleAngle',
] as const satisfies (keyof Settings)[]
