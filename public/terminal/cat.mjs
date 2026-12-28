#!/usr/bin/env node
// cat, made with puff
//
//   node cat.mjs      plays until you press Ctrl+C
//   node cat.mjs 3    plays three times
//
// Or in your own command-line tool:
//
//   import { play, still } from './cat.mjs'
//   await play({ times: 1 })
//   console.log(still())

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

export const cols = 38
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
