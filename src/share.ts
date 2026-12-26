import baseline from './baseline.v1.json'
import { CHARSETS } from './looks'
import { shorten } from './doodle'
import { DEFAULTS, TOOL_KEYS, sanitize, type Settings } from './settings'
import { MODEL_SAMPLES, SVG_SAMPLES } from './source/samples'
import { uploadedFonts } from './fonts'

/**
 * A link holds only what differs from this frozen copy of the defaults. It must never
 * change, or links people have already shared would start to look different. Changing
 * DEFAULTS is fine; settings added later are compared with DEFAULTS instead.
 */
export const BASELINE = sanitize(baseline)

/** A compressed SVG or a doodle longer than this makes links that chat apps cut off. */
const MAX_SVG = 6000
/** Unpacked size limit, so a tiny link can't expand into something enormous. */
const MAX_MARKUP = 400_000

const isColor = (k: string) => String(DEFAULTS[k as keyof Settings]).startsWith('#')
const isSample = (samples: { id: string }[], id: string) => samples.some((x) => x.id === id)

export const isLink = (hash: string) => /^#v=1(&|$)/.test(hash)

export interface Link {
  settings: Partial<Settings>
  /** Compressed SVG code, for unpackSvg */
  svg: string | null
}

export function readLink(hash: string): Link {
  const params = new URLSearchParams(hash.slice(1))
  const raw: Record<string, unknown> = {}
  for (const [k, v] of params) {
    if (!Object.hasOwn(DEFAULTS, k) || (TOOL_KEYS as readonly string[]).includes(k)) continue
    const type = typeof DEFAULTS[k as keyof Settings]
    if (type === 'number') raw[k] = v.trim() ? Number(v) : NaN
    else if (type === 'boolean') raw[k] = v === '1'
    else if (isColor(k)) raw[k] = `#${v}`
    else if (k === 'charset' && v.startsWith('~')) {
      raw[k] = v[1] === '~' ? v.slice(1) : CHARSETS.find((c) => c.label === v.slice(1))?.chars
    } else raw[k] = v
  }
  const svg = params.get('svg')
  return { settings: sanitize(raw), svg: svg && svg.length <= MAX_SVG ? svg : null }
}

/** Everything that differs from the baseline, as link parameters. */
export function encodeSettings(s: Settings, skip: ReadonlySet<string> = new Set(TOOL_KEYS)) {
  const from: Settings = { ...DEFAULTS, ...BASELINE }
  const params = new URLSearchParams({ v: '1' })
  for (const [k, v] of Object.entries(s)) {
    if (skip.has(k) || v === from[k as keyof Settings]) continue
    if (typeof v === 'number') params.set(k, String(Number(v.toFixed(3))))
    else if (typeof v === 'boolean') params.set(k, v ? '1' : '0')
    else if (isColor(k)) params.set(k, v.slice(1))
    else if (k === 'charset') {
      const known = CHARSETS.find((c) => c.chars === v)
      params.set(k, known ? `~${known.label}` : v.replace(/^~/, '~~'))
    } else params.set(k, v)
  }
  return params
}

/** The full settings a link stands for. */
export const settingsFrom = (link: Link): Settings => ({ ...DEFAULTS, ...BASELINE, ...link.settings })

/** `missing` names the parts that are files and couldn't come along. */
export function makeLink(s: Settings, markup: string | Promise<string> | null, page = '') {
  const missing: string[] = []
  const skip = new Set<string>(TOOL_KEYS)

  if (uploadedFonts.some((f) => f.label === s.font)) skip.add('font')
  if (uploadedFonts.some((f) => f.label === s.textFont)) skip.add('textFont')
  if (skip.has('font') || (skip.has('textFont') && s.source === 'text')) missing.push('font')
  if (!isSample(MODEL_SAMPLES, s.modelSample)) {
    skip.add('modelSample').add('clip')
    if (s.source === 'model') missing.push('model')
  }
  const ownSvg = !isSample(SVG_SAMPLES, s.svgSample)
  if (ownSvg) skip.add('svgSample')

  if (s.source === 'doodle') {
    const doodle = shorten(s.doodle, MAX_SVG)
    if (doodle === null) missing.push('doodle, which is too big')
    s = { ...s, doodle: doodle ?? '' }
  } else skip.add('doodle')

  const params = encodeSettings(s, skip)
  const finish = async () => {
    if (ownSvg && s.source === 'svg') {
      const packed = markup === null ? null : await packSvg(await markup)
      if (packed && packed.length <= MAX_SVG) params.set('svg', packed)
      else missing.push(markup === null ? 'image' : 'SVG, which is too big')
    }
    return `${new URL(page, location.origin + location.pathname)}#${params}`
  }
  const url = finish()
  return { url, missing: url.then(() => missing) }
}

async function packSvg(markup: string) {
  const stream = new Blob([markup]).stream().pipeThrough(new CompressionStream('deflate-raw'))
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer())
  let binary = ''
  for (const b of bytes) binary += String.fromCharCode(b)
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function unpackSvg(packed: string): Promise<string> {
  try {
    const binary = atob(packed.replace(/-/g, '+').replace(/_/g, '/'))
    const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0))
    const reader = new Blob([bytes])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'))
      .pipeThrough(new TextDecoderStream())
      .getReader()
    let text = ''
    for (;;) {
      const { done, value } = await reader.read()
      if (done) return text
      text += value
      if (text.length > MAX_MARKUP) {
        await reader.cancel()
        throw new Error('too big')
      }
    }
  } catch {
    throw new Error("The SVG in this link is damaged. Ask for the link again, or open the file itself.")
  }
}
