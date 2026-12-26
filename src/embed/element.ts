import { uploadedFonts } from '../fonts'
import { readLink, settingsFrom } from '../share'
import { Player, type Piece } from './player'

export interface PackedFont {
  family: string
  weight: string
  /** Characters this file is for */
  range: string
  data: string
  /** Set for uploaded fonts, which the font list doesn't know about */
  label?: string
}

/** A piece as it's written into the file. Binary parts are base64. */
export interface Packed extends Omit<Piece, 'settings' | 'assets'> {
  settings: string
  label: string
  svg?: string
  image?: { type: string; data: string }
  model?: { name: string; data: string }[]
  fonts: PackedFont[]
}

const bytes = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))

function unpack(p: Packed): Piece {
  for (const f of p.fonts) {
    document.fonts.add(new FontFace(f.family, bytes(f.data), { weight: f.weight, unicodeRange: f.range }))
    if (f.label && !uploadedFonts.some((u) => u.label === f.label)) {
      uploadedFonts.push({ label: f.label, family: `"${f.family}"`, weight: 400 })
    }
  }
  return {
    size: p.size,
    background: p.background,
    react: p.react,
    intro: p.intro,
    settings: settingsFrom(readLink(p.settings)),
    assets: {
      markup: p.svg,
      bitmap: p.image && new Blob([bytes(p.image.data)], { type: p.image.type }),
      files: p.model?.map((f) => new File([bytes(f.data)], f.name)),
    },
  }
}

/** Defines <tag> as this piece. Does nothing on a server, where there are no elements. */
export function register(tag: string, packed: Packed) {
  if (typeof window === 'undefined' || customElements.get(tag)) return
  let piece: Piece | undefined
  const [w, h] = packed.size

  customElements.define(
    tag,
    class extends HTMLElement {
      static observedAttributes = ['text']
      private stage: HTMLElement
      private player: Player | null = null

      constructor() {
        super()
        const root = this.attachShadow({ mode: 'open' })
        root.innerHTML = `<style>
          :host { display: block; position: relative; aspect-ratio: ${w} / ${h}; overflow: hidden; }
          :host([hidden]) { display: none; }
          div { position: absolute; inset: 0; }
          canvas { display: block; width: 100%; height: 100%; }
        </style><div></div>`
        this.stage = root.querySelector('div')!
      }

      connectedCallback() {
        if (this.player) return
        if (!this.hasAttribute('role')) this.setAttribute('role', 'img')
        const text = this.getAttribute('text')
        if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', text ?? packed.label)
        try {
          piece ??= unpack(packed)
          const own = text === null ? piece : { ...piece, settings: { ...piece.settings, text } }
          this.player = new Player(this.stage, own)
          this.player.ready.catch((err) => this.fail(err))
        } catch (err) {
          this.fail(err)
        }
      }

      disconnectedCallback() {
        this.player?.dispose()
        this.player = null
      }

      attributeChangedCallback(_: string, before: string | null, text: string | null) {
        if (!this.player || before === text) return
        if (this.getAttribute('aria-label') === (before ?? packed.label)) {
          this.setAttribute('aria-label', text ?? packed.label)
        }
        this.player.setText(text ?? piece!.settings.text).catch((err) => this.fail(err))
      }

      /** Puffs up again from flat. */
      replay() {
        this.player?.replay()
      }

      /** Whatever is written between the tags takes over when it can't be drawn. */
      private fail(err: unknown) {
        console.error(`<${tag}>`, err)
        this.stage.replaceChildren(document.createElement('slot'))
      }
    },
  )
}
