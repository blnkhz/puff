import type { Cells } from '../engine/AsciiEngine'

/** Rows of characters, top to bottom. */
export function toRows({ cols, rows, chars, cells }: Cells): string[][] {
  const out: string[][] = []
  for (let y = rows - 1; y >= 0; y--) {
    const row: string[] = []
    for (let x = 0; x < cols; x++) row.push(chars[cells[(y * cols + x) * 4]] ?? ' ')
    out.push(row)
  }
  return out
}

export interface Crop {
  x0: number
  x1: number
  y0: number
  y1: number
}

/** Grows a crop to take in every visible character. */
export function extend(crop: Crop | null, rows: string[][]): Crop | null {
  rows.forEach((row, y) => {
    row.forEach((c, x) => {
      if (c === ' ') return
      if (!crop) crop = { x0: x, x1: x, y0: y, y1: y }
      crop.x0 = Math.min(crop.x0, x)
      crop.x1 = Math.max(crop.x1, x)
      crop.y0 = Math.min(crop.y0, y)
      crop.y1 = Math.max(crop.y1, y)
    })
  })
  return crop
}

/** Plain text with the empty margin and trailing spaces removed. */
export function toText(cells: Cells): string {
  const rows = toRows(cells)
  const crop = extend(null, rows)
  if (!crop) return ''
  return rows
    .slice(crop.y0, crop.y1 + 1)
    .map((r) => r.slice(crop.x0, crop.x1 + 1).join('').trimEnd())
    .join('\n')
}
