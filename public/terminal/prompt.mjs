#!/usr/bin/env node
// prompt, made with puff
//
//   node prompt.mjs      plays until you press Ctrl+C
//   node prompt.mjs 3    plays three times
//
// Or in your own command-line tool:
//
//   import { play, still } from './prompt.mjs'
//   await play({ times: 1 })
//   console.log(still())

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

export const cols = 39
export const rows = 15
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
  const finish = () => out.write('\x1b[0m\r\x1b[14B\n\x1b[?7h\x1b[?25h')
  const quit = () => {
    finish()
    process.exit(130)
  }
  process.once('SIGINT', quit)
  out.write('\x1b[?25l\x1b[?7l' + '\n'.repeat(rows - 1) + '\r\x1b[14A' + steps[0])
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
