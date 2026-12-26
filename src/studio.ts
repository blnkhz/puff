import { useSyncExternalStore } from 'react'
import { AsciiEngine, type ShotBox } from './engine/AsciiEngine'
import { restPhase } from './engine/puff'
import { MONO_FONTS, addFontFile, isFontFile, textFont, uploadedFonts } from './fonts'
import { formatOf, guideOf } from './formats'
import { DEFAULTS, TOOL_KEYS, type Settings } from './settings'
import { getSettings, open, patch, repair, subscribe } from './store'
import { isLink, readLink, settingsFrom, unpackSvg } from './share'
import { inflateOptions, makeModel, makeRaster, type Assets } from './source/build'
import { InflateClient } from './source/inflateClient'
import type { Raster } from './source/inflate'
import { isModelFile } from './source/loadModel'
import { MODEL_SAMPLES, SVG_SAMPLES } from './source/samples'
import { InflatedSubject, type Subject } from './source/subject'

export interface Upload {
  /** What svgSample or modelSample is set to while this one is on stage */
  id: string
  name: string
}

export interface StudioState {
  error: string | null
  busy: string | null
  /** Set while a file is being made. progress is 0..1. */
  exporting: { label: string; progress: number } | null
  /** Short confirmation, such as "Copied" */
  notice: string | null
  playing: boolean
  /** Whether the doodle pad covers the stage */
  drawing: boolean
  /** Files added this session, newest last */
  svgs: Upload[]
  models: Upload[]
  clips: { name: string; duration: number }[]
  /** Whether what's on stage takes its colors from the palette */
  paintable: boolean
  /** Where the picture that will be exported is on the stage. Null when that's all of it. */
  shotBox: ShotBox | null
  cols: number
  rows: number
  fps: number
  /** Bumped when a font is added, so font menus refresh */
  fontsVersion: number
}

export interface ExportControl {
  signal: AbortSignal
  progress(p: number): void
}

const SVG_KEY = 'ascii-puff:svg'
const MAX_STORED_SVG = 400_000

function readStoredSvg(): { id: string; name: string; markup: string } | null {
  try {
    const raw = localStorage.getItem(SVG_KEY)
    if (!raw) return null
    // Earlier versions kept just the markup, under the id 'custom'.
    if (raw.trimStart().startsWith('<')) return { id: 'custom', name: 'Your SVG', markup: raw }
    const { id, name, markup } = JSON.parse(raw)
    return typeof id === 'string' && typeof markup === 'string' ? { id, name: String(name), markup } : null
  } catch {
    return null
  }
}

let uploads = 0
const newId = () => `upload-${Date.now().toString(36)}-${++uploads}`

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/** Owns the engine and turns settings into something on stage. */
export class Studio {
  engine: AsciiEngine | null = null
  state: StudioState = {
    error: null,
    busy: null,
    exporting: null,
    notice: null,
    // Nothing moves until someone presses Play.
    playing: false,
    drawing: false,
    svgs: [],
    models: [],
    clips: [],
    paintable: true,
    shotBox: null,
    cols: 0,
    rows: 0,
    fps: 0,
    fontsVersion: 0,
  }

  private listeners = new Set<() => void>()
  private inflater: InflateClient | null = null
  private raster: { key: string; data: Raster | null } | null = null
  private flat: InflatedSubject | null = null
  private sourceKey = ''
  private token = 0
  /** Uploads by id, so undo can go from one back to another */
  private svgs = new Map<string, Pick<Assets, 'markup' | 'bitmap'>>()
  private models = new Map<string, File[]>()
  private storedSvg = ''
  private leaveLink?: () => void

  constructor() {
    const stored = readStoredSvg()
    if (stored) {
      this.svgs.set(stored.id, { markup: stored.markup })
      this.state.svgs = [{ id: stored.id, name: stored.name }]
      this.storedSvg = stored.id
    }
    // Uploaded models and pictures don't outlive the page, so go back to a sample.
    repair(this.available(getSettings()))
    this.openLink()
    window.addEventListener('hashchange', () => this.openLink())
  }

