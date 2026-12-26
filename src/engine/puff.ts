import type { Settings } from '../settings'

/** How inflated everything is at one moment. */
export interface Puff {
  /** 0 is flat and 1 is full. Goes a little past 1 while it bounces. */
  air: number
  /** Overall scale, 0 for nothing there */
  size: number
  /** Folds in the skin while it's half empty */
  crinkle: number
  /** 0 is whole and 1 is blown to pieces */
  burst: number
}

type PuffSettings = Pick<
  Settings,
  'puff' | 'puffTime' | 'puffBounce' | 'puffBreaths' | 'puffCrinkle' | 'loop' | 'source' | 'letterwise' | 'stagger'
>

const clamp = (x: number) => Math.min(1, Math.max(0, x))
const smooth = (x: number) => x * x * (3 - 2 * x)

/** Air after a share x of the blowing is done, one step per breath. */
function blow(x: number, { puffBreaths: breaths, puffBounce: bounce }: PuffSettings) {
  const at = clamp(x) * breaths
  const done = Math.min(Math.floor(at), breaths - 1)
  const t = at - done
  return (done + 1 - (1 - t) ** 3 * Math.cos(t * bounce * 3 * Math.PI)) / breaths
}

const filled = (air: number, s: PuffSettings, size = 1): Puff => ({
  air,
  size,
  crinkle: s.puffCrinkle * 4 * clamp(air) * (1 - clamp(air)),
  burst: 0,
})

/** When each part of the loop starts, in seconds. Short loops squeeze everything to fit. */
function timing({ puff, puffTime, loop }: PuffSettings) {
  const up = Math.min(puffTime, loop * 0.45)
  if (puff === 'pop') {
    const bang = Math.min(0.55, loop * 0.12)
    const gone = Math.min(0.3, loop * 0.06)
    return { start: 0, full: up, end: loop - bang - gone, last: bang }
  }
  const start = Math.min(0.4, loop * 0.08)
  const last = Math.min(Math.max(0.5, puffTime * 0.8), loop * 0.3)
  return { start, full: start + up, end: loop - last, last }
}

/** The state at a moment of the loop. Ends where it began, so loops join up. */
export function puffAt(s: PuffSettings, time: number): Puff {
  if (s.puff === 'off') return { air: 1, size: 1, crinkle: 0, burst: 0 }
  const t = time % s.loop
  const { start, full, end, last } = timing(s)
  const air = blow((t - start) / (full - start), s)
  if (s.puff === 'deflate') return filled(t < end ? air : 1 - smooth(clamp((t - end) / last)), s)

  if (t >= end) {
    const burst = clamp((t - end) / last)
    return { air: 1.12, size: burst < 1 ? 1 : 0, crinkle: 0, burst }
  }
  // Swells as if it can't take any more, just before it goes.
  const strain = clamp(1 - (end - t) / Math.min(0.5, (end - full) * 0.6)) ** 2 * 0.12
  return filled(air + strain, s, 1 - (1 - clamp(t / (full * 0.4))) ** 3)
}

/** Puffs up once and stays that way. */
export const introAt = (s: PuffSettings, elapsed: number) => filled(blow((elapsed - 0.25) / s.puffTime, s), s)

/** Seconds between the first and the last letter puffing up. */
export const spreadOf = ({ source, letterwise, stagger, loop }: PuffSettings) =>
  source === 'text' && letterwise ? stagger * loop * 0.5 : 0

/**
 * One letter of several, `share` being 0 for the first and 1 for the last. Each gets a
 * shorter loop with a wait before and after, so they're all back where they began in time.
 */
export function letterPuffAt(s: PuffSettings, time: number, intro: number | null, share: number): Puff {
  const spread = spreadOf(s)
  if (intro !== null) return introAt(s, intro - share * spread)
  const loop = s.loop - spread
  const at = Math.min(loop - 1e-6, Math.max(0, (time % s.loop) - share * spread))
  return puffAt({ ...s, loop }, at)
}

/** How far past full the bounce can take it, for keeping it in frame. */
export const overshoot = ({ puff, puffBounce, puffBreaths }: PuffSettings) =>
  Math.max((0.34 * puffBounce ** 1.5) / puffBreaths, puff === 'pop' ? 0.12 : 0)

/** Where to stand still: facing you, unless it's flat at that point. */
export const restPhase = (s: PuffSettings) => (s.puff === 'off' ? 0 : stillPhase(s))

/** A good moment for a single picture, as a share of the loop. */
export function stillPhase(s: PuffSettings) {
  if (s.puff === 'off') return 0.1
  // With letters taking turns, that's between the last one filling up and the first one going.
  const spread = spreadOf(s)
  const { full, end } = timing({ ...s, loop: s.loop - spread })
  return (full + spread + end) / 2 / s.loop
}
