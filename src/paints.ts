/**
 * Colours lent to text and to artwork that has none of its own, so "Full colour" always has
 * something to show. A palette is kept as one setting: hex codes with dots between them.
 */
export const PAINT_SETS: { label: string; paints: string }[] = [
  { label: 'Candy', paints: 'ff8fc4.ffb84d.5ad1ff.ff7a5c.b9a2ff.6fe0a0' },
  { label: 'Party', paints: 'ff3b5c.ffd23f.2ec4ff.35d07f' },
  { label: 'Sherbet', paints: 'ffc9de.ffe5b4.c9f2c7.bfe3ff.dccbff' },
  { label: 'Sunset', paints: 'ffd166.ff9f5a.ff6b6b.d65db1.845ec2' },
  { label: 'Lagoon', paints: 'c8fff4.7be0d6.3fb8d9.5a8dee' },
  { label: 'Foil', paints: 'f7e2a8.e8b94a.fff4d6.c98d2b' },
]

export const MAX_PAINTS = 8

export const paintList = (paints: string) => paints.split('.').map((hex) => `#${hex}`)

/** Finds the hex codes in any text, such as "#ff8fc4, #ffb84d" or a palette site's address. */
export const readPaints = (text: string) =>
  (text.match(/(?<![0-9a-z])[0-9a-f]{6}(?![0-9a-z])/gi) ?? []).slice(0, MAX_PAINTS).join('.').toLowerCase()
