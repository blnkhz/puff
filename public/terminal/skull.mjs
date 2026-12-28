#!/usr/bin/env node
// skull, made with puff
//
//   node skull.mjs      plays until you press Ctrl+C
//   node skull.mjs 3    plays three times
//
// Or in your own command-line tool:
//
//   import { play, still } from './skull.mjs'
//   await play({ times: 1 })
//   console.log(still())

import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { inflateRawSync } from 'node:zlib'

export const cols = 35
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
