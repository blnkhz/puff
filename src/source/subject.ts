import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  FloatType,
  Group,
  Mesh,
  RGBAFormat,
  Vector3,
  type AnimationMixer,
  type Object3D,
} from 'three'
import type { ShadeMaterials } from '../engine/material'
import type { InflatedShape } from './inflate'

/** The letters of a text. The engine writes how each one is posed into the texture. */
export interface Letters {
  /** Middle of each one, its size, and which colour of the palette it gets. -1 keeps its own. */
  list: { x: number; y: number; size: number; paint: number }[]
  /** A typical size */
  size: number
  /** Each is a balloon of its own, so they can move apart */
  apart: boolean
  pose: DataTexture
}

/** Rows of the pose texture. The shader reads them in this order. */
export const POSE_ROWS = 4

/** Something the engine can put on stage, already centred and scaled to about ±1. */
export interface Subject {
  root: Object3D
  half: Vector3
  /** Flat things breathe by getting fatter, solid ones by growing. */
  kind: 'flat' | 'solid'
  /** One-colour artwork is shaded as white clay so black icons don't vanish. */
  mono: boolean
  /** Artwork without any colour, such as an STL file or a black icon */
  plain: boolean
  letters: Letters | null
  clips: { name: string; duration: number }[]
  setClip?(index: number, time: number): void
  mixer?: AnimationMixer
  dispose(): void
}

export interface InflateParams {
  letterwise: boolean
  inflate: number
  depth: number
  profile: number
}

/** The puffed mesh. Height, thickness and profile change without solving again. */
export class InflatedSubject implements Subject {
  readonly root = new Group()
  readonly half = new Vector3()
  readonly kind = 'flat'
  readonly mono: boolean
  readonly plain: boolean
  readonly letters: Letters | null = null
  readonly clips = []
  private geometry = new BufferGeometry()
  private position: BufferAttribute
  private normal: BufferAttribute
  private shape: InflatedShape

  constructor(shape: InflatedShape, params: InflateParams, materials: ShadeMaterials) {
    this.shape = shape
    this.mono = shape.mono
    // Text is coloured by letter instead.
    this.plain = shape.plain && !shape.letter
    const n = shape.p.length
    const rimCount = n - shape.rimStart
    // Front, back, then two copies of the outline for the side wall.
    const total = 2 * n + 2 * rimCount
    this.position = new BufferAttribute(new Float32Array(total * 3), 3)
    this.normal = new BufferAttribute(new Float32Array(total * 3), 3)

    /** Copies one value per vertex to the front, the back and both edges of the wall. */
    const spread = (from: Float32Array, size: number) => {
      const out = new Float32Array(total * size)
      const rim = from.subarray(shape.rimStart * size)
      out.set(from, 0)
      out.set(from, n * size)
      out.set(rim, 2 * n * size)
      out.set(rim, (2 * n + rimCount) * size)
      return new BufferAttribute(out, size)
    }

    const { tris, rim } = shape
    const index = new Uint32Array(tris.length * 2 + rim.length * 3)
    index.set(tris, 0)
    let o = tris.length
    for (let i = 0; i < tris.length; i += 3) {
      index[o++] = tris[i] + n
      index[o++] = tris[i + 2] + n
      index[o++] = tris[i + 1] + n
    }
    const front = 2 * n - shape.rimStart
    const back = front + rimCount
    for (let i = 0; i < rim.length; i += 2) {
      const a = rim[i]
      const b = rim[i + 1]
      index[o++] = b + front
      index[o++] = a + front
      index[o++] = a + back
      index[o++] = b + front
      index[o++] = a + back
      index[o++] = b + back
    }

    this.geometry.setIndex(new BufferAttribute(index, 1))
    this.geometry.setAttribute('position', this.position)
    this.geometry.setAttribute('normal', this.normal)
    this.geometry.setAttribute('color', spread(shape.rgb, 3))
    if (shape.letter) {
      this.geometry.setAttribute('letter', spread(shape.letter, 1))
      this.letters = this.placeLetters(params.letterwise)
    }
    this.update(params)

    const mesh = new Mesh(this.geometry, materials.puffed)
    mesh.frustumCulled = false
    this.root.add(mesh)
  }

  private placeLetters(apart: boolean): Letters {
    const { letters, contentWidth, contentHeight } = this.shape
    const unit = 2 / Math.max(contentWidth, contentHeight)
    let paint = 0
    const list = letters.map((l) => ({
      x: l.x * unit,
      y: l.y * unit,
      size: l.size * unit,
      paint: l.own ? -1 : paint++,
    }))
    const sizes = list.map((l) => l.size).sort((a, b) => a - b)
    const pose = new DataTexture(
      new Float32Array(list.length * POSE_ROWS * 4),
      list.length,
      POSE_ROWS,
      RGBAFormat,
      FloatType,
    )
    return { list, size: sizes[sizes.length >> 1], apart, pose }
  }

  update({ inflate, depth, profile }: InflateParams) {
    const { xy, p, grad, pMax, rimStart, contentWidth, contentHeight } = this.shape
    const n = p.length
    const unit = 2 / Math.max(contentWidth, contentHeight)
    const wall = depth * Math.min(contentWidth, contentHeight) * 0.5
    const height = inflate * Math.sqrt(pMax)
    const pos = this.position.array
    const nor = this.normal.array
    const rimCount = n - rimStart

    for (let i = 0; i < n; i++) {
      const x = xy[i * 2] * unit
      const y = xy[i * 2 + 1] * unit
      const gx = grad[i * 2]
      const gy = grad[i * 2 + 1]
      const g = Math.hypot(gx, gy)
      const z = (wall + height * (p[i] / pMax) ** profile) * unit
      // The slope is infinite right at the outline, so measure it a third of a pixel in.
      const q = Math.max(p[i], 0.35 * g, 1e-6) / pMax
      const slope = (height * profile * q ** (profile - 1)) / pMax
      let nx = -gx * slope
      let ny = -gy * slope
      const inv = 1 / Math.hypot(nx, ny, 1)
      nx *= inv
      ny *= inv

      const f = i * 3
      const b = (i + n) * 3
      pos[f] = pos[b] = x
      pos[f + 1] = pos[b + 1] = y
      pos[f + 2] = z
      pos[b + 2] = -z
      nor[f] = nor[b] = nx
      nor[f + 1] = nor[b + 1] = ny
      nor[f + 2] = inv
      nor[b + 2] = -inv

      if (i >= rimStart) {
        const r = (2 * n + i - rimStart) * 3
        const s = r + rimCount * 3
        pos[r] = pos[s] = x
        pos[r + 1] = pos[s + 1] = y
        pos[r + 2] = wall * unit
        pos[s + 2] = -wall * unit
        const k = g > 1e-6 ? -1 / g : 0
        nor[r] = nor[s] = gx * k
        nor[r + 1] = nor[s + 1] = gy * k
        nor[r + 2] = nor[s + 2] = 0
      }
    }
    this.position.needsUpdate = true
    this.normal.needsUpdate = true
    this.half.set(
      (contentWidth / 2) * unit,
      (contentHeight / 2) * unit,
      Math.max(0.01, (wall + height) * unit),
    )
  }

  dispose() {
    this.letters?.pose.dispose()
    this.geometry.dispose()
  }
}
