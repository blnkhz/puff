export interface FontChoice {
  label: string
  family: string
  weight: number
  /** The file itself, for uploads, so an embed can take it along */
  file?: Blob
}

/** Typefaces for the ASCII output. */
export const MONO_FONTS: { label: string; family: string }[] = [
  { label: 'JetBrains Mono', family: '"JetBrains Mono"' },
  { label: 'Martian Mono', family: '"Martian Mono Variable"' },
  { label: 'IBM Plex Mono', family: '"IBM Plex Mono"' },
  { label: 'Space Mono', family: '"Space Mono"' },
  { label: 'Courier Prime', family: '"Courier Prime"' },
  { label: 'VT323', family: 'VT323' },
  { label: 'System mono', family: 'ui-monospace' },
]

/** Typefaces for the 3D text. Fat ones first, since they have room to inflate. */
export const TEXT_FONTS: FontChoice[] = [
  { label: 'Bagel Fat One', family: '"Bagel Fat One"', weight: 400 },
  { label: 'Modak', family: 'Modak', weight: 400 },
  { label: 'Rubik Black', family: 'Rubik', weight: 900 },
  { label: 'Dela Gothic One', family: '"Dela Gothic One"', weight: 400 },
  { label: 'Shrikhand', family: 'Shrikhand', weight: 400 },
  { label: 'Climate Crisis', family: '"Climate Crisis"', weight: 400 },
  { label: 'Pacifico', family: 'Pacifico', weight: 400 },
  { label: 'Martian Mono', family: '"Martian Mono Variable"', weight: 800 },
  { label: 'System sans', family: 'system-ui', weight: 800 },
  { label: 'System serif', family: 'Georgia', weight: 700 },
]

/** Fonts the user has added this session, usable for both. */
export const uploadedFonts: FontChoice[] = []

const MONO_FALLBACK = 'ui-monospace, Menlo, Consolas, "DejaVu Sans Mono", monospace'

export function fontStack(label: string) {
  const f =
    MONO_FONTS.find((f) => f.label === label) ?? uploadedFonts.find((f) => f.label === label)
  return f ? `${f.family}, ${MONO_FALLBACK}` : MONO_FALLBACK
}

export function textFont(label: string): FontChoice {
  const f = [...TEXT_FONTS, ...uploadedFonts].find((f) => f.label === label) ?? TEXT_FONTS[0]
  return { ...f, family: `${f.family}, system-ui, sans-serif` }
}

export const isFontFile = (name: string) => /\.(ttf|otf|woff2?)$/i.test(name)

export async function addFontFile(file: File): Promise<string> {
  const label = file.name.replace(/\.[^.]+$/, '')
  if (!uploadedFonts.some((f) => f.label === label)) {
    const family = `Upload ${uploadedFonts.length + 1} ${label.replace(/[^\w -]/g, '')}`
    const face = new FontFace(family, await file.arrayBuffer())
    try {
      await face.load()
    } catch {
      throw new Error(`${file.name} isn't a font this browser can read`)
    }
    document.fonts.add(face)
    uploadedFonts.push({ label, family: `"${family}"`, weight: 400, file })
  }
  return label
}