  /** Swaps anything that isn't here, such as last visit's upload, for its default. */
  private available(s: Settings): Partial<Settings> {
    const fix: Partial<Settings> = {}
    if (!this.svgs.has(s.svgSample) && !SVG_SAMPLES.some((x) => x.id === s.svgSample)) {
      fix.svgSample = DEFAULTS.svgSample
    }
    if (!this.models.has(s.modelSample) && !MODEL_SAMPLES.some((x) => x.id === s.modelSample)) {
      fix.modelSample = DEFAULTS.modelSample
      fix.clip = 0
    }
    if (textFont(s.textFont).label !== s.textFont) fix.textFont = DEFAULTS.textFont
    if (![...MONO_FONTS, ...uploadedFonts].some((f) => f.label === s.font)) fix.font = DEFAULTS.font
    return fix
  }

  /** Shows the piece in the address bar, if there is one. */
  private openLink() {
    if (!isLink(location.hash)) return
    const link = readLink(location.hash)
    const now = getSettings()
    const mine = Object.fromEntries(TOOL_KEYS.map((k) => [k, now[k]]))
    const next: Settings = { ...settingsFrom(link), ...mine }
    if (link.svg) {
      const id = newId()
      const markup = unpackSvg(link.svg)
      // Reported when it's drawn; this only stops an "unhandled" warning before then.
      markup.catch(() => {})
      this.svgs.set(id, { markup })
      this.set({ svgs: [...this.state.svgs, { id, name: 'Shared SVG' }] })
      next.svgSample = id
    }
    this.leaveLink?.()
    this.set({ drawing: false })
    open({ ...next, ...this.available(next) })
    // The link stays in the address bar until something changes, so a reload shows it again.
    this.leaveLink = subscribe(() => {
      this.leaveLink?.()
      if (isLink(location.hash)) history.replaceState(null, '', location.pathname + location.search)
    })
  }

  subscribe = (l: () => void) => {
    this.listeners.add(l)
    return () => void this.listeners.delete(l)
  }

  private set(next: Partial<StudioState>) {
    this.state = { ...this.state, ...next }
    for (const l of this.listeners) l()
  }

  mount(container: HTMLElement) {
    try {
      this.engine = new AsciiEngine(container, getSettings)
    } catch (err) {
      this.set({ error: `This needs WebGL 2, which isn't available here. ${message(err)}` })
      return () => {}
    }
    const engine = this.engine
    engine.playing = this.state.playing
    engine.phase = restPhase(getSettings())
    engine.onStats = ({ cols, rows, fps }) => {
      const s = this.state
      if (cols !== s.cols || rows !== s.rows || fps !== s.fps) this.set({ cols, rows, fps })
    }
    engine.onShotBox = (shotBox) => {
      if (JSON.stringify(shotBox) !== JSON.stringify(this.state.shotBox)) this.set({ shotBox })
    }
    engine.backing = getSettings().exportBackground ? 'screen' : 'clear'
    this.syncShot()
    this.inflater = new InflateClient()
    this.sourceKey = ''

    let previous = getSettings()
    const unsubscribe = subscribe(() => {
      const s = getSettings()
      // Without a background the stage shows what's behind it, as the saved file will.
      engine.backing = s.exportBackground ? 'screen' : 'clear'
      engine.invalidate()
      this.syncShot()
      if (s.loop !== previous.loop) engine.stretch(s.loop / previous.loop)
      // Paused where a balloon is flat, there would be nothing to see.
      if (!this.state.playing && s.puff !== previous.puff) engine.phase = restPhase(s)
      if (s.source !== 'doodle' && this.state.drawing) this.set({ drawing: false })
      if (
        this.flat &&
        (s.inflate !== previous.inflate || s.depth !== previous.depth || s.profile !== previous.profile)
      ) {
        this.flat.update(s)
      }
      previous = s
      void this.syncSource()
      void this.storeSvg()
    })
    void this.syncSource()

    return () => {
      unsubscribe()
      this.token++
      this.inflater?.dispose()
      this.inflater = null
      this.flat = null
      engine.dispose()
      this.engine = null
    }
  }

  /** Frames the stage for the chosen format. */
  syncShot() {
    const { engine } = this
    if (!engine || this.state.exporting) return
    const s = getSettings()
    const format = formatOf(s)
    const shot = format && { width: format.width, height: format.height, zoom: s.shotZoom, x: s.shotX, y: s.shotY }
    if (JSON.stringify(shot) !== JSON.stringify(engine.shot)) engine.shot = shot
  }

