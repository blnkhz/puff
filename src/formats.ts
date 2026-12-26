import type { Settings } from './settings'

/** Pixels per unit below, for video and images. GIFs can also be made at 1. */
export const FORMAT_SCALE = 2

/** Picture shapes for exports. The short side is 540, the size a phone would lay it out at. */
export const FORMATS = {
  story: { label: '9:16', use: 'Reels, TikTok, Stories, Shorts', width: 540, height: 960 },
  portrait: { label: '4:5', use: 'Instagram and Facebook feeds', width: 540, height: 675 },
  square: { label: '1:1', use: 'Any feed', width: 540, height: 540 },
  wide: { label: '16:9', use: 'YouTube, X, presentations', width: 960, height: 540 },
}

export const formatOf = (s: Settings) => (s.format === 'window' ? null : FORMATS[s.format])

/**
 * Where apps put their own buttons and captions over a 9:16 video, as shares of its size.
 * These are rounded from published guides, which don't fully agree, and apps move things about.
 */
export const GUIDES = {
  tiktok: { label: 'TikTok', top: 0.06, right: 0.12, bottom: 0.17, left: 0.06 },
  reels: { label: 'Reels', top: 0.14, right: 0.06, bottom: 0.35, left: 0.06 },
  stories: { label: 'Stories', top: 0.13, right: 0, bottom: 0.13, left: 0 },
}

/** What to keep clear in the chosen format, if anything. */
export const guideOf = (s: Settings) => (s.format === 'story' && s.guide !== 'off' ? GUIDES[s.guide] : null)

/** Longest video, in seconds */
const LONGEST = 60

/** How many loops fit in a video at most. */
export const mostRepeats = ({ loop }: Pick<Settings, 'loop'>) => Math.max(1, Math.min(20, Math.floor(LONGEST / loop)))

export const seconds = (n: number) => `${Number(n.toFixed(1))} s`

export const repeatsOf = (s: Settings) => Math.min(s.repeats, mostRepeats(s))
