import {
  BufferAttribute,
  BufferGeometry,
  Group,
  Mesh,
  Vector3,
  type AnimationMixer,
  type Object3D,
} from 'three'
import type { ShadeMaterials } from '../engine/material'
import type { InflatedShape } from './inflate'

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
  /** Text only: gives each letter its own colour, or takes them away again */
  colorLetters?(on: boolean): void
  clips: { name: string; duration: number }[]
  setClip?(index: number, time: number): void
  mixer?: AnimationMixer
  dispose(): void
}

export interface InflateParams {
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
  readonly clips = []
  private geometry = new BufferGeometry()
  private position: BufferAttribute
  private normal: BufferAttribute
  private color: BufferAttribute
  private lettersOn = false
  private shape: InflatedShape

  constructor(shape: InflatedShape, params: InflateParams, materials: ShadeMaterials) {
    this.shape = shape
    this.mono = shape.mono
    // Text is coloured by letter instead.
    this.plain = shape.plain && !shape.letters
    const n = shape.p.length
    const rimCount = n - shape.rimStart
    // Front, back, then two copies of the outline for the side wall.
    const total = 2 * n + 2 * rimCount
    this.position = new BufferAttribute(new Float32Array(total * 3), 3)
    this.normal = new BufferAttribute(new Float32Array(total * 3), 3)

    this.color = new BufferAttribute(new Float32Array(total * 3), 3)
    this.paint(shape.rgb)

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
    this.geometry.setAttribute('color', this.color)
    this.update(params)

    const mesh = new Mesh(this.geometry, materials.puffed)
    mesh.frustumCulled = false
    this.root.add(mesh)
  }

  private paint(rgb: Float32Array) {
    const n = this.shape.p.length
    const { rimStart } = this.shape
    const rim = rgb.subarray(rimStart * 3)
    const color = this.color.array as Float32Array
    color.set(rgb, 0)
    color.set(rgb, n * 3)
    color.set(rim, 2 * n * 3)
    color.set(rim, (3 * n - rimStart) * 3)
    this.color.needsUpdate = true
  }

  colorLetters(on: boolean) {
    const { rgb, letters } = this.shape
    if (!letters || on === this.lettersOn) return
    this.lettersOn = on
    this.paint(on ? letters : rgb)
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
    this.geometry.dispose()
  }
}
