#!/usr/bin/env node
// ghost, made with puff
//
//   node ghost.mjs      plays until you press Ctrl+C
//   node ghost.mjs 3    plays three times
//
// Or in your own command-line tool:
//
//   import { play, still } from './ghost.mjs'
//   await play({ times: 1 })
//   console.log(still())

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

export const cols = 34
export const rows = 20
const delay = 66.67
const load = () => (data ??= JSON.parse(inflateRawSync(Buffer.from(packed, 'base64'))))
let data

const to256 = function to256(r, g, b) {
	const steps = [
		0,
		95,
		135,
		175,
		215,
		255
	];
	const near = (v) => steps.reduce((best, s, i) => Math.abs(s - v) < Math.abs(steps[best] - v) ? i : best, 0);
	const [x, y, z] = [
		near(r),
		near(g),
		near(b)
	];
	const gray = Math.max(0, Math.min(23, Math.round(((r + g + b) / 3 - 8) / 10)));
	const off = (p, q, s) => (p - r) ** 2 + (q - g) ** 2 + (s - b) ** 2;
	const level = 8 + gray * 10;
	return off(level, level, level) < off(steps[x], steps[y], steps[z]) ? 232 + gray : 16 + 36 * x + 6 * y + z;
}

/** Keeps to the colors the terminal has. NO_COLOR and FORCE_COLOR work too. */
function tint(text, out) {
  const { COLORTERM = '', NO_COLOR, FORCE_COLOR } = process.env
  // Node takes some terminals for 256 colors even when they say they have them all.
  const all = /truecolor|24bit/i.test(COLORTERM) && !NO_COLOR && !FORCE_COLOR
  const depth = !out.isTTY ? 1 : all ? 24 : out.getColorDepth()
  if (depth >= 24) return text
  return text
    .replace(/\x1b\[([34])8;2;(\d+);(\d+);(\d+)m/g, (_, layer, r, g, b) =>
      depth < 8 ? '' : `\x1b[${layer}8;5;${to256(+r, +g, +b)}m`)
    .replace(/\x1b\[[34]8;5;\d+m/g, (code) => (depth < 8 ? '' : code))
}

/** One frame as text, ready to print. */
export const still = (out = process.stdout) => tint(load().still, out).replace(/\n$/, '')

/** Plays it, then leaves the cursor below. Does nothing and gives false if it doesn't fit. */
export async function play({ times = 1, out = process.stdout, signal } = {}) {
  if (!out.isTTY || (out.columns && (out.columns < cols || out.rows <= rows))) return false
  const steps = load().steps.map((step) => tint(step, out))
  const finish = () => out.write('\x1b[0m\r\x1b[19B\n\x1b[?7h\x1b[?25h')
  const quit = () => {
    finish()
    process.exit(130)
  }
  process.once('SIGINT', quit)
  out.write('\x1b[?25l\x1b[?7l' + '\n'.repeat(rows - 1) + '\r\x1b[19A' + steps[0])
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
  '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'

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (!process.stdout.isTTY) console.log(still())
  else if (!(await play({ times: Number(process.argv[2]) || Infinity }))) {
    console.error(`This needs a window of at least ${cols} × ${rows + 1} characters.`)
    process.exitCode = 1
  }
}
