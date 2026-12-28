/*
 * The worker that draws Mermaid diagrams, one at a time, away from the window's own thread (mermaid.ts starts it and
 * stops it when a diagram takes too long).
 */
import { drawMermaid, type DrawAnswer, type DrawJob } from './mermaid-draw'

const answer = (result: DrawAnswer): void => self.postMessage(result, { transfer: [] })

self.addEventListener('message', ({ data }: MessageEvent<DrawJob>) => {
  drawMermaid(data.source, data.dark).then(
    (svg) => answer({ id: data.id, svg }),
    (error: unknown) =>
      answer({ id: data.id, error: (error instanceof Error ? error.message : String(error)).split('\n')[0] })
  )
})
