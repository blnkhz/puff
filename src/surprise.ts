import { CHARSETS } from './looks'
import { DEFAULTS, TOOL_KEYS, RANGES, type Settings } from './settings'
import { TEXT_FONTS } from './fonts'
import { PAINT_SETS } from './paints'

/** Ink, paper, second color. Each pair is readable on its own. */
const COLORS: [ink: string, paper: string, ink2: string][] = [
  ['#ffc2dd', '#2417b8', '#7d8bff'],
  ['#1b1a1f', '#ecebe6', '#7a6f63'],
  ['#ffe45c', '#b3261e', '#ff9b6b'],
  ['#2b2bff', '#ffd1e3', '#c24bd6'],
  ['#c8ffd9', '#14442f', '#4fb58a'],
  ['#ffb46b', '#2a1230', '#c0408a'],
  ['#ff5a36', '#26110f', '#8a1f3d'],
  ['#0b3d2e', '#a9e5bb', '#2f8f6b'],
  ['#e8f1ff', '#0f4c9c', '#7fb2ff'],
  ['#ffd9b0', '#6b1530', '#e0607a'],
  ['#5b1a8b', '#f4e04d', '#d0541f'],
  ['#f6f2e6', '#d1481f', '#ffc08a'],
  ['#142c6b', '#9fd0f5', '#3a6fd0'],
  ['#b9f3ff', '#0d2b3a', '#3c93b5'],
  ['#7a1420', '#f7c6b4', '#c9543f'],
  ['#f3d1ff', '#46206e', '#a56be0'],
  ['#e9ff8f', '#243b1a', '#87b043'],
  ['#ffffff', '#131313', '#7b7b7b'],
]

const pick = <T>(from: readonly T[]): T => from[Math.floor(Math.random() * from.length)]
const chance = (p: number) => Math.random() < p

/** Picks a key by weight. */
function weigh<T extends string>(odds: Record<T, number>): T {
  const entries = Object.entries(odds) as [T, number][]
  let at = Math.random() * entries.reduce((sum, [, w]) => sum + w, 0)
  return entries.find(([, w]) => (at -= w) < 0)?.[0] ?? entries[0][0]
}

/** A random value on the setting's own steps, leaning toward the middle. */
function between(key: keyof typeof RANGES, lo: number, hi: number) {
  const step = RANGES[key]![2]
  const t = (Math.random() + Math.random()) / 2
  return Number((Math.round((lo + (hi - lo) * t) / step) * step).toFixed(3))
}

const brightness = (hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return ((n >> 16) & 255) * 0.3 + ((n >> 8) & 255) * 0.59 + (n & 255) * 0.11
}

/** Character sets with the sizes and faces they look right in. */
const PRINTS: { set: string; size: [number, number]; settings?: Partial<Settings> }[] = [
  { set: 'Classic', size: [8, 14] },
  { set: 'Keyboard', size: [7, 12] },
  { set: 'Keyboard', size: [7, 12] },
  { set: 'Blocks', size: [8, 14], settings: { match: 'tone' } },
  { set: 'Quadrants', size: [8, 13], settings: { sharpness: 2.2, letterSpacing: 1.1 } },
  { set: 'Stipple', size: [9, 13], settings: { sharpness: 2.5, dither: 0.8 } },
  { set: 'Dots', size: [8, 13] },
  { set: 'Binary', size: [8, 12] },
  { set: 'Strokes', size: [10, 17], settings: { letterSpacing: 0.9, lineHeight: 0.85 } },
  { set: 'Katakana', size: [9, 13] },
]
const FACES = ['JetBrains Mono', 'Martian Mono', 'IBM Plex Mono', 'Space Mono', 'Courier Prime']

/** What a surprise never touches: the words, the picture, how they were set up, what a press does, and whether there's a background. */
const KEEP = [
  'source', 'text', 'textSpacing', 'textLeading', 'textAlign', 'doodle', 'doodleFill', 'doodleOutline',
  'doodleScale', 'doodleRaise', 'doodleSmooth', 'doodleNoise', 'doodleNoiseSize', 'doodleCorners', 'doodleJoin', 'doodleHoles',
  'doodleEven', 'svgSample', 'svgMask', 'quality',
  'modelSample', 'clip', 'clipSpeed', 'rotX', 'rotY', 'rotZ', 'paints', 'poke', 'exportBackground', ...TOOL_KEYS,
] as const satisfies (keyof Settings)[]

