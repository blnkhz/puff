import { fontStack, textFont, uploadedFonts } from '../fonts'
import { TOOL_KEYS, type Settings } from '../settings'
import { encodeSettings, makeLink } from '../share'
import type { Packed, PackedFont } from './element'
import type { Piece } from './player'

/** Turns any name into one that works as a file name and an HTML tag. */
export const slugOf = (name: string) =>
  name
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '') || 'art'

export const tagOf = (slug: string) => `puff-${slug}`

async function base64(blob: Blob) {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(reader.result as string)
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
  return url.slice(url.indexOf(',') + 1)
}

async function get(url: string) {
  const reply = await fetch(url)
  if (!reply.ok) throw new Error(`Couldn't load ${new URL(url, location.href).pathname}`)
  return reply
}

/** Whether a CSS unicode-range such as "U+0-FF, U+4??" covers any of these characters. */
function covers(range: string, codes: number[]) {
  if (!range) return true
  return range.split(',').some((part) => {
    const [from, to = from] = part.trim().replace(/^u\+/i, '').split('-')
    const lo = parseInt(from.replace(/\?/g, '0'), 16)
    const hi = parseInt(to.replace(/\?/g, 'f'), 16)
    return codes.some((c) => c >= lo && c <= hi)
  })
}

/** The font files a piece draws with: only the typefaces, weights and alphabets it uses. */
async function packFonts(s: Settings): Promise<PackedFont[]> {
  const wanted = [{ stack: fontStack(s.font), weight: s.fontWeight, text: s.charset + s.edgeChars + s.backdrop }]
  if (s.source === 'text') {
    const { family, weight } = textFont(s.textFont)
    // Plain letters always come along, so the words can be changed later.
    wanted.push({ stack: family, weight, text: `${s.text}Aa` })
  }

  const rules = [...document.styleSheets].flatMap((sheet) => {
    try {
      return [...sheet.cssRules].filter((r) => r instanceof CSSFontFaceRule)
    } catch {
      return [] // A stylesheet from elsewhere, such as a browser extension's
    }
  })
  const files = new Map<string, Promise<PackedFont>>()
  for (const { stack, weight, text } of wanted) {
    const first = stack.split(',')[0].replace(/"/g, '').trim()
    const upload = uploadedFonts.find((f) => f.family === `"${first}"`)
    if (upload?.file) {
      const { file, label } = upload
      files.set(first, base64(file).then((data) => ({ family: first, weight: '400', range: 'U+0-10FFFF', data, label })))
      continue
    }
    const codes = Array.from(text, (c) => c.codePointAt(0)!)
    const faces = rules
      .filter((r) => r.style.getPropertyValue('font-family').replace(/["']/g, '') === first)
      .map((r) => {
        const range = r.style.getPropertyValue('font-weight') || '400'
        const [lo, hi = lo] = range.split(' ').map(Number)
        return { r, range, off: weight < lo ? lo - weight : weight > hi ? weight - hi : 0 }
      })
    const nearest = Math.min(...faces.map((f) => f.off))
    for (const { r, range, off } of faces) {
      const chars = r.style.getPropertyValue('unicode-range')
      const src = /url\("?([^")]+)"?\)/.exec(r.style.getPropertyValue('src'))?.[1]
      if (off !== nearest || !src || !covers(chars, codes)) continue
      const url = new URL(src, r.parentStyleSheet?.href ?? location.href).href
      if (files.has(url)) continue
      files.set(
        url,
        get(url)
          .then((reply) => reply.blob())
          .then(base64)
          .then((data) => ({ family: first, weight: range, range: chars || 'U+0-10FFFF', data })),
      )
    }
  }
  return Promise.all(files.values())
}

/** One script with the player, the settings and every file the piece needs. */
export async function bake(slug: string, label: string, piece: Piece): Promise<Blob> {
  const { settings: s, assets } = piece
  const own = new Set<string>(TOOL_KEYS)
  if (s.source !== 'doodle') own.add('doodle')
  if (assets.markup || assets.bitmap) own.add('svgSample')
  if (assets.files) own.add('modelSample')

  const player = `${import.meta.env.BASE_URL}embed/${assets.files ? 'puff-models' : 'puff'}.js`
  const [code, fonts, image, model] = await Promise.all([
    get(player).then((reply) => reply.text()),
    packFonts(s),
    assets.bitmap && base64(assets.bitmap).then((data) => ({ type: assets.bitmap!.type, data })),
    assets.files && Promise.all(assets.files.map(async (f) => ({ name: f.name, data: await base64(f) }))),
  ])
  const packed: Packed = {
    settings: `#${encodeSettings(s, own)}`,
    size: piece.size,
    background: piece.background,
    react: piece.react,
    intro: piece.intro,
    label,
    svg: await assets.markup,
    image,
    model,
    fonts,
  }
  const tag = tagOf(slug)
  const head = `/* <${tag}></${tag}>, made with puff. Contains three.js, MIT License, © three.js authors. */\n`
  return new Blob([head, code.trimEnd(), `\npuff.register(${JSON.stringify(tag)}, ${JSON.stringify(packed)});\n`], {
    type: 'text/javascript',
  })
}

const attr = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`).replace(/\s+/g, ' ').trim()

export const htmlSnippet = (slug: string) =>
  `<script type="module" src="${slug}.puff.js"></script>\n<${tagOf(slug)}></${tagOf(slug)}>`

export function reactSnippet(slug: string) {
  const name = slug.replace(/(^|-)([a-z0-9])/g, (_, __, c: string) => c.toUpperCase()).replace(/^(?=\d)/, 'Puff')
  return `import { createElement } from 'react'\nimport './${slug}.puff.js'\n\nexport const ${name} = (props) => createElement('${tagOf(slug)}', props)`
}

/** An <iframe> that loads the piece from wherever puff itself is hosted. */
export async function frameSnippet(label: string, piece: Piece) {
  const { url, missing } = makeLink(piece.settings, piece.assets.markup ?? null, 'embed.html')
  const [w, h] = piece.size
  const extra = new URLSearchParams({ size: `${w}x${h}`, react: piece.react })
  if (!piece.background) extra.set('background', '0')
  if (piece.intro) extra.set('intro', '1')
  // Without color-scheme, browsers paint a see-through frame white on dark pages.
  const style = `width:100%;aspect-ratio:${w}/${h};border:0;color-scheme:light`
  return {
    code: `<iframe src="${attr(`${await url}&${extra}`)}" title="${attr(label)}" loading="lazy" style="${style}"></iframe>`,
    missing: await missing,
  }
}
