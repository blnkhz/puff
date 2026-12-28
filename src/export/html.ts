import type { AsciiEngine } from '../engine/AsciiEngine'
import { stillPhase } from '../engine/puff'
import { fontStack } from '../fonts'
import type { Settings } from '../settings'
import type { ExportControl } from '../studio'
import { extend, toRows, type Crop } from './text'

const escape = (c: string) => (c === '<' ? '&lt;' : c === '>' ? '&gt;' : c === '&' ? '&amp;' : c)
const escapeAttr = (s: string) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`)

/** One self-contained page that plays the loop as real text. */
export async function makeHtml(
  engine: AsciiEngine,
  s: Settings,
  title: string,
  { signal, progress }: ExportControl,
): Promise<string> {
  const fps = Math.min(s.fps, 20)
  const background = s.exportBackground
  const flat =
    s.colorMode === 'solid' &&
    s.shadowFade === 0 &&
    s.trails === 0 &&
    !(background && s.backdrop.trim())
  const frames: { rows: string[][]; colors: string[][] | null }[] = []
  let crop: Crop | null = null

  const hex = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16))
  const paper = hex(s.paper)

  await engine.exportLoop(
    fps,
    (i, count) => {
      const cells = engine.read(!flat)
      const rows = toRows(cells)
      let colors: string[][] | null = null
      if (cells.colors) {
        colors = []
        for (let y = cells.rows - 1; y >= 0; y--) {
          const row: string[] = []
          for (let x = 0; x < cells.cols; x++) {
            const o = (y * cells.cols + x) * 4
            const a = cells.colors[o + 3] / 255
            // 4 bits per channel keeps runs long and the file small.
            row.push(
              '#' +
                [0, 1, 2]
                  .map((c) =>
                    Math.round((cells.colors![o + c] * a + paper[c] * (1 - a)) / 17).toString(16),
                  )
                  .join(''),
            )
          }
          colors.push(row)
        }
      }
      crop = extend(crop, rows)
      frames.push({ rows, colors })
      progress((i + 1) / count)
    },
    { signal, backing: background ? 'screen' : 'clear' },
  )
  if (!crop) throw new Error('There is nothing on screen to export')
  const { x0, x1, y0, y1 } = crop as Crop

  // Many rows repeat between frames, so store each distinct one once.
  const lines: string[] = []
  const lineIndex = new Map<string, number>()
  const order = frames.map(({ rows, colors }) =>
    rows.slice(y0, y1 + 1).map((row, r) => {
      let html = ''
      let open = ''
      const end = row.findLastIndex((c) => c !== ' ')
      for (let x = x0; x <= Math.min(x1, end); x++) {
        const color = colors?.[y0 + r][x]
        if (color && row[x] !== ' ' && color !== open) {
          html += `${open ? '</b>' : ''}<b style="color:${color}">`
          open = color
        }
        html += escape(row[x])
      }
      if (open) html += '</b>'
      let id = lineIndex.get(html)
      if (id === undefined) {
        id = lines.push(html) - 1
        lineIndex.set(html, id)
      }
      return id
    }),
  )

  // Keep "</script>" and friends from ending the script early.
  const json = (v: unknown) => JSON.stringify(v).replace(/</g, '\\u003c')
  const cols = x1 - x0 + 1
  const rows = y1 - y0 + 1
  const lineHeight = 1.2 * s.lineHeight
  // Fits small windows and frames both ways. Without the font, others are a little wider than 0.6.
  const fit = `${(100 / (cols * 0.62 * s.letterSpacing)).toFixed(4)}vw, ${(100 / (rows * lineHeight)).toFixed(4)}vh`
  const still = Math.floor(order.length * stillPhase(s))

  return `<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>${escapeAttr(title)}</title>
<style>
  html, body { height: 100%; margin: 0; background: ${background ? s.paper : 'transparent'}; }
  body { display: grid; place-items: center; overflow: hidden; }
  pre {
    margin: 0;
    color: ${s.ink};
    font-family: ${fontStack(s.font)};
    font-weight: ${s.fontWeight};
    font-size: min(${s.fontSize}px, ${fit});
    line-height: ${lineHeight.toFixed(3)};
    letter-spacing: ${((s.letterSpacing - 1) * 0.6).toFixed(3)}em;
    font-variant-ligatures: none;
    width: max-content;
  }
  b { font-weight: inherit; }
</style>
<pre role="img" aria-label="${escapeAttr(title)}"></pre>
<script>
  const lines = ${json(lines)};
  const frames = ${json(order)};
  const fps = ${fps};
  const pre = document.querySelector('pre');
  const show = (i) => { pre.innerHTML = frames[i].map((n) => lines[n]).join('\\n'); };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    show(${still});
  } else {
    let shown = -1;
    requestAnimationFrame(function tick(now) {
      const i = Math.floor((now / 1000) * fps) % frames.length;
      if (i !== shown) show((shown = i));
      requestAnimationFrame(tick);
    });
  }
</script>
</html>
`
}
