import { AsciiEngine } from '../engine/AsciiEngine'
import { SLOP, type Poke } from '../engine/poke'
import { stillPhase } from '../engine/puff'
import type { Settings } from '../settings'
import { inflateOptions, makeModel, makeRaster, type Assets } from '../source/build'
import { inflate, type InflateOptions, type InflatedShape, type Raster } from '../source/inflate'
import type { InflateReply } from '../source/inflate.worker'
import InflateWorker from '../source/inflate.worker.ts?worker&inline'
import { InflatedSubject } from '../source/subject'

export interface Piece {
  settings: Settings
  /** CSS size it was designed at. Characters scale along when it's shown larger or smaller. */
  size: [width: number, height: number]
  background: boolean
  react: Settings['embedReact']
  /** Puff up once, the first time it's seen */
  intro: boolean
  assets: Assets
}

/** Degrees it turns when the cursor is at the edge of the window, on top of its own motion. */
const FOLLOW = { az: 22, el: 15 }

/** Plays one piece inside an element. This is all that runs on other people's pages. */
export class Player {
  private host: HTMLElement
  private piece: Piece
  private engine: AsciiEngine
  private view: Settings
  private scale = 1
  /** Where it's turned to, and where it's heading, in degrees */
  private turn = { az: 0, el: 0 }
  private goal = { az: 0, el: 0 }
  private easing = 0
  private build = 0
  private seen = false
  private calm = window.matchMedia('(prefers-reduced-motion: reduce)').matches
  private cleanup = new AbortController()
  private sizes: ResizeObserver
  private sight: IntersectionObserver

  /** Resolves with the first picture, or rejects if there won't be one. */
  readonly ready: Promise<void>

  constructor(host: HTMLElement, piece: Piece) {
    this.host = host
    this.piece = piece
    this.view = piece.settings
    // Created before the engine's own observer, so the scale is right when that one draws.
    this.sizes = new ResizeObserver(() => this.measure())
    this.sizes.observe(host)
    this.measure()

    this.engine = new AsciiEngine(host, () => this.view, 2)
    this.engine.backing = piece.background ? 'screen' : 'clear'
    this.engine.playing = false
    if (this.calm) this.engine.phase = stillPhase(piece.settings)
    else if (piece.intro) this.engine.intro = 0

    this.ready = this.load()
    this.sight = new IntersectionObserver((e) => this.look(e[e.length - 1]), { threshold: [0, 0.3] })
    void this.ready.then(
      () => this.sight.observe(host),
      () => {},
    )
    if (!this.calm) this.listen()
  }

  /** Shows different words, if this piece is made of words. */
  setText(text: string) {
    if (this.piece.settings.source !== 'text' || text === this.piece.settings.text) return Promise.resolve()
    this.piece = { ...this.piece, settings: { ...this.piece.settings, text } }
    this.refresh()
    return this.load()
  }

  /** Puffs up again from flat. */
  replay() {
    if (this.calm) return
    this.engine.phase = 0
    this.engine.intro = 0
  }

  dispose() {
    this.build++
    this.cleanup.abort()
    cancelAnimationFrame(this.easing)
    this.sizes.disconnect()
    this.sight.disconnect()
    this.engine.dispose({ release: true })
  }

  private async load() {
    const build = ++this.build
    const { settings: s, assets } = this.piece
    const { materials } = this.engine
    if (s.source === 'model') {
      const subject = await makeModel(s, assets, materials)
      if (build === this.build) this.engine.setSubject(subject)
      else subject.dispose()
      return
    }
    const raster = await makeRaster(s, assets)
    const shape = raster && (await solve(raster, inflateOptions(s)))
    if (build === this.build) this.engine.setSubject(shape && new InflatedSubject(shape, s, materials))
  }

  private measure() {
    const [w, h] = this.piece.size
    const { clientWidth, clientHeight } = this.host
    if (!clientWidth || !clientHeight) return
    this.scale = Math.min(clientWidth / w, clientHeight / h)
    this.refresh()
  }

  private refresh() {
    const s = this.piece.settings
    this.view = {
      ...s,
      fontSize: Math.max(3.5, s.fontSize * this.scale),
      camAz: s.camAz + this.turn.az,
      camEl: Math.max(-89, Math.min(89, s.camEl + this.turn.el)),
    }
  }