  /** Fits the artwork in the format, inside the guides if they're on. */
  fitShot = () => {
    if (!this.engine?.shot) return
    const { zoom, x, y } = this.engine.fitShot(guideOf(getSettings()) ?? { top: 0, right: 0, bottom: 0, left: 0 })
    patch({ shotZoom: zoom, shotX: x, shotY: y })
  }

  togglePlaying = () => this.setPlaying(!this.state.playing)

  setPlaying(playing: boolean) {
    if (this.engine) this.engine.playing = playing
    this.set({ playing, drawing: this.state.drawing && !playing })
  }

  /** Opens or closes the doodle pad. */
  setDrawing(drawing: boolean) {
    if (drawing !== this.state.drawing) this.set({ drawing })
  }

  dismissError = () => this.set({ error: null })
  fail = (err: unknown) => this.set({ error: message(err), busy: null })

  private noticeTimer = 0
  notify(notice: string) {
    clearTimeout(this.noticeTimer)
    this.set({ notice })
    this.noticeTimer = window.setTimeout(() => this.set({ notice: null }), Math.max(3500, notice.length * 65))
  }

  private abort: AbortController | null = null
  cancelExport = () => this.abort?.abort()

  /** Runs one export at a time, reporting progress and tidying up afterwards. */
  async export(label: string, job: (engine: AsciiEngine, ctl: ExportControl) => Promise<string>) {
    if (!this.engine || this.state.exporting) return
    const abort = (this.abort = new AbortController())
    this.set({ exporting: { label, progress: 0 }, error: null, drawing: false })
    try {
      const done = await job(this.engine, {
        signal: abort.signal,
        progress: (progress) => this.set({ exporting: { label, progress } }),
      })
      this.notify(done)
    } catch (err) {
      if (!abort.signal.aborted) this.fail(err)
    } finally {
      this.abort = null
      this.set({ exporting: null })
      this.syncShot()
    }
  }

  // --- Files ---------------------------------------------------------------------

  /** Routes dropped, picked or pasted files to wherever they belong. */
  async addFiles(files: File[], fontTarget: 'text' | 'output' = 'text') {
    if (!files.length) return
    try {
      const font = files.find((f) => isFontFile(f.name))
      const model = files.find((f) => isModelFile(f.name))
      const svg = files.find((f) => /\.svg$/i.test(f.name) || f.type === 'image/svg+xml')
      const image = files.find((f) => f.type.startsWith('image/'))
      if (model) {
        const id = newId()
        this.models.set(id, files)
        this.set({ models: [...this.state.models, { id, name: model.name }], error: null })
        patch({ source: 'model', modelSample: id, clip: 0 }, true)
      } else if (svg) {
        this.setSvg(await svg.text(), svg.name)
      } else if (font) {
        const label = await addFontFile(font)
        this.set({ fontsVersion: this.state.fontsVersion + 1, error: null })
        patch(fontTarget === 'text' ? { source: 'text', textFont: label } : { font: label, fontWeight: 400 }, true)
      } else if (image) {
        const id = newId()
        this.svgs.set(id, { bitmap: image })
        this.set({ svgs: [...this.state.svgs, { id, name: image.name }], error: null })
        patch({ source: 'svg', svgSample: id }, true)
      } else {
        throw new Error(`Can't use ${files[0].name}. Try a GLB, OBJ, STL, PLY, FBX, SVG, PNG or font file.`)
      }
    } catch (err) {
      this.fail(err)
    }
  }

  setSvg(markup: string, name = 'Pasted SVG') {
    const id = newId()
    this.svgs.set(id, { markup })
    this.set({ svgs: [...this.state.svgs, { id, name }], error: null })
    patch({ source: 'svg', svgSample: id }, true)
  }

  /** The SVG code on stage, if it's one that was added rather than a sample or a picture. */
  currentMarkup(): string | Promise<string> | null {
    return this.svgs.get(getSettings().svgSample)?.markup ?? null
  }

  /** Keeps the SVG in use for the next visit. */
  private async storeSvg() {
    const id = getSettings().svgSample
    if (id === this.storedSvg) return
    const markup = this.currentMarkup()
    if (markup === null) return
    this.storedSvg = id
    try {
      const name = this.state.svgs.find((x) => x.id === id)?.name ?? 'Your SVG'
      const text = await markup
      if (text.length < MAX_STORED_SVG) localStorage.setItem(SVG_KEY, JSON.stringify({ id, name, markup: text }))
    } catch {
      // It still works for this visit.
    }
  }