/** A random style for whatever is on stage. Ranges are narrower than the sliders allow, to stay readable. */
export function surprise(now: Settings): Settings {
  const s: Settings = { ...DEFAULTS, ...Object.fromEntries(KEEP.map((k) => [k, now[k]])) }
  const flat = s.source !== 'model'

  // Color. Never the pair that's already showing.
  const [ink, paper, ink2] = pick(COLORS.filter((c) => c[1] !== now.paper))
  const onLight = brightness(paper) > brightness(ink)
  Object.assign(s, { ink, paper, ink2, invert: onLight })
  s.colorMode = weigh({
    solid: 5,
    tone: 2,
    vertical: 2,
    iridescent: brightness(paper) < 40 ? 2.5 : 0,
    source: onLight ? 0 : 2.5,
  })

  s.gradientAngle = s.colorMode === 'vertical' ? Math.floor(Math.random() * 24) * 15 : DEFAULTS.gradientAngle
  if (s.colorMode === 'source') s.paints = pick(PAINT_SETS).paints

  // Characters
  const print = pick(PRINTS.filter((p) => CHARSETS.find((c) => c.label === p.set)!.chars !== now.charset))
  Object.assign(s, print.settings)
  s.charset = CHARSETS.find((c) => c.label === print.set)!.chars
  s.fontSize = between('fontSize', ...print.size)
  s.font = pick(FACES)
  s.fontWeight = chance(0.65) ? 700 : 400
  // On light paper the lit side is left blank, so it usually needs a line around it.
  s.outline = weigh({ off: onLight ? 0.5 : 7, over: onLight ? 5 : 1.5, only: 1.2 })
  if (s.outline === 'only') {
    s.outlineThreshold = 0.28
    s.fontWeight = 700
    if (chance(0.5)) s.backdrop = pick(['·', '.', '+'])
  } else {
    s.outlineThreshold = 0.6
  }
  if (chance(0.15)) s.levels = pick([4, 5, 6])
  if (chance(0.08)) s.shimmer = between('shimmer', 0.1, 0.35)

  // Light
  s.lightAz = between('lightAz', -65, 65)
  s.lightEl = between('lightEl', 15, 65)
  s.ambient = between('ambient', 0.12, 0.28)
  s.gloss = between('gloss', 0.1, 0.6)
  s.rim = onLight ? 0 : between('rim', 0, 0.45)
  s.contrast = between('contrast', 1.1, 1.55)
  s.lightOrbit = chance(0.12)

  // Shape
  if (flat) {
    if (s.source === 'text' && TEXT_FONTS.some((f) => f.label === now.textFont)) s.textFont = pick(TEXT_FONTS.slice(0, 7)).label
    else s.textFont = now.textFont
    const shape = weigh({ balloon: 6, pillow: 2, slab: 1 })
    if (shape === 'balloon') {
      s.inflate = between('inflate', 0.7, 1.4)
      s.depth = between('depth', 0, 0.4)
    } else if (shape === 'pillow') {
      s.spread = between('spread', 0.2, 0.45)
      s.depth = between('depth', 0.1, 0.5)
    } else {
      s.inflate = 0
      s.depth = between('depth', 0.4, 0.9)
    }
    if (chance(0.22)) {
      // Detailed pictures lose their features sooner than letters do.
      s.noise = between('noise', 0.1, s.source === 'text' ? 0.55 : 0.28)
      s.noiseSize = between('noiseSize', 0.25, 1)
    }
  }

  // Motion
  s.motion = weigh(flat ? { swing: 7, spin: 1, tumble: 0.3, still: 2.5 } : { swing: 2, spin: 6, tumble: 1.5, still: 0 })
  s.loop = between('loop', 4, 9)
  s.swingAngle = between('swingAngle', 22, 50)
  s.reverse = chance(0.3)
  if (flat && (s.motion === 'still' || chance(0.25))) {
    if (chance(0.6)) {
      s.wave = between('wave', 0.25, 0.8)
      s.waveCount = between('waveCount', 0.75, 2)
    } else {
      s.twist = between('twist', 30, 110)
    }
  }
  if (chance(0.15)) s.breathe = between('breathe', 0.15, 0.6)
  if (chance(0.15)) s.fps = pick([8, 10, 12])
  if (chance(0.12)) {
    s.puff = pick(['deflate', 'pop'])
    s.puffBreaths = pick([1, 1, 3])
  }
  if (s.source === 'text' && chance(0.18)) {
    s.letterwise = true
    s.letterBob = between('letterBob', 0.2, 0.9)
    s.stagger = between('stagger', 0.3, 0.8)
    if (s.puff === 'off' && chance(0.6)) s.puff = 'deflate'
  }
  s.squish = between('squish', 0.5, 1)
  if (s.motion !== 'still' && chance(0.12)) s.trails = between('trails', 0.2, 0.8)

  // Camera
  s.camAz = between('camAz', -28, 28)
  s.camEl = between('camEl', -8, 26)
  s.fov = between('fov', 20, 46)
  return s
}
