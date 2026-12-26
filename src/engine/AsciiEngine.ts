import {
  BufferAttribute,
  BufferGeometry,
  DirectionalLight,
  Euler,
  GLSL3,
  Group,
  HalfFloatType,
  HemisphereLight,
  MathUtils,
  Matrix4,
  Mesh,
  NearestFilter,
  NoColorSpace,
  PerspectiveCamera,
  Quaternion,
  RawShaderMaterial,
  Scene,
  Texture,
  UnsignedByteType,
  Vector2,
  Vector3,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three'
import { fontStack } from '../fonts'
import { FORMAT_SCALE } from '../formats'
import { paintList } from '../paints'
import type { Settings } from '../settings'
import type { Letters, Subject } from '../source/subject'
import { buildAtlas, type GlyphAtlas, type GlyphOptions } from './glyphs'
import { ShadeMaterials } from './material'
import { Pokes, type Poke, type Spot } from './poke'
import { introAt, letterPuffAt, overshoot, puffAt, type Puff } from './puff'
import { CELL_FRAG, FULLSCREEN_VERT, PRINT_FRAG } from './shaders'

const rad = MathUtils.degToRad
const TAU = Math.PI * 2
/** Emptying lets the outline out a little, as with a foil balloon. */
const FLAT_SPREAD = 0.05
const widthOf = (puff: Puff) => puff.size * (1 + FLAT_SPREAD * (1 - puff.air))

/** Looking for artwork under the cursor: this many samples across, this many CSS pixels apart. */
const PICK = 9
const PICK_STEP = 3

const COLOR_MODES = { solid: 0, tone: 1, vertical: 2, source: 3, iridescent: 4 } as const
const OUTLINES = { off: 0, over: 1, only: 2 } as const

export interface Cells {
  cols: number
  rows: number
  chars: string[]
  /** RGBA per cell, bottom row first: glyph index, tone, is outline, coverage */
  cells: Uint8Array
  /** RGBA per cell, bottom row first */
  colors: Uint8Array | null
}

/**
 * How the background is drawn. 'screen' is what you see. The other two leave it out,
 * color and background character both: 'clear' has smooth edges, 'cutout' has every
 * pixel fully on or off.
 */
export type Backing = 'screen' | 'clear' | 'cutout'

export interface PixelRect {
  x: number
  /** From the bottom, as WebGL counts */
  y: number
  width: number
  height: number
}

/** Draws on a grid of its own, for output that isn't the canvas. */
export interface OffScreen {
  cols: number
  rows: number
  /** Width of a character divided by its height */
  cellAspect: number
  settings: Partial<Settings>
}

/** A picture of a fixed shape, with a zoom and position of its own. Sizes are in CSS pixels. */
export interface Shot {
  width: number
  height: number
  zoom: number
  x: number
  y: number
}

/** Where the shot sits in the container, in CSS pixels. */
export interface ShotBox {
  left: number
  top: number
  width: number
  height: number
}

/** Space kept around the shot on screen, in CSS pixels */
const SHOT_ROOM = 18
/** Canvas pixels to spend on showing a shot with its surroundings */
const SHOT_PIXELS = 8e6

export interface EngineStats {
  cols: number
  rows: number
  fps: number
}

const setHex = (v: Vector3, hex: string) => {
  const n = parseInt(hex.slice(1), 16)
  return v.set(((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255)
}

const u = <T>(value: T) => ({ value })

export class AsciiEngine {
  readonly materials = new ShadeMaterials()
  readonly canvas: HTMLCanvasElement
  onStats?: (s: EngineStats) => void
  onPhase?: (phase: number) => void
  onShotBox?: (box: ShotBox | null) => void
  /** What frames are drawn on while playing */
  backing: Backing = 'screen'
  /** Seconds since it started to puff up, for doing that only once. Null follows the loop. */
  intro: number | null = null
  /** Dents come back without wobbling */
  calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches

  private getSettings: () => Settings
  private container: HTMLElement
  private renderer: WebGLRenderer
  private scene = new Scene()
  private camera = new PerspectiveCamera()
  private hemi = new HemisphereLight(0xffffff, 0x666666, 1)
  private key = new DirectionalLight(0xffffff, 1)
  private stage = new Group()
  private orient = new Group()
  private subject: Subject | null = null
  private pokes = new Pokes()
  private pickTarget: WebGLRenderTarget | null = null

  private atlas: GlyphAtlas | null = null
  private atlasKey = ''
  private gbuffer: WebGLRenderTarget | null = null
  private cells: [WebGLRenderTarget, WebGLRenderTarget] | null = null
  private current = 0
  private grid = new Vector2(1, 1)
  private sub = new Vector2(4, 6)

  private quadScene = new Scene()
  private quad: Mesh
  private cellPass: RawShaderMaterial
  private printPass: RawShaderMaterial

  private raf = 0
  private last = 0
  private time = 0
  private shownTick = -1
  private dirty = true
  private _playing = true
  private exporting = false
  private ratioOverride: number | null = null
  private _shot: Shot | null = null
  /** Leaves out the surroundings of the shot, for exports */
  private tight = false
  /** Pixels around the shot, and cells beyond its edge */
  private pad = new Vector2()
  private spare = new Vector2()
  /** How canvas pixels map to CSS pixels in the container */
  private view = { left: 0, top: 0, scale: 1 }
  private maxRatio: number
  private offScreen: OffScreen | null = null
  private frames = 0
  private statsAt = 0
  private resizer: ResizeObserver
  private disposed = false

  constructor(container: HTMLElement, getSettings: () => Settings, maxRatio = 3) {
    this.maxRatio = maxRatio
    this.container = container
    this.getSettings = getSettings
    this.renderer = new WebGLRenderer({ alpha: true, antialias: false, powerPreference: 'high-performance' })
    this.renderer.setClearColor(0x000000, 0)
    this.canvas = this.renderer.domElement
    container.append(this.canvas)

    this.scene.add(this.stage, this.hemi, this.key, this.key.target)
    this.stage.add(this.orient)

    this.cellPass = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: CELL_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tLit: u<Texture | null>(null),
        tGeo: u<Texture | null>(null),
        tAlbedo: u<Texture | null>(null),
        tPrev: u<Texture | null>(null),
        tPrevColor: u<Texture | null>(null),
        tGlyphs: u<Texture | null>(null),
        uSub: u(this.sub),
        uGrid: u(this.grid),
        uSpare: u(this.spare),
        uCellPx: u(new Vector2()),
        uRamp: u(1),
        uEdgeStart: u(0),
        uBackdrop: u(0),
        uBrightness: u(1),
        uContrast: u(1),
        uGamma: u(1),
        uFloor: u(0),
        uLevels: u(0),
        uDither: u(0),
        uDepthFade: u(0),
        uInvert: u(false),
        uShape: u(true),
        uSharpness: u(1),
        uSteady: u(0),
        uShimmer: u(0),
        uSeed: u(0),
        uTrail: u(0),
        uOutline: u(0),
        uThreshold: u(0),
        uColorMode: u(0),
        uInk: u(new Vector3()),
        uInk2: u(new Vector3()),
        uGradient: u(new Vector3()),
        uPaper: u(new Vector3()),
        uSaturation: u(1),
        uShadowFade: u(0),
      },
    })
    this.printPass = new RawShaderMaterial({
      glslVersion: GLSL3,
      vertexShader: FULLSCREEN_VERT,
      fragmentShader: PRINT_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tCell: u<Texture | null>(null),
        tColor: u<Texture | null>(null),
        tAtlas: u<Texture | null>(null),
        uGrid: u(this.grid),
        uCellSize: u(new Vector2()),
        uOrigin: u(new Vector2()),
        uColumns: u(1),
        uPaper: this.cellPass.uniforms.uPaper,
        uPaperAlpha: u(1),
        uHardEdge: u(false),
      },
    })
    const triangle = new BufferGeometry()
    triangle.setAttribute(
      'position',
      new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3),
    )
    this.quad = new Mesh(triangle, this.cellPass)
    this.quad.frustumCulled = false
    this.quadScene.add(this.quad)

    this.resizer = new ResizeObserver(() => this.resize())
    this.resizer.observe(container)
    this.resize()
    this.raf = requestAnimationFrame(this.tick)
  }

  // --- Public controls ---------------------------------------------------------

  setSubject(subject: Subject | null) {
    this.subject?.root.removeFromParent()
    this.subject?.dispose()
    this.subject = subject
    this.pokes.list = []
    if (subject) this.orient.add(subject.root)
    this.invalidate()
  }

  invalidate() {
    this.dirty = true
  }

  /** Pushes a dent in at a point of the canvas, in CSS pixels. Null when there's nothing there. */
  press(x: number, y: number): Poke | null {
    if (!this.getSettings().poke) return null
    const spot = this.pick(x, y)
    return spot && this.pokes.press(spot)
  }

  /** What is on stage at a point of the canvas, or close by. */
  pick(x: number, y: number): Spot | null {
    if (!this.subject || !this.atlas || this.exporting) return null
    // The camera and the subject are still where the last frame left them.
    if (this.dirty) this.draw(this.time, 0, this.backing)
    const { renderer, camera, grid, canvas } = this
    const target = (this.pickTarget ??= new WebGLRenderTarget(PICK, PICK, {
      count: 3,
      type: UnsignedByteType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      colorSpace: NoColorSpace,
    }))

    // Enlarge the few pixels around the point to fill the target.
    const { left, top, scale: ratio } = this.view
    const origin = this.printPass.uniforms.uOrigin.value as Vector2
    const width = grid.x * this.atlas.cellWidth
    const height = grid.y * this.atlas.cellHeight
    const cx = (((x - left) * ratio - origin.x) / width) * 2 - 1
    const cy = ((canvas.height - (y - top) * ratio - origin.y) / height) * 2 - 1
    const sx = width / (PICK * PICK_STEP * ratio)
    const sy = height / (PICK * PICK_STEP * ratio)
    const projection = camera.projectionMatrix.clone()
    camera.projectionMatrix.premultiply(
      new Matrix4().set(sx, 0, 0, -cx * sx, 0, sy, 0, -cy * sy, 0, 0, 1, 0, 0, 0, 0, 1),
    )
    const { uPick } = this.materials.uniforms
    uPick.value = true
    renderer.setRenderTarget(target)
    renderer.clear()
    renderer.render(this.scene, camera)
    uPick.value = false
    camera.projectionMatrix.copy(projection)

    const [letters, places, ways] = [0, 1, 2].map((index) => {
      const pixels = new Uint8Array(PICK * PICK * 4)
      renderer.readRenderTargetPixels(target, 0, 0, PICK, PICK, pixels, undefined, index)
      return pixels
    })
    renderer.setRenderTarget(null)
    let best = -1
    let nearest = Infinity
    for (let i = 0; i < PICK * PICK; i++) {
      const away = Math.hypot((i % PICK) - (PICK - 1) / 2, Math.floor(i / PICK) - (PICK - 1) / 2)
      if (places[i * 4 + 3] && away < nearest) {
        nearest = away
        best = i * 4
      }
    }
    if (best < 0) return null
    const read = (from: Uint8Array) =>
      new Vector3(from[best], from[best + 1], from[best + 2]).divideScalar(255).subScalar(0.5)
    return {
      at: read(places).divideScalar(0.4),
      out: read(ways).normalize(),
      letter: letters[best] + letters[best + 1] * 256,
    }
  }

  get playing() {
    return this._playing
  }

  set playing(on: boolean) {
    this._playing = on
    this.last = 0
  }

  /** Frames everything for a picture of this shape. Null fills the container. */
  set shot(shot: Shot | null) {
    if (this.exporting) return
    this._shot = shot
    this.invalidate()
    this.resize()
  }

  get shot() {
    return this._shot
  }

  /** Stops the clock and all drawing, for when it's scrolled out of view. */
  set asleep(on: boolean) {
    cancelAnimationFrame(this.raf)
    this.last = 0
    if (!on) this.raf = requestAnimationFrame(this.tick)
  }

  get phase() {
    return this.time / this.getSettings().loop
  }

  set phase(p: number) {
    this.time = MathUtils.clamp(p, 0, 0.99999) * this.getSettings().loop
    this.invalidate()
  }

  /** Keeps its place in the loop when that gets longer or shorter. */
  stretch(by: number) {
    this.time *= by
    this.invalidate()
  }

  /** Reads back exactly what is on screen. */
  read(withColors = false): Cells {
    const { x, y } = this.spare
    const cols = this.grid.x - 2 * x
    const rows = this.grid.y - 2 * y
    const target = this.cells![this.current]
    const grab = (index: number) => {
      const buffer = new Uint8Array(cols * rows * 4)
      this.renderer.readRenderTargetPixels(target, x, y, cols, rows, buffer, undefined, index)
      return buffer
    }
    return { cols, rows, chars: this.atlas!.chars, cells: grab(0), colors: withColors ? grab(1) : null }
  }

  /**
   * Steps through one loop, or several, calling back right after each frame is drawn. Live
   * playback stops meanwhile and picks up where it was.
   */
  async exportLoop(
    fps: number,
    onFrame: (index: number, count: number) => void | Promise<void>,
    {
      signal,
      backing = 'screen',
      offScreen = null,
      repeats = 1,
    }: { signal?: AbortSignal; backing?: Backing; offScreen?: OffScreen | null; repeats?: number } = {},
  ) {
    const { loop, trails } = this.getSettings()
    const count = Math.max(1, Math.round(loop * fps))
    const total = count * repeats
    const resumeAt = this.time
    if (this._shot && !offScreen) {
      // Only the shot is needed, and it's a lot less to draw.
      this.tight = true
      this.resize()
    }
    this.exporting = true
    this.offScreen = offScreen
    this.pokes.list = []
    try {
      // Run up to the start so trails from the end of the loop are already there, and
      // characters that stick with what they were have settled. Otherwise the loop has a seam.
      const warmup = Math.min(count, Math.ceil(fps * Math.max(1, trails * 4 + 0.2)))
      for (let i = -warmup; i < total; i++) {
        signal?.throwIfAborted()
        this.draw((((i + count) % count) / count) * loop, 1 / fps, backing)
        if (i >= 0) await onFrame(i, total)
        // Let the page repaint and take clicks.
        if (i % 4 === 0) await new Promise((r) => setTimeout(r))
      }
    } finally {
      this.exporting = false
      this.offScreen = null
      this.time = resumeAt
      this.last = 0
      this.invalidate()
      // The window may have changed size while resizing was on hold.
      this.tight = false
      this.resize()
    }
  }

  /** Draws the current moment and runs fn before the browser can clear the canvas. */
  snapshot<T>(
    fn: (canvas: HTMLCanvasElement) => T,
    backing: Backing = 'screen',
    offScreen: OffScreen | null = null,
  ): T {
    this.offScreen = offScreen
    try {
      this.draw(this.time, 0, backing)
      return fn(this.canvas)
    } finally {
      this.offScreen = null
      this.invalidate()
    }
  }

  /** Pixels per CSS pixel, for exports that need a different size. null follows the screen. */
  set exportRatio(ratio: number | null) {
    this.ratioOverride = ratio
    this.resize()
  }

  private get ratio() {
    return this.ratioOverride ?? (this._shot ? FORMAT_SCALE : Math.min(window.devicePixelRatio || 1, this.maxRatio))
  }

  /** The part of the canvas that is the picture: all of it, or the shot. */
  get picture(): PixelRect {
    const { x, y } = this.pad
    return { x, y, width: this.canvas.width - 2 * x, height: this.canvas.height - 2 * y }
  }

  /** Where a block of cells sits on the canvas. Rows count from the top. */
  rectOf(crop: { x0: number; x1: number; y0: number; y1: number }): PixelRect {
    const { cellWidth: cw, cellHeight: ch } = this.atlas!
    const origin = this.printPass.uniforms.uOrigin.value as Vector2
    return {
      x: origin.x + (this.spare.x + crop.x0) * cw,
      y: origin.y + (this.grid.y - this.spare.y - 1 - crop.y1) * ch,
      width: (crop.x1 - crop.x0 + 1) * cw,
      height: (crop.y1 - crop.y0 + 1) * ch,
    }
  }

  /** The characters as they're drawn, for exports that print the frames themselves. */
  get sheet() {
    const { cellWidth, cellHeight, columns, atlas } = this.atlas!
    const canvas = atlas.image as HTMLCanvasElement
    const { width, height } = canvas
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, width, height)
    const ink = Uint8Array.from({ length: width * height }, (_, i) => data[i * 4 + 3])
    return { ink, width, columns, cellWidth, cellHeight }
  }

  /** `release` hands the graphics memory back at once. Browsers only allow about 16 users of it per page. */
  dispose({ release = false } = {}) {
    this.disposed = true
    cancelAnimationFrame(this.raf)
    this.resizer.disconnect()
    this.setSubject(null)
    this.materials.dispose()
    this.atlas?.dispose()
    this.gbuffer?.dispose()
    this.pickTarget?.dispose()
    this.cells?.forEach((t) => t.dispose())
    this.quad.geometry.dispose()
    this.cellPass.dispose()
    this.printPass.dispose()
    this.renderer.dispose()
    if (release) this.renderer.forceContextLoss()
    this.canvas.remove()
  }

  // --- Frame loop --------------------------------------------------------------

  private tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick)
    if (this.exporting || document.hidden) {
      this.last = 0
      return
    }
    const s = this.getSettings()
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0
    this.last = now
    if (this.time >= s.loop) this.time %= s.loop
    const poking = this.pokes.list.length > 0
    if (poking) {
      this.pokes.step(dt, this.calm)
      this.dirty = true
    }

    if (this._playing) {
      this.time = (this.time + dt) % s.loop
      if (this.intro !== null) this.intro += dt
      // Animate in whole steps of the chosen frame rate; low values look hand-cranked.
      const step = Math.floor(this.time * s.fps)
      if (step !== this.shownTick || this.dirty) {
        const steps = step === this.shownTick ? 0 : 1
        this.shownTick = step
        // Dents move smoothly even when the rest is hand-cranked.
        this.draw(step / s.fps, steps / s.fps || (poking ? dt : 0), this.backing)
        if (steps) this.frames++
      }
      this.onPhase?.(this.time / s.loop)
    } else if (this.dirty) {
      this.draw(this.time, 0, this.backing)
      this.onPhase?.(this.time / s.loop)
    }

    if (now - this.statsAt > 500) {
      const fps = this.statsAt ? (this.frames * 1000) / (now - this.statsAt) : 0
      this.frames = 0
      this.statsAt = now
      this.onStats?.({
        cols: this.grid.x - 2 * this.spare.x,
        rows: this.grid.y - 2 * this.spare.y,
        fps: Math.round(fps),
      })
    }
  }

  private resize() {
    if (this.exporting) return
    const { clientWidth, clientHeight } = this.container
    let w = Math.max(1, Math.floor(clientWidth * this.ratio))
    let h = Math.max(1, Math.floor(clientHeight * this.ratio))
    if (this._shot) {
      ;[w, h] = this.placeShot(this._shot, clientWidth, clientHeight)
    } else {
      // Set here because without it the canvas stretches its container, which enlarges the canvas, and so on.
      Object.assign(this.canvas.style, { position: '', left: '', top: '', width: '100%', height: '100%' })
      this.pad.set(0, 0)
      this.view = { left: 0, top: 0, scale: w / Math.max(1, clientWidth) }
      this.onShotBox?.(null)
    }
    if (this.canvas.width === w && this.canvas.height === h) return
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(w, h, false)
    // Setting the size clears the canvas, so redraw before the browser paints.
    this.dirty = true
    if (this.subject) this.draw(this.time, 0, this.backing)
  }

  /**
   * Fits the shot in the container and works out the canvas size. The canvas has the pixels
   * of the finished picture and is only shown smaller, so what you see is what's exported.
   */
  private placeShot(shot: Shot, across: number, down: number): [width: number, height: number] {
    const width = shot.width * this.ratio
    const height = shot.height * this.ratio
    const scale = Math.max(width / Math.max(40, across - 2 * SHOT_ROOM), height / Math.max(40, down - 2 * SHOT_ROOM))
    this.pad.set(0, 0)
    if (!this.tight && this.ratioOverride === null) {
      const y = Math.max(0, Math.ceil((down * scale - height) / 2))
      const x = Math.max(0, Math.ceil((across * scale - width) / 2))
      const most = SHOT_PIXELS / (height + 2 * y)
      this.pad.set(Math.max(0, Math.min(x, Math.floor((most - width) / 2))), y)
    }
    const w = width + 2 * this.pad.x
    const h = height + 2 * this.pad.y
    const left = (across - w / scale) / 2
    const top = (down - h / scale) / 2
    Object.assign(this.canvas.style, {
      position: 'absolute',
      left: `${left}px`,
      top: `${top}px`,
      width: `${w / scale}px`,
      height: `${h / scale}px`,
    })
    this.view = { left, top, scale }
    this.onShotBox?.({
      left: left + this.pad.x / scale,
      top: top + this.pad.y / scale,
      width: width / scale,
      height: height / scale,
    })
    return [w, h]
  }

  private syncAtlas(s: Settings) {
    const o: GlyphOptions = {
      charset: s.charset,
      sortByInk: s.sortByInk,
      edgeChars: s.edgeChars,
      backdrop: s.backdrop,
      family: fontStack(s.font),
      weight: s.fontWeight,
      size: Math.max(3, Math.round(s.fontSize * this.ratio)),
      letterSpacing: s.letterSpacing,
      lineHeight: s.lineHeight,
    }
    const key = JSON.stringify(o)
    if (key !== this.atlasKey) {
      this.atlasKey = key
      this.atlas?.dispose()
      this.atlas = buildAtlas(o)
      // The first build may have used a fallback; redo it once the web font arrives.
      const spec = `${o.weight} ${o.size}px ${o.family}`
      const sample = o.charset + o.edgeChars + o.backdrop
      if (!document.fonts.check(spec, sample)) {
        document.fonts.load(spec, sample).then(
          () => {
            if (this.disposed || this.atlasKey !== key) return
            this.atlasKey = ''
            this.invalidate()
          },
          () => {},
        )
      }
    }
    return this.atlas!
  }

  private syncTargets(atlas: GlyphAtlas) {
    const { cellWidth, cellHeight } = atlas
    let { cols, rows } = this.offScreen ?? { cols: 0, rows: 0 }
    this.spare.set(0, 0)
    if (!this.offScreen) {
      const { width, height } = this.picture
      cols = Math.max(1, Math.floor(width / cellWidth))
      rows = Math.max(1, Math.floor(height / cellHeight))
      const inset = new Vector2(Math.floor((width - cols * cellWidth) / 2), Math.floor((height - rows * cellHeight) / 2))
      if (this._shot) {
        // Carry on past the edge, so artwork that's cropped runs right up to it.
        this.spare.set(
          Math.ceil((this.pad.x + inset.x + 1) / cellWidth),
          Math.ceil((this.pad.y + inset.y + 1) / cellHeight),
        )
        cols += 2 * this.spare.x
        rows += 2 * this.spare.y
      }
      const origin = this.printPass.uniforms.uOrigin.value as Vector2
      origin.set(cellWidth, cellHeight).multiply(this.spare).negate().add(inset).add(this.pad)
    }
    if (this.cells && this.grid.x === cols && this.grid.y === rows) return
    this.grid.set(cols, rows)
    // Tiny type means a lot of cells: take fewer samples in each.
    if (cols * rows > 60_000) this.sub.set(2, 3)
    else this.sub.set(4, 6)

    this.gbuffer?.dispose()
    this.gbuffer = new WebGLRenderTarget(cols * this.sub.x, rows * this.sub.y, {
      count: 3,
      samples: 4,
      type: HalfFloatType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      colorSpace: NoColorSpace,
    })
    this.cells?.forEach((t) => t.dispose())
    const make = () =>
      new WebGLRenderTarget(cols, rows, {
        count: 2,
        depthBuffer: false,
        type: UnsignedByteType,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        colorSpace: NoColorSpace,
      })
    this.cells = [make(), make()]
  }

  private draw(time: number, dt: number, backing: Backing) {
    const { offScreen } = this
    const shot = offScreen ? null : this._shot
    let s = offScreen ? { ...this.getSettings(), ...offScreen.settings } : this.getSettings()
    if (shot) s = { ...s, zoom: shot.zoom, panX: shot.x, panY: shot.y }
    this.dirty = false
    const atlas = this.syncAtlas(s)
    this.syncTargets(atlas)
    const phase = (time / s.loop) % 1
    const { cellWidth: cw, cellHeight: ch } = atlas
    const { x: cols, y: rows } = this.grid

    this.pose(s, phase, time)
    if (shot) {
      this.frame(s, phase, shot.width / shot.height)
      // The camera is aimed at the shot. Widen its view to the spare cells around it.
      const { width, height } = this.picture
      this.camera.projectionMatrix.premultiply(
        new Matrix4().makeScale(width / (cols * cw), height / (rows * ch), 1),
      )
    } else {
      this.frame(s, phase, (cols / rows) * (offScreen?.cellAspect ?? cw / ch))
    }

    const { renderer } = this
    renderer.setRenderTarget(this.gbuffer)
    renderer.clear()
    if (this.subject) renderer.render(this.scene, this.camera)

    const [lit, geo, albedo] = this.gbuffer!.textures
    const prev = this.cells![this.current]
    this.current ^= 1
    const next = this.cells![this.current]
    const c = this.cellPass.uniforms
    c.tLit.value = lit
    c.tGeo.value = geo
    c.tAlbedo.value = albedo
    c.tPrev.value = prev.textures[0]
    c.tPrevColor.value = prev.textures[1]
    c.tGlyphs.value = atlas.data
    c.uCellPx.value.set(cw, ch)
    c.uRamp.value = atlas.rampLength
    c.uEdgeStart.value = atlas.edgeStart
    c.uBackdrop.value = backing === 'screen' ? atlas.backdropIndex : 0
    c.uBrightness.value = s.brightness
    c.uContrast.value = s.contrast
    c.uGamma.value = s.gamma
    c.uFloor.value = s.floor
    c.uLevels.value = s.levels
    c.uDither.value = s.dither
    c.uDepthFade.value = s.depthFade
    c.uInvert.value = s.invert
    c.uShape.value = s.match === 'shape'
    c.uSharpness.value = s.sharpness
    c.uSteady.value = s.steady
    c.uShimmer.value = s.shimmer
    c.uSeed.value = Math.floor(phase * s.loop * 10) % 997
    c.uTrail.value = s.trails > 0 && dt > 0 ? Math.exp(-dt / s.trails) : 0
    c.uOutline.value = OUTLINES[s.outline]
    c.uThreshold.value = s.outlineThreshold
    c.uColorMode.value = COLOR_MODES[s.colorMode]
    setHex(c.uInk.value, s.ink)
    setHex(c.uInk2.value, s.ink2)
    if (s.colorMode === 'vertical') {
      this.aimGradient(s, offScreen ? offScreen.cellAspect * ch : cw, ch, c.uGradient.value as Vector3)
    }
    setHex(c.uPaper.value, s.paper)
    c.uSaturation.value = s.saturation
    c.uShadowFade.value = s.shadowFade
    this.quad.material = this.cellPass
    renderer.setRenderTarget(next)
    renderer.render(this.quadScene, this.camera)
    if (offScreen) return

    const p = this.printPass.uniforms
    p.tCell.value = next.textures[0]
    p.tColor.value = next.textures[1]
    p.tAtlas.value = atlas.atlas
    p.uCellSize.value.set(cw, ch)
    p.uColumns.value = atlas.columns
    p.uPaperAlpha.value = backing === 'screen' ? 1 : 0
    p.uHardEdge.value = backing === 'cutout'
    this.quad.material = this.printPass
    renderer.setRenderTarget(null)
    renderer.render(this.quadScene, this.camera)
  }

  /** Everything here repeats exactly once per loop, so exports join up seamlessly. */
  private pose(s: Settings, phase: number, time: number) {
    const { stage, orient, subject } = this
    const a = phase * TAU
    const dir = s.reverse ? -1 : 1
    const turn = a * s.turns * dir
    stage.rotation.set(0, 0, 0)
    if (s.motion === 'spin') stage.rotation.y = turn
    else if (s.motion === 'swing') stage.rotation.y = Math.sin(turn) * rad(s.swingAngle)
    else if (s.motion === 'tumble') stage.rotation.set(turn, turn, 0)
    stage.position.set(0, Math.sin(a * 2) * s.bob * 0.25, 0)
    const breath = 1 + Math.sin(a * 2) * s.breathe * 0.6
    const letters = subject?.letters ?? null
    const apart = letters?.apart ?? false
    const puff = this.intro === null ? puffAt(s, time) : introAt(s, this.intro)
    if (subject?.kind === 'flat') {
      stage.visible = apart || puff.size > 0.01
      const width = Math.max(0.01, widthOf(puff))
      if (apart) stage.scale.set(1, 1, breath)
      else stage.scale.set(width, width, Math.max(0.02, breath * puff.air) * Math.max(0.01, puff.size))
    } else {
      // Solid things can't go flat, so they grow from nothing instead.
      const size = puff.size * puff.air
      stage.visible = size > 0.01
      stage.scale.setScalar((1 + (breath - 1) * 0.4) * Math.max(0.01, size))
    }

    for (const { at, out, depth } of apart ? [] : this.pokes.list) {
      // The whole thing gives way a little too, turning if it's hit off center.
      const turn = new Vector3().crossVectors(out, at)
      const angle = turn.length() * 0.36 * depth * s.squish
      if (angle) stage.quaternion.multiply(new Quaternion().setFromAxisAngle(turn.normalize(), angle))
      stage.position.addScaledVector(out.clone().applyQuaternion(stage.quaternion), -0.12 * depth * s.squish)
    }

    const turned = subject?.kind === 'solid'
    orient.rotation.set(turned ? rad(s.rotX) : 0, turned ? rad(s.rotY) : 0, turned ? rad(s.rotZ) : 0)

    if (subject?.setClip && subject.clips.length) {
      const clip = subject.clips[s.clip]
      if (clip && clip.duration > 0) {
        // Fit a whole number of repeats into the loop.
        const repeats = Math.max(1, Math.round((s.loop * s.clipSpeed) / clip.duration))
        subject.setClip(s.clip, ((phase * repeats) % 1) * clip.duration)
      } else {
        subject.setClip(-1, time)
      }
    }

    stage.updateMatrixWorld(true)
    const m = this.materials.uniforms
    m.uSubject.value.copy(stage.matrixWorld)
    m.uSubjectInv.value.copy(stage.matrixWorld).invert()
    m.uTwist.value = rad(s.twist) * Math.sin(a)
    m.uTwistUpright.value = subject ? subject.half.y > subject.half.x * 0.8 : false
    m.uWave.value.set(s.wave * 0.3, s.waveCount, a * 2 * dir)
    // From fine crumple at 0 to a few broad lumps at 1.
    m.uNoise.value.set(
      subject?.kind === 'flat' ? s.noise + (apart ? 0 : puff.crinkle * 0.6) : 0,
      14 * 0.1 ** (s.noise > 0 ? s.noiseSize : 0.3),
    )
    m.uBurst.value = puff.burst
    m.uShards.value = apart ? MathUtils.clamp(3 / letters!.size, 3.4, 24) : 3.4
    m.uLetterMode.value = letters ? (apart ? 2 : 1) : 0
    m.tLetters.value = letters?.pose ?? null
    if (letters) this.poseLetters(letters, s, phase, time)
    this.posePokes(s)
    const paints = paintList(s.paints)
    paints.forEach((hex, i) => m.uPaints.value[i].set(hex))
    m.uPaintCount.value = paints.length
    m.uTextureMix.value = subject?.mono ? 0 : s.textureMix
    m.uStripes.value = subject?.plain ?? false
    m.uRim.value = s.rim
    m.uGloss.value = s.gloss
    this.materials.setFlat(s.faceted)
  }

  /** Writes where every letter is and how full, for the shader to pick up. */
  private poseLetters({ list, size, apart, pose }: Letters, s: Settings, phase: number, time: number) {
    const data = pose.image.data as Float32Array
    const row = list.length * 4
    const sway = s.letterBob * size
    list.forEach((l, i) => {
      const at = i * 4
      data.set([l.x, l.y, l.size, l.paint], at)
      if (!apart) return
      const puff = letterPuffAt(s, time, this.intro, list.length > 1 ? i / (list.length - 1) : 0)
      const height = puff.size && Math.max(0.02, puff.air) * puff.size
      data.set([widthOf(puff), height, puff.crinkle * 0.6, puff.burst], at + row)

      // Everyone floats to their own beat, always a whole number of times per loop.
      const beat = TAU * phase * (Math.max(1, Math.round(s.loop / 3)) + (i % 2)) + i * 2.4
      const full = MathUtils.clamp(puff.air, 0, 1)
      const move = new Vector3(Math.cos(beat) * 0.07, Math.sin(beat) * 0.2, Math.sin(beat + 1.3) * 0.22)
      const lean = new Vector3(Math.cos(beat + 0.5) * 0.18, Math.sin(beat + 2) * 0.28, Math.cos(beat + 1) * 0.16)
      move.multiplyScalar(sway * full)
      lean.multiplyScalar(s.letterBob * full)
      for (const p of this.pokes.list) {
        if (p.letter !== i) continue
        const hit = p.at.clone().sub(new Vector3(l.x, l.y, 0))
        move.addScaledVector(p.out, -0.3 * size * p.depth * s.squish)
        lean.addScaledVector(hit.crossVectors(p.out, hit), (1.1 * p.depth * s.squish) / l.size)
      }
      data.set([move.x, move.y, move.z, 0], at + row * 2)
      data.set([lean.x, lean.y, lean.z, 0], at + row * 3)
    })
    pose.needsUpdate = true
  }

  private posePokes(s: Settings) {
    const { uPokes, uPokeWays, uPokeSizes } = this.materials.uniforms
    const { subject } = this
    // About as wide as a fingertip on a balloon: relative to one letter, or to the whole thing.
    const grain = subject?.letters?.size ?? Math.min(subject?.half.x ?? 1, subject?.half.y ?? 1)
    const wide = MathUtils.clamp(0.44 * grain, 0.06, 0.4)
    uPokes.value.forEach((v, i) => {
      const p = this.pokes.list[i]
      if (!p) return v.set(0, 0, 0, 0)
      // Front and back of flat artwork are close together, and only one of them should give way.
      const deep =
        subject?.kind === 'flat' && Math.abs(p.out.z) > 0.5 ? Math.max(0.04, Math.abs(p.at.z) * 0.8) : wide * 0.8
      v.set(p.at.x, p.at.y, p.at.z, p.depth)
      uPokeWays.value[i].set(p.out.x, p.out.y, p.out.z, subject?.letters?.apart ? p.letter : -1)
      uPokeSizes.value[i].set(wide, deep, Math.min(deep, wide) * 1.15 * s.squish)
    })
  }

  private halfSize = new Vector3()
  private orientMatrix = new Matrix4()

  /** Room the subject needs through its whole motion, not just at rest. */
  private extent(s: Settings) {
    const half = this.halfSize.copy(this.subject?.half ?? this.halfSize.set(1, 1, 1))
    if (this.subject?.kind === 'solid') {
      const e = this.orientMatrix.makeRotationFromEuler(
        new Euler(rad(s.rotX), rad(s.rotY), rad(s.rotZ)),
      ).elements
      half.set(
        Math.abs(e[0]) * half.x + Math.abs(e[4]) * half.y + Math.abs(e[8]) * half.z,
        Math.abs(e[1]) * half.x + Math.abs(e[5]) * half.y + Math.abs(e[9]) * half.z,
        Math.abs(e[2]) * half.x + Math.abs(e[6]) * half.y + Math.abs(e[10]) * half.z,
      )
    }

    // Bending and breathing reach past the resting shape.
    if (s.twist > 0) {
      const upright = half.y > half.x * 0.8
      const turned = Math.hypot(upright ? half.x : half.y, half.z)
      if (upright) half.x = turned
      else half.y = turned
      half.z = turned
    }
    half.y += s.wave * 0.105 + s.bob * 0.25
    half.z = half.z * (1 + s.breathe * 0.6) + s.wave * 0.3

    const { letters } = this.subject ?? {}
    if (letters?.apart) {
      const sway = s.letterBob * letters.size
      half.x += sway * 0.15
      half.y += sway * 0.3
      half.z += sway * 0.4
    }

    if (s.puff !== 'off' || this.intro !== null) {
      const over = 1 + overshoot(s)
      if (this.subject?.kind === 'solid') half.multiplyScalar(over)
      else half.set(half.x * (1 + FLAT_SPREAD), half.y * (1 + FLAT_SPREAD), half.z * over)
    }

    const all = half.length()
    const across = s.motion === 'tumble' ? all : Math.hypot(half.x, half.z)
    const upright = s.motion === 'tumble' ? all : half.y
    const el = rad(MathUtils.clamp(s.camEl, -89.5, 89.5))
    const tall = upright * Math.cos(el) + across * Math.abs(Math.sin(el))
    const near = s.motion === 'still' ? half.z : across * 0.5
    return { all, across, el, high: tall / Math.tan(rad(s.fov) / 2) + near }
  }

  /**
   * The CSS size the artwork would take up without the empty space beside or above it,
   * at the scale it has now. Drawn at this size, the camera frames it tightly.
   */
  get snugSize(): { width: number; height: number } {
    const s = this.getSettings()
    const { clientWidth: width, clientHeight: height } = this.container
    // Someone who has zoomed or moved it wants this exact crop.
    if (!this.subject || s.zoom !== 1 || s.panX || s.panY) return { width, height }
    const { across, high } = this.extent(s)
    const tan = Math.tan(rad(s.fov) / 2)
    const wide = across / Math.sin(Math.atan((tan * width) / height))
    const snug = (height * high) / Math.max(wide, high)
    const aspect = Math.tan(Math.asin(Math.min(0.97, across / high))) / tan
    return { width: Math.round(snug * aspect), height: Math.round(snug) }
  }

  /** Zoom and position that fit the artwork between these margins of the shot, given as shares of it. */
  fitShot({ top, right, bottom, left }: { top: number; right: number; bottom: number; left: number }) {
    const s = this.getSettings()
    const { width, height } = this._shot!
    const { across, high } = this.extent(s)
    const wide = across / Math.sin(Math.atan((Math.tan(rad(s.fov) / 2) * width) / height))
    // At a zoom of 1 the larger of the two just fills the shot.
    const most = Math.max(wide, high)
    return {
      zoom: Math.min(((1 - left - right) * most) / wide, ((1 - top - bottom) * most) / high),
      x: left - right,
      y: bottom - top,
    }
  }

  /**
   * Runs the gradient across the artwork at the chosen angle on screen. It's fitted to the
   * furthest the artwork reaches in a loop, so the colors hold still while it moves.
   */
  private aimGradient(s: Settings, cellWidth: number, cellHeight: number, out: Vector3) {
    const { camera, halfSize: half } = this
    const width = this.grid.x * cellWidth
    const height = this.grid.y * cellHeight
    const x = Math.sin(rad(s.gradientAngle))
    const y = Math.cos(rad(s.gradientAngle))

    // The same direction in the scene, then as the artwork sees it while it turns.
    const along = new Vector3(x, y, 0).transformDirection(camera.matrixWorld)
    let reach = 0
    const steps = s.motion === 'still' ? 1 : 16
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * TAU
      const turn =
        s.motion === 'tumble' ? new Euler(a, a, 0)
        : new Euler(0, s.motion === 'spin' ? a : s.motion === 'swing' ? Math.sin(a) * rad(s.swingAngle) : 0, 0)
      const d = along.clone().applyQuaternion(new Quaternion().setFromEuler(turn).invert()).multiply(half)
      // Words fill their box right into the corners. Most other things are rounder.
      reach = Math.max(reach, s.source === 'text' ? Math.abs(d.x) + Math.abs(d.y) + Math.abs(d.z) : d.length())
    }
    const pixels = (reach * camera.projectionMatrix.elements[5] * height) / 2 / camera.position.length()
    const center = new Vector3().project(camera)
    const span = Math.max(1, 2 * pixels)
    out.set(
      (x * cellWidth) / span,
      (y * cellHeight) / span,
      0.5 - (x * (center.x + 1) * width + y * (center.y + 1) * height) / 2 / span,
    )
  }

  private frame(s: Settings, phase: number, aspect: number) {
    const { camera } = this
    const { all, across, el, high } = this.extent(s)
    const fovH = 2 * Math.atan(Math.tan(rad(s.fov) / 2) * aspect)
    const distance = Math.max(across / Math.sin(fovH / 2), high) * 1.06

    const az = rad(s.camAz)
    camera.fov = s.fov
    camera.aspect = aspect
    camera.zoom = s.zoom
    camera.near = Math.max(0.01, distance - all * 2.5)
    camera.far = distance + all * 3
    camera.position.set(
      Math.sin(az) * Math.cos(el) * distance,
      Math.sin(el) * distance,
      Math.cos(az) * Math.cos(el) * distance,
    )
    camera.up.set(0, 1, 0)
    camera.lookAt(0, 0, 0)
    camera.rotateZ(rad(s.camRoll))
    camera.updateProjectionMatrix()
    // Pan by sliding the picture, which leaves the perspective alone.
    camera.projectionMatrix.elements[8] -= s.panX
    camera.projectionMatrix.elements[9] -= s.panY
    camera.updateMatrixWorld(true)
    this.materials.uniforms.uDepthRange.value.set(distance - all, distance + all)

    const lightAz = rad(s.lightAz) + (s.lightOrbit ? phase * TAU * (s.reverse ? -1 : 1) : 0)
    const lightEl = rad(s.lightEl)
    this.key.position.set(
      Math.sin(lightAz) * Math.cos(lightEl),
      Math.sin(lightEl),
      Math.cos(lightAz) * Math.cos(lightEl),
    )
    if (s.lightLocked) this.key.position.applyQuaternion(camera.quaternion)
    // Lambert divides by π, so undo that to keep the sliders in a 0..1-ish range.
    this.key.intensity = s.key * Math.PI
    this.hemi.intensity = s.ambient * Math.PI
  }
}
