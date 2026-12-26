import type { ShadeMaterials } from '../engine/material'
import { linesOf } from '../doodle'
import { textFont } from '../fonts'
import { paintList } from '../paints'
import type { Settings } from '../settings'
import type { InflateOptions, Raster } from './inflate'
import { loadModel, toSubject } from './loadModel'
import { TARGET_PIXELS, rasterizeBitmap, rasterizeDoodle, rasterizeSvg, rasterizeText } from './raster'
import { MODEL_SAMPLES, SVG_SAMPLES } from './samples'
import type { Subject } from './subject'

/** Artwork that came as a file. Whatever is missing is taken from the built-in samples. */
export interface Assets {
  markup?: string | Promise<string>
  bitmap?: Blob
  files?: File[]
}

/** Draws text, a doodle or an SVG, ready to be inflated. Null when there is nothing to see. */
export async function makeRaster(s: Settings, assets: Assets): Promise<Raster | null> {
  const target = TARGET_PIXELS[s.quality]
  if (s.source === 'text') {
    const { family, weight } = textFont(s.textFont)
    const { text, textSpacing: spacing, textLeading: leading, textAlign: align } = s
    return rasterizeText({ text, family, weight, spacing, leading, align }, target)
  }
  if (s.source === 'doodle') {
    const both = s.doodleFill && s.doodleOutline
    const paints = s.colorMode === 'source' ? paintList(s.paints) : null
    const paint = {
      fill: s.doodleFill,
      outline: s.doodleOutline,
      scale: s.doodleScale,
      holes: s.doodleHoles,
      // Lines differ from what they surround, or they'd melt into it.
      fillColor: (n: number) => (paints ? paints[n % paints.length] : both ? '#666' : '#fff'),
      lineColor: (n: number) => (paints ? paints[(n + (both ? 1 : 0)) % paints.length] : '#fff'),
    }
    return rasterizeDoodle(linesOf(s), paint, target)
  }
  if (assets.bitmap) return rasterizeBitmap(assets.bitmap, target)
  const sample = SVG_SAMPLES.find((x) => x.id === s.svgSample) ?? SVG_SAMPLES[0]
  return rasterizeSvg((await assets.markup) ?? sample.markup, target)
}

export const inflateOptions = (s: Settings): InflateOptions => ({
  mask: s.source === 'svg' ? s.svgMask : 'alpha',
  grow: s.grow,
  soften: s.soften,
  spread: s.spread,
  seams: s.seams,
  raise: s.doodleRaise,
  letterwise: s.source === 'text' && s.letterwise,
})

export async function makeModel(s: Settings, assets: Assets, materials: ShadeMaterials): Promise<Subject> {
  if (__MODEL_FILES__ && assets.files) return loadModel(assets.files, materials)
  const sample = MODEL_SAMPLES.find((x) => x.id === s.modelSample) ?? MODEL_SAMPLES[0]
  return toSubject(sample.make(), [], materials)
}
