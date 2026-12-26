import type { AsciiEngine } from '../engine/AsciiEngine'
import type { ExportControl } from '../studio'

const MAX_WIDTH = 3840

/** Encodes the loop frame by frame, so the file is smooth even if the preview isn't. */
export async function makeVideo(
  engine: AsciiEngine,
  fps: number,
  repeats: number,
  { signal, progress }: ExportControl,
): Promise<{ blob: Blob; width: number; height: number }> {
  if (!('VideoEncoder' in window)) {
    throw new Error("This browser can't encode video. Chrome, Edge and recent Safari can.")
  }
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_VERY_HIGH, getFirstEncodableVideoCodec } =
    await import('mediabunny')

  // Video sizes must be even, and very wide canvases exceed what encoders accept.
  const { picture } = engine
  const scale = Math.min(1, MAX_WIDTH / picture.width)
  const width = Math.floor((picture.width * scale) / 2) * 2
  const height = Math.floor((picture.height * scale) / 2) * 2
  const frame = new OffscreenCanvas(width, height)
  const ctx = frame.getContext('2d', { alpha: false })!

  const codec = await getFirstEncodableVideoCodec(['avc', 'hevc', 'av1', 'vp9'], { width, height })
  if (!codec) throw new Error(`This browser has no encoder for ${width} × ${height} video`)

  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() })
  const source = new CanvasSource(frame, { codec, bitrate: QUALITY_VERY_HIGH })
  output.addVideoTrack(source, { frameRate: fps })
  await output.start()
  try {
    await engine.exportLoop(
      fps,
      async (i, count) => {
        ctx.drawImage(engine.canvas, 0, 0, engine.canvas.width * scale, engine.canvas.height * scale)
        await source.add(i / fps, 1 / fps)
        progress((i + 1) / count)
      },
      { signal, repeats },
    )
    await output.finalize()
  } catch (err) {
    await output.cancel().catch(() => {})
    throw err
  }
  return { blob: new Blob([output.target.buffer!], { type: 'video/mp4' }), width, height }
}
