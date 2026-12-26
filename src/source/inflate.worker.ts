import { inflate, type InflateOptions, type InflatedShape, type Raster } from './inflate'

export interface InflateRequest {
  id: number
  raster: Raster
  options: InflateOptions
}

export interface InflateReply {
  id: number
  shape: InflatedShape | null
  error?: string
}

const post = self.postMessage.bind(self) as (m: InflateReply, o?: StructuredSerializeOptions) => void

self.onmessage = (e: MessageEvent<InflateRequest>) => {
  const { id, raster, options } = e.data
  try {
    const shape = inflate(raster, options)
    post(
      { id, shape },
      shape
        ? {
            transfer: [
              shape.xy.buffer,
              shape.p.buffer,
              shape.grad.buffer,
              shape.rgb.buffer,
              ...(shape.letters ? [shape.letters.buffer] : []),
              shape.tris.buffer,
              shape.rim.buffer,
            ],
          }
        : undefined,
    )
  } catch (err) {
    post({ id, shape: null, error: err instanceof Error ? err.message : String(err) })
  }
}
