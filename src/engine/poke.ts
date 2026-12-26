import type { Vector3 } from 'three'

/** A spot on the artwork, in its own space before anything bends it. */
export interface Spot {
  at: Vector3
  /** Pointing out of the surface */
  out: Vector3
  /** Which letter was hit. Only means something for text. */
  letter: number
}

export interface Poke extends Spot {
  /** 1 is pushed all the way in. Swings past 0 on the way back. */
  depth: number
  speed: number
  held: boolean
  age: number
}

/** The shader has room for this many at a time. */
export const MAX_POKES = 4

/** A quick tap still goes in this long, or it would hardly show. */
const SHORTEST = 0.09
const STEP = 1 / 240

/** CSS pixels the pointer may wander before a press turns into a drag */
export const SLOP = 5

/** Dents that spring back. */
export class Pokes {
  list: Poke[] = []

  press(spot: Spot): Poke {
    const poke = { ...spot, depth: 0, speed: 0, held: true, age: 0 }
    this.list = [...this.list.slice(1 - MAX_POKES), poke]
    return poke
  }

  /** Moves the springs along. `calm` brings them back without wobbling. */
  step(dt: number, calm: boolean) {
    for (const p of this.list) {
      for (let left = Math.min(dt, 0.1); left > 0; left -= STEP) {
        const h = Math.min(STEP, left)
        const pressed = p.held || p.age < SHORTEST
        const [pull, drag] = pressed ? [1400, 60] : [300, calm ? 35 : 5.5]
        p.speed += (((pressed ? 1 : 0) - p.depth) * pull - p.speed * drag) * h
        p.depth += p.speed * h
        p.age += h
      }
    }
    this.list = this.list.filter(
      (p) => p.held || p.age < SHORTEST || Math.abs(p.depth) > 0.004 || Math.abs(p.speed) > 0.08,
    )
  }
}