  // --- Settings → stage ------------------------------------------------------------

  private async syncSource() {
    const s = getSettings()
    const key = this.keyFor(s)
    if (key === this.sourceKey || !this.engine) return
    this.sourceKey = key
    const token = ++this.token
    // Only mention work that takes long enough to notice.
    const slow = setTimeout(() => {
      if (token === this.token) this.set({ busy: s.source === 'model' ? 'Loading model' : 'Inflating' })
    }, 250)
    try {
      if (s.source === 'model') await this.showModel(s, token)
      else await this.showInflated(s, token)
      if (token === this.token && this.state.error) this.set({ error: null })
    } catch (err) {
      if (token === this.token) this.set({ error: message(err) })
    } finally {
      clearTimeout(slow)
      if (token === this.token && this.state.busy) this.set({ busy: null })
    }
  }

  private rasterKey(s: Settings) {
    if (s.source === 'text') {
      return JSON.stringify([s.text, s.textFont, s.textSpacing, s.textLeading, s.textAlign, s.quality])
    }
    if (s.source !== 'doodle') return JSON.stringify([s.svgSample, s.quality])
    const shape = [s.doodleScale, s.doodleSmooth, s.doodleNoise, s.doodleNoiseSize, s.doodleJoin]
    const ways = [s.doodleFill, s.doodleOutline, s.doodleCorners, s.doodleHoles, s.doodleEven]
    return JSON.stringify([s.doodle, shape, ways, s.colorMode === 'source' && s.paints, s.quality])
  }

  private keyFor(s: Settings) {
    if (s.source === 'model') return `model:${s.modelSample}`
    const mask = s.source === 'svg' ? s.svgMask : 'alpha'
    const split = s.source === 'text' && s.letterwise
    return `${s.source}:${this.rasterKey(s)}:${[mask, s.grow, s.soften, s.spread, s.seams, s.source === 'doodle' && s.doodleRaise, split]}`
  }

  /** Uploaded artwork for whatever is on stage. Empty for text and samples. */
  assets(s = getSettings()): Assets {
    if (s.source === 'svg') return this.svgs.get(s.svgSample) ?? {}
    if (s.source === 'model') return { files: this.models.get(s.modelSample) }
    return {}
  }

  private async showInflated(s: Settings, token: number) {
    const key = `${s.source}:${this.rasterKey(s)}`
    if (this.raster?.key !== key) {
      const data = await makeRaster(s, this.assets(s))
      if (token !== this.token) return
      this.raster = { key, data }
    }
    const raster = this.raster.data
    const shape =
      raster &&
      (await this.inflater!.run(raster, inflateOptions(s)))
    if (shape === 'stale' || token !== this.token || !this.engine) return
    this.flat = shape && new InflatedSubject(shape, getSettings(), this.engine.materials)
    this.engine.setSubject(this.flat)
    if (this.state.clips.length) this.set({ clips: [] })
    if (this.flat) this.setPaintable(this.flat)
    if (shape) return
    if (s.source === 'svg') {
      throw new Error('Nothing left to inflate. Try a different "Cut out" setting, or less thinning.')
    }
    if (s.source === 'text' && s.text.trim()) {
      throw new Error('Nothing left to inflate. Try less thinning, or a font that has these characters.')
    }
    if (s.source === 'doodle' && s.doodle) {
      throw new Error(
        s.doodleFill || s.doodleOutline
          ? 'Nothing left to inflate. Try less thinning, or wider lines.'
          : "Fill and outlines are both off, so there's nothing to show.",
      )
    }
  }

  private setPaintable({ plain, letters }: Subject) {
    // Doodles are painted with the palette before they're inflated.
    const paintable = getSettings().source === 'doodle' || plain || !!letters?.list.some((l) => l.paint >= 0)
    if (paintable !== this.state.paintable) this.set({ paintable })
  }

  private async showModel(s: Settings, token: number) {
    const { materials } = this.engine!
    const subject = await makeModel(s, this.assets(s), materials)
    if (token !== this.token || !this.engine) {
      subject.dispose()
      return
    }
    this.flat = null
    this.engine.setSubject(subject)
    this.set({ clips: subject.clips })
    this.setPaintable(subject)
  }
}

export const studio = new Studio()

export function useStudio<K extends keyof StudioState>(key: K): StudioState[K] {
  return useSyncExternalStore(studio.subscribe, () => studio.state[key])
}
