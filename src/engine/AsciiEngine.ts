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
import type { Settings } from '../settings'
import type { Subject } from '../source/subject'
import { buildAtlas, type GlyphAtlas, type GlyphOptions } from './glyphs'
import { ShadeMaterials } from './material'
import { introAt, overshoot, puffAt } from './puff'
import { CELL_FRAG, FULLSCREEN_VERT, PRINT_FRAG } from './shaders'

const rad = MathUtils.degToRad
const TAU = Math.PI * 2
const FLAT_SPREAD = 0.05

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
 * colour and background character both: 'clear' has smooth edges, 'cutout' has every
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
  /** What frames are drawn on while playing */
  backing: Backing = 'screen'
  /** Seconds since it started to puff up, for doing that only once. Null follows the loop. */
  intro: number | null = null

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
    if (subject) this.orient.add(subject.root)
    this.invalidate()
  }

  invalidate() {
    this.dirty = true
  }

  get playing() {
    return this._playing
  }

  set playing(on: boolean) {
    this._playing = on
    this.last = 0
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

  /** Reads back exactly what is on screen. */
  read(withColors = false): Cells {
    const { x: cols, y: rows } = this.grid
    const target = this.cells![this.current]
    const grab = (index: number) => {
      const buffer = new Uint8Array(cols * rows * 4)
      this.renderer.readRenderTargetPixels(target, 0, 0, cols, rows, buffer, undefined, index)
      return buffer
    }
    return { cols, rows, chars: this.atlas!.chars, cells: grab(0), colors: withColors ? grab(1) : null }
  }

  /**
   * Steps through one loop, calling back right after each frame is drawn. Live
   * playback stops meanwhile and picks up where it was.
   */
  async exportLoop(
    fps: number,
    onFrame: (index: number, count: number) => void | Promise<void>,
    {
      signal,
      backing = 'screen',
      offScreen = null,
    }: { signal?: AbortSignal; backing?: Backing; offScreen?: OffScreen | null } = {},
  ) {
    const { loop, trails } = this.getSettings()
    const count = Math.max(1, Math.round(loop * fps))
    const resumeAt = this.time
    this.exporting = true
    this.offScreen = offScreen
    try {
      // Run up to the start so trails from the end of the loop are already there.
      const warmup = Math.min(count, Math.ceil(fps * (trails > 0 ? trails * 4 + 0.2 : 0.2)))
      for (let i = -warmup; i < count; i++) {
        signal?.throwIfAborted()
        this.draw((((i + count) % count) / count) * loop, 1 / fps, backing)
        if (i >= 0) await onFrame(i, count)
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
    return this.ratioOverride ?? Math.min(window.devicePixelRatio || 1, this.maxRatio)
  }

  /** Where a block of cells sits on the canvas. Rows count from the top. */
  rectOf(crop: { x0: number; x1: number; y0: number; y1: number }): PixelRect {
    const { cellWidth: cw, cellHeight: ch } = this.atlas!
    const origin = this.printPass.uniforms.uOrigin.value as Vector2
    return {
      x: origin.x + crop.x0 * cw,
      y: origin.y + (this.grid.y - 1 - crop.y1) * ch,
      width: (crop.x1 - crop.x0 + 1) * cw,
      height: (crop.y1 - crop.y0 + 1) * ch,
    }
  }

  /** RGBA straight off the canvas, bottom row first. Only valid right after a draw. */
  readPixels({ x, y, width, height }: PixelRect) {
    const gl = this.renderer.getContext()
    const out = new Uint8Array(width * height * 4)
    gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, out)
    return out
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

    if (this._playing) {
      this.time = (this.time + dt) % s.loop
      if (this.intro !== null) this.intro += dt
      // Animate in whole steps of the chosen frame rate; low values look hand-cranked.
      const step = Math.floor(this.time * s.fps)
      if (step !== this.shownTick || this.dirty) {
        const steps = step === this.shownTick ? 0 : 1
        this.shownTick = step
        this.draw(step / s.fps, steps / s.fps, this.backing)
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
      this.onStats?.({ cols: this.grid.x, rows: this.grid.y, fps: Math.round(fps) })
    }
  }

  private resize() {
    const { clientWidth, clientHeight } = this.container
    const w = Math.max(1, Math.floor(clientWidth * this.ratio))
    const h = Math.max(1, Math.floor(clientHeight * this.ratio))
    if (this.canvas.width === w && this.canvas.height === h) return
    if (this.exporting) return
    this.renderer.setPixelRatio(1)
    this.renderer.setSize(w, h, false)
    // Setting the size clears the canvas, so redraw before the browser paints.
    this.dirty = true
    if (this.subject) this.draw(this.time, 0, this.backing)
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
    const cols = this.offScreen?.cols ?? Math.max(1, Math.floor(this.canvas.width / atlas.cellWidth))
    const rows = this.offScreen?.rows ?? Math.max(1, Math.floor(this.canvas.height / atlas.cellHeight))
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
    const s = offScreen ? { ...this.getSettings(), ...offScreen.settings } : this.getSettings()
    this.dirty = false
    const atlas = this.syncAtlas(s)
    this.syncTargets(atlas)
    const phase = (time / s.loop) % 1
    const { cellWidth: cw, cellHeight: ch } = atlas
    const { x: cols, y: rows } = this.grid

    this.pose(s, phase, time)
    this.frame(s, phase, (cols / rows) * (offScreen?.cellAspect ?? cw / ch))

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
    p.uOrigin.value.set(
      Math.floor((this.canvas.width - cols * cw) / 2),
      Math.floor((this.canvas.height - rows * ch) / 2),
    )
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
    const puff = this.intro === null ? puffAt(s, time) : introAt(s, this.intro)
    if (subject?.kind === 'flat') {
      stage.visible = puff.size > 0.01
      // Filling up pulls the outline in a little, as it does with a foil balloon.
      const width = Math.max(0.01, puff.size) * (1 + FLAT_SPREAD * (1 - puff.air))
      stage.scale.set(width, width, Math.max(0.02, breath * puff.air) * Math.max(0.01, puff.size))
    } else {
      // Solid things can't go flat, so they grow from nothing instead.
      const size = puff.size * puff.air
      stage.visible = size > 0.01
      stage.scale.setScalar((1 + (breath - 1) * 0.4) * Math.max(0.01, size))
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
      subject?.kind === 'flat' ? s.noise + puff.crinkle * 0.6 : 0,
      14 * 0.1 ** (s.noise > 0 ? s.noiseSize : 0.3),
    )
    m.uBurst.value = puff.burst
    m.uTextureMix.value = subject?.mono ? 0 : s.textureMix
    subject?.colorLetters?.(s.colorMode === 'source')
    m.uStripes.value = subject?.plain ?? false
    m.uRim.value = s.rim
    m.uGloss.value = s.gloss
    this.materials.setFlat(s.faceted)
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
