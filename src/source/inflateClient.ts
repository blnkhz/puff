import type { InflateOptions, InflatedShape, Raster } from './inflate'
import type { InflateReply, InflateRequest } from './inflate.worker'

/** Runs the solver off the main thread. Only the newest request matters, older ones resolve to 'stale'. */
export class InflateClient {
  private worker = new Worker(new URL('./inflate.worker.ts', import.meta.url), { type: 'module' })
  private nextId = 0
  private running: { id: number; done: (r: InflateReply | 'stale') => void } | null = null
  private queued: { req: InflateRequest; done: (r: InflateReply | 'stale') => void } | null = null

  constructor() {
    this.worker.onmessage = (e: MessageEvent<InflateReply>) => {
      const job = this.running
      this.running = null
      job?.done(this.queued ? 'stale' : e.data)
      this.pump()
    }
    this.worker.onerror = (e) => {
      const job = this.running
      this.running = null
      job?.done({ id: job.id, shape: null, error: e.message || 'The inflate worker failed' })
      this.pump()
    }
  }

  async run(raster: Raster, options: InflateOptions): Promise<InflatedShape | null | 'stale'> {
    const reply = await new Promise<InflateReply | 'stale'>((done) => {
      this.queued?.done('stale')
      this.queued = { req: { id: ++this.nextId, raster, options }, done }
      this.pump()
    })
    if (reply === 'stale') return reply
    if (reply.error) throw new Error(reply.error)
    return reply.shape
  }

  private pump() {
    if (this.running || !this.queued) return
    const { req, done } = this.queued
    this.queued = null
    this.running = { id: req.id, done }
    this.worker.postMessage(req)
  }

  dispose() {
    this.worker.terminate()
    this.running?.done('stale')
    this.queued?.done('stale')
    this.running = this.queued = null
  }
}
