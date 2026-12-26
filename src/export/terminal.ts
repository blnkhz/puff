import type { AsciiEngine, OffScreen } from '../engine/AsciiEngine'
import { splitChars } from '../engine/glyphs'
import { stillPhase } from '../engine/puff'
import { CHARSETS } from '../looks'
import { DEFAULTS, type Settings } from '../settings'
import { extend, toRows, type Crop } from './text'

/** Terminals are about twice as tall as wide per character, whatever the font. */
const CELL_ASPECT = 0.5
/** Plenty for characters, and slow enough for a shell script to keep up. */
const MAX_FPS = 15

export type Rgb = number

export interface Frame {
  /** One character per cell, row by row */
  chars: string[]
  /** 0xRRGGBB per cell, or null when everything is in one colour */
  colors: Rgb[] | null
}

export interface Take {
  cols: number
  rows: number
  fps: number
  frames: Frame[]
  /** Best single frame */
  still: number
  ink: Rgb
  /** Null leaves the terminal's own background alone */
  paper: Rgb | null
}

const parseHex = (h: string): Rgb => parseInt(h.slice(1), 16)

/** Characters terminals give two columns to, which would push everything after them aside. */
const isWide = (c: string) =>
  /[\p{Emoji_Presentation}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u.test(c) ||
  /\ufe0f|\u200d/.test(c)

const narrow = (s: string) => splitChars(s).filter((c) => !isWide(c)).join('')

export const hasWide = (s: Settings) => [s.charset, s.edgeChars, s.backdrop].some((x) => narrow(x) !== splitChars(x).join(''))

/** Plays the loop on a grid made for terminals and keeps every frame. */
export async function record(
  engine: AsciiEngine,
  s: Settings,
  cols: number,
  { signal, progress }: { signal: AbortSignal; progress?: (p: number) => void },
): Promise<Take> {
  const fps = Math.min(s.fps, MAX_FPS)
  const background = s.exportBackground
  const { width, height } = engine.snugSize
  const rows = Math.max(4, Math.min(Math.round((cols * CELL_ASPECT * height) / width), Math.max(24, Math.round(cols * 0.6))))
  const charset = narrow(s.charset)
  const edges = splitChars(s.edgeChars).map((c, i) => (isWide(c) ? DEFAULTS.edgeChars[i] : c))
  const offScreen: OffScreen = {
    cols,
    rows,
    cellAspect: CELL_ASPECT,
    settings: {
      // Spacing belongs to the terminal, so measure the characters without any.
      fontSize: 16,
      letterSpacing: 1,
      lineHeight: 1,
      charset: charset.trim() ? charset : CHARSETS[0].chars,
      edgeChars: edges.join(''),
      backdrop: narrow(s.backdrop),
    },
  }
  const flat =
    s.colorMode === 'solid' && s.shadowFade === 0 && s.trails === 0 && !(background && s.backdrop.trim())
  const paper = parseHex(s.paper)
  const raw: { rows: string[][]; colors: Rgb[] | null }[] = []
  let crop: Crop | null = background ? { x0: 0, x1: cols - 1, y0: 0, y1: rows - 1 } : null

  await engine.exportLoop(
    fps,
    (i, count) => {
      const cells = engine.read(!flat)
      const lines = toRows(cells)
      if (!background) crop = extend(crop, lines)
      raw.push({ rows: lines, colors: cells.colors && blend(cells.colors, cols, rows, paper) })
      progress?.((i + 1) / count)
    },
    { signal, backing: background ? 'screen' : 'clear', offScreen },
  )
  if (!crop || !raw.some((f) => f.rows.some((r) => r.some((c) => c !== ' ')))) {
    throw new Error('There is nothing on screen to export')
  }
  const { x0, x1 } = crop
  let { y0, y1 } = crop
  // The players step back up over the picture, so it needs a second line.
  if (y0 === y1) {
    if (y1 < rows - 1) y1++
    else y0--
  }
  return {
    cols: x1 - x0 + 1,
    rows: y1 - y0 + 1,
    fps,
    still: Math.min(raw.length - 1, Math.floor(raw.length * stillPhase(s))),
    ink: parseHex(s.ink),
    paper: background ? paper : null,
    frames: raw.map((f) => ({
      chars: f.rows.slice(y0, y1 + 1).flatMap((r) => r.slice(x0, x1 + 1)),
      colors:
        f.colors &&
        Array.from({ length: y1 - y0 + 1 }, (_, y) =>
          f.colors!.slice((y0 + y) * cols + x0, (y0 + y) * cols + x1 + 1),
        ).flat(),
    })),
  }
}

/** Top row first, faded parts mixed into the paper. 16 steps per channel keep files small. */
function blend(rgba: Uint8Array, cols: number, rows: number, paper: Rgb): Rgb[] {
  const back = [(paper >> 16) & 255, (paper >> 8) & 255, paper & 255]
  const out: Rgb[] = []
  for (let y = rows - 1; y >= 0; y--) {
    for (let x = 0; x < cols; x++) {
      const o = (y * cols + x) * 4
      const a = rgba[o + 3] / 255
      const [r, g, b] = back.map((p, c) => Math.round((rgba[o + c] * a + p * (1 - a)) / 17) * 17)
      out.push((r << 16) | (g << 8) | b)
    }
  }
  return out
}

/** Nearest of the 256 colours older terminals have. Also copied as is into Node files. */
export function to256(r: number, g: number, b: number): number {
  const steps = [0, 95, 135, 175, 215, 255]
  const near = (v: number) => steps.reduce((best, s, i) => (Math.abs(s - v) < Math.abs(steps[best] - v) ? i : best), 0)
  const [x, y, z] = [near(r), near(g), near(b)]
  const grey = Math.max(0, Math.min(23, Math.round(((r + g + b) / 3 - 8) / 10)))
  const off = (p: number, q: number, s: number) => (p - r) ** 2 + (q - g) ** 2 + (s - b) ** 2
  const level = 8 + grey * 10
  return off(level, level, level) < off(steps[x], steps[y], steps[z]) ? 232 + grey : 16 + 36 * x + 6 * y + z
}

/** What a terminal shows for one of those numbers. */
export function from256(n: number): Rgb {
  if (n >= 232) return (8 + (n - 232) * 10) * 0x010101
  const steps = [0, 95, 135, 175, 215, 255]
  const i = n - 16
  return (steps[Math.floor(i / 36)] << 16) | (steps[Math.floor(i / 6) % 6] << 8) | steps[i % 6]
}

// --- Escape codes ----------------------------------------------------------------

const ESC = '\x1b['
type Colors = Settings['terminalColors']

function paint(layer: 3 | 4, c: Rgb, mode: Colors) {
  if (mode === 'none') return ''
  const [r, g, b] = [(c >> 16) & 255, (c >> 8) & 255, c & 255]
  return mode === 'full' ? `${ESC}${layer}8;2;${r};${g};${b}m` : `${ESC}${layer}8;5;${to256(r, g, b)}m`
}

const inkOf = (take: Take, f: Frame, i: number) => f.colors?.[i] ?? take.ink

/** Gaps this short are cheaper to write out than to jump over. */
const SHORT_GAP = 6

/**
 * Turns one frame into the next, starting and ending with the cursor at the top left.
 * Only moves within the picture, so it can play anywhere in the scrollback.
 */
function change(take: Take, from: Frame | null, to: Frame, mode: Colors): string {
  const { cols, rows, paper } = take
  const same = (i: number) => {
    // A fresh terminal is already blank, unless it still needs the background.
    if (!from) return to.chars[i] === ' ' && (paper === null || mode === 'none')
    return from.chars[i] === to.chars[i] && (to.chars[i] === ' ' || inkOf(take, from, i) === inkOf(take, to, i))
  }
  let out = ''
  let row = 0
  let ink = -1
  for (let y = 0; y < rows; y++) {
    let x = 0
    let col = -1
    while (x < cols) {
      if (same(y * cols + x)) {
        x++
        continue
      }
      let end = x
      for (let i = x, gap = 0; i < cols && gap <= SHORT_GAP; i++) {
        if (same(y * cols + i)) gap++
        else [end, gap] = [i, 0]
      }
      if (y > row) out += `${ESC}${y - row}B`
      row = y
      if (col < 0) out += `\r${x ? `${ESC}${x}C` : ''}`
      else out += `${ESC}${x - col}C`
      for (; x <= end; x++) {
        const i = y * cols + x
        const c = to.chars[i]
        if (c !== ' ' && inkOf(take, to, i) !== ink) out += paint(3, (ink = inkOf(take, to, i)), mode)
        out += c
      }
      col = x
    }
  }
  if (!out) return ''
  // The outer pair asks the terminal to show it all at once. Those that can't, ignore it.
  const back = paper === null ? '' : paint(4, paper, mode)
  return `${ESC}?2026h${back}${out}${mode === 'none' ? '' : `${ESC}0m`}\r${row ? `${ESC}${row}A` : ''}${ESC}?2026l`
}

/** One frame as plain lines, for printing once. */
function printed(take: Take, f: Frame, mode: Colors): string {
  const { cols, rows, paper } = take
  const lines: string[] = []
  for (let y = 0; y < rows; y++) {
    let line = paper === null ? '' : paint(4, paper, mode)
    let ink = -1
    for (let x = 0; x < cols; x++) {
      const i = y * cols + x
      const c = f.chars[i]
      if (c !== ' ' && inkOf(take, f, i) !== ink) line += paint(3, (ink = inkOf(take, f, i)), mode)
      line += c
    }
    if (paper === null || mode === 'none') line = line.trimEnd()
    lines.push(mode === 'none' ? line : `${line}${ESC}0m`)
  }
  return `${lines.join('\n')}\n`
}

// --- Files -----------------------------------------------------------------------

export interface TerminalFile {
  blob: Blob
  name: string
  command: string
}

/** Plain letters only: names end up in commands people paste into a shell. */
export async function makeTerminalFile(
  take: Take,
  slug: string,
  format: Settings['terminalFormat'],
  mode: Colors,
): Promise<TerminalFile> {
  const make = (name: string, command: string, ...parts: string[]) => ({
    name,
    command: `${command} ${name}`,
    blob: new Blob(parts, { type: 'text/plain' }),
  })
  const still = printed(take, take.frames[take.still], mode)
  if (format === 'frame') return make(`${slug}.ans`, 'cat', still)

  const { frames, rows } = take
  const steps = frames.map((f, i) => change(take, i ? frames[i - 1] : null, f, mode))
  // Back round from the last frame to the first.
  steps.push(change(take, frames[frames.length - 1], frames[0], mode))

  if (format === 'cast') return make(`${slug}.cast`, 'asciinema play -l', castFile(take, slug, steps))
  if (format === 'node') return make(`${slug}.mjs`, 'node', await nodeFile(take, slug, steps, still))
  const plain = printed(take, frames[take.still], 'none')
  return make(`${slug}.sh`, 'bash', shellFile(take, slug, steps, plain, rows))
}

/** An asciinema recording, format 2. */
function castFile({ cols, rows, fps }: Take, title: string, steps: string[]) {
  const head = { version: 2, width: cols, height: rows, title, env: { TERM: 'xterm-256color' } }
  const events = steps.map((data, i) => [Number((i / fps).toFixed(4)), 'o', i ? data : `${ESC}?25l${ESC}H${data}`])
  return `${[head, ...events].map((x) => JSON.stringify(x)).join('\n')}\n`
}

function shellFile({ cols, fps }: Take, slug: string, steps: string[], plain: string, rows: number) {
  // printf turns these back into the real thing.
  const quote = (s: string) => s.replace(/\\/g, '\\\\').replaceAll('\x1b', '\\033').replace(/\r/g, '\\r')
  // Starting "sleep" takes a few milliseconds itself.
  const delay = Math.max(0.01, 1 / fps - 0.005).toFixed(3)
  return `#!/usr/bin/env bash
# ${slug}, made with puff
#
#   bash ${slug}.sh      plays until you press Ctrl+C
#   bash ${slug}.sh 3    plays three times

times=\${1:-0}

# Not a terminal, such as a log file: one picture will do.
if [ ! -t 1 ]; then
  cat <<'PUFF_STILL'
${plain}PUFF_STILL
  exit
fi

read -r high wide < <(stty size 2>/dev/null </dev/tty)
# Some terminals report no size, or 0. Then just try.
if [ "\${wide:-0}" -gt 0 ] && { [ "$wide" -lt ${cols} ] || [ "$high" -le ${rows} ]; }; then
  echo "This needs a window of at least ${cols} × ${rows + 1} characters." >&2
  exit 1
fi

steps=()
while IFS= read -r step; do steps+=("$step"); done <<'PUFF_STEPS'
${steps.map(quote).join('\n')}
PUFF_STEPS

finish() {
  printf '\\033[0m\\r\\033[${rows - 1}B\\n\\033[?7h\\033[?25h'
  exit "$1"
}
trap 'finish 130' INT
trap 'finish 143' TERM

# Hide the cursor, make room, then go back up to the first line.
printf '\\033[?25l\\033[?7l'
for ((i = 1; i < ${rows}; i++)); do echo; done
printf '\\r\\033[${rows - 1}A%b' "\${steps[0]}"

last=$((\${#steps[@]} - 1))
for ((round = 1; ; round++)); do
  for ((i = 1; i < last; i++)); do
    sleep ${delay}
    printf '%b' "\${steps[i]}"
  done
  [ "$round" = "$times" ] && finish 0
  sleep ${delay}
  printf '%b' "\${steps[last]}"
done
`
}

async function nodeFile({ cols, rows, fps }: Take, slug: string, steps: string[], still: string) {
  const text = new Blob([JSON.stringify({ still, steps })])
  const packed = text.stream().pipeThrough(new CompressionStream('deflate-raw'))
  const bytes = new Uint8Array(await new Response(packed).arrayBuffer())
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return `#!/usr/bin/env node
// ${slug}, made with puff
//
//   node ${slug}.mjs      plays until you press Ctrl+C
//   node ${slug}.mjs 3    plays three times
//
// Or in your own command-line tool:
//
//   import { play, still } from './${slug}.mjs'
//   await play({ times: 1 })
//   console.log(still())

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

export const cols = ${cols}
export const rows = ${rows}
const delay = ${(1000 / fps).toFixed(2)}
const load = () => (data ??= JSON.parse(inflateRawSync(Buffer.from(packed, 'base64'))))
let data

const to256 = ${to256.toString()}

/** Keeps to the colours the terminal has. NO_COLOR and FORCE_COLOR work too. */
function tint(text, out) {
  const { COLORTERM = '', NO_COLOR, FORCE_COLOR } = process.env
  // Node takes some terminals for 256 colours even when they say they have them all.
  const all = /truecolor|24bit/i.test(COLORTERM) && !NO_COLOR && !FORCE_COLOR
  const depth = !out.isTTY ? 1 : all ? 24 : out.getColorDepth()
  if (depth >= 24) return text
  return text
    .replace(/\\x1b\\[([34])8;2;(\\d+);(\\d+);(\\d+)m/g, (_, layer, r, g, b) =>
      depth < 8 ? '' : \`\\x1b[\${layer}8;5;\${to256(+r, +g, +b)}m\`)
    .replace(/\\x1b\\[[34]8;5;\\d+m/g, (code) => (depth < 8 ? '' : code))
}

/** One frame as text, ready to print. */
export const still = (out = process.stdout) => tint(load().still, out).replace(/\\n$/, '')

/** Plays it, then leaves the cursor below. Does nothing and gives false if it doesn't fit. */
export async function play({ times = 1, out = process.stdout, signal } = {}) {
  if (!out.isTTY || (out.columns && (out.columns < cols || out.rows <= rows))) return false
  const steps = load().steps.map((step) => tint(step, out))
  const finish = () => out.write('\\x1b[0m\\r\\x1b[${rows - 1}B\\n\\x1b[?7h\\x1b[?25h')
  const quit = () => {
    finish()
    process.exit(130)
  }
  process.once('SIGINT', quit)
  out.write('\\x1b[?25l\\x1b[?7l' + '\\n'.repeat(rows - 1) + '\\r\\x1b[${rows - 1}A' + steps[0])
  const start = performance.now()
  const count = steps.length - 1
  for (let n = 1; n < count * times && !signal?.aborted; n++) {
    await new Promise((resolve) => setTimeout(resolve, start + n * delay - performance.now()))
    out.write(steps[n % count || count])
  }
  process.off('SIGINT', quit)
  finish()
  return true
}

const packed =
  '${btoa(binary)}'

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.stdout.isTTY) console.log(still())
  else if (!(await play({ times: Number(process.argv[2]) || Infinity }))) {
    console.error(\`This needs a window of at least \${cols} × \${rows + 1} characters.\`)
    process.exitCode = 1
  }
}
`
}