  /** Rests while it's out of view, and puffs up when enough of it has come into view. */
  private look(e: IntersectionObserverEntry) {
    this.engine.asleep = !e.isIntersecting
    if (!e.isIntersecting || this.calm || this.seen) return
    const tall = e.boundingClientRect.height > (e.rootBounds?.height ?? innerHeight)
    if (e.intersectionRatio < 0.3 && !tall) return
    this.seen = true
    this.engine.playing = true
  }

  private listen() {
    const { react } = this.piece
    const options = { signal: this.cleanup.signal, passive: true }
    let poke: Poke | null = null
    let from = { x: 0, y: 0 }
    const letGo = () => {
      if (poke) poke.held = false
      poke = null
    }
    if (react !== 'none') {
      this.host.addEventListener(
        'pointerdown',
        (e) => {
          letGo()
          if (e.button) return
          const box = this.host.getBoundingClientRect()
          // The page may show it scaled.
          const scale = this.host.clientWidth / (box.width || 1)
          from = { x: e.clientX, y: e.clientY }
          poke = this.engine.press((e.clientX - box.left) * scale, (e.clientY - box.top) * scale)
        },
        options,
      )
      window.addEventListener('pointerup', letGo, options)
      window.addEventListener('pointercancel', letGo, options)
    }
    if (react === 'follow') {
      window.addEventListener(
        'pointermove',
        (e) => {
          if (e.pointerType === 'touch') return
          const box = this.host.getBoundingClientRect()
          const away = (at: number, from: number, size: number, full: number) =>
            Math.max(-1, Math.min(1, (at - from - size / 2) / (full / 2)))
          this.head(
            -FOLLOW.az * away(e.clientX, box.left, box.width, innerWidth),
            FOLLOW.el * away(e.clientY, box.top, box.height, innerHeight),
          )
        },
        options,
      )
      document.documentElement.addEventListener('pointerleave', () => this.head(0, 0), options)
    } else if (react === 'drag') {
      // Sideways drags turn it. Up and down still scrolls the page on a phone.
      this.host.style.touchAction = 'pan-y'
      this.host.style.cursor = 'grab'
      let last: { id: number; x: number; y: number } | null = null
      const release = () => {
        last = null
        this.host.style.cursor = 'grab'
      }
      this.host.addEventListener(
        'pointerdown',
        (e) => {
          if (e.button) return
          last = { id: e.pointerId, x: e.clientX, y: e.clientY }
          this.host.setPointerCapture(e.pointerId)
          this.host.style.cursor = 'grabbing'
        },
        options,
      )
      this.host.addEventListener(
        'pointermove',
        (e) => {
          if (last?.id !== e.pointerId) return
          if (poke) {
            if (Math.hypot(e.clientX - from.x, e.clientY - from.y) < SLOP) return
            letGo()
            last = { id: last.id, x: e.clientX, y: e.clientY }
            return
          }
          const { az, el } = this.goal
          const next = el + (e.clientY - last.y) * 0.4
          const { camEl } = this.piece.settings
          this.head(az - (e.clientX - last.x) * 0.5, Math.max(-85 - camEl, Math.min(85 - camEl, next)))
          last = { id: last.id, x: e.clientX, y: e.clientY }
        },
        options,
      )
      this.host.addEventListener('pointerup', release, options)
      this.host.addEventListener('pointercancel', release, options)
    }
  }

  private head(az: number, el: number) {
    this.goal = { az, el }
    if (!this.easing) this.easing = requestAnimationFrame((now) => this.ease(now, now))
  }

  private ease(now: number, before: number) {
    const k = 1 - Math.exp(-(Math.min(100, now - before) || 16) / 110)
    this.turn.az += (this.goal.az - this.turn.az) * k
    this.turn.el += (this.goal.el - this.turn.el) * k
    this.refresh()
    const left = Math.abs(this.goal.az - this.turn.az) + Math.abs(this.goal.el - this.turn.el)
    this.easing = left > 0.05 ? requestAnimationFrame((next) => this.ease(next, now)) : 0
  }
}

/** Inflates in a worker. Sites with a strict security policy don't allow that, so there it runs here. */
async function solve(raster: Raster, options: InflateOptions): Promise<InflatedShape | null> {
  let worker: Worker | undefined
  try {
    worker = new InflateWorker()
    return await new Promise((resolve, reject) => {
      worker!.onmessage = (e: MessageEvent<InflateReply>) =>
        e.data.error ? reject(new Error(e.data.error)) : resolve(e.data.shape)
      worker!.onerror = reject
      worker!.postMessage({ id: 0, raster, options })
    })
  } catch {
    return inflate(raster, options)
  } finally {
    worker?.terminate()
  }
}
