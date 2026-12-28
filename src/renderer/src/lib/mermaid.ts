/*
 * Draws the Mermaid diagrams of rendered Markdown. The source comes from a file, a tracker or an agent, so it is
 * untrusted: it is drawn in a worker (mermaid.worker.ts) that is loaded with the first diagram and stopped when one
 * diagram takes longer than DRAW_TIMEOUT_MS, so a broken or huge diagram never freezes the window. The result is
 * shown as an SVG inside an image element, where no script, link, style or remote file of it can act on the page.
 */
import { luminance } from '@shared/themes'
import { tokens } from '@skribly/ui/tokens'
import { imageOf, type DrawAnswer, type DrawJob, type MermaidImage } from './mermaid-draw'

export const DRAW_TIMEOUT_MS = 8000

export const isMermaidBlock = (lang: string | undefined): boolean => (lang ?? '').trim().toLowerCase() === 'mermaid'

export const isMermaidClass = (className: string): boolean =>
  className.split(/\s+/).some((name) => name.startsWith('language-') && isMermaidBlock(name.slice('language-'.length)))

export const darkTheme = (name: string | undefined): boolean =>
  name === 'contrast' ? luminance(tokens.contrast.bg) < 0.2 : name === 'dark'

export interface DrawWorker {
  draw: (job: DrawJob) => void
  stop: () => void
}

export type StartWorker = (answer: (result: DrawAnswer) => void, crash: () => void) => DrawWorker

export function createDrawer(start: StartWorker, timeoutMs = DRAW_TIMEOUT_MS) {
  let worker: DrawWorker | undefined
  let waiting: { answer: (result: DrawAnswer) => void; crash: () => void } | undefined
  let queue: Promise<unknown> = Promise.resolve()
  let count = 0
  const drop = () => {
    worker?.stop()
    worker = undefined
  }
  const drawOne = (source: string, dark: boolean): Promise<MermaidImage> =>
    new Promise((resolve, reject) => {
      count += 1
      const id = count
      const fail = (message: string) => {
        clearTimeout(timer)
        waiting = undefined
        reject(new Error(message))
      }
      const timer = setTimeout(() => {
        drop()
        fail('Rysowanie diagramu trwało za długo.')
      }, timeoutMs)
      waiting = {
        crash: () => fail('Nie udało się narysować diagramu.'),
        answer: (result) => {
          if (result.id !== id) return
          if ('error' in result) {
            fail(result.error)
            return
          }
          clearTimeout(timer)
          waiting = undefined
          resolve(imageOf(result.svg))
        }
      }
      worker ??= start(
        (result) => waiting?.answer(result),
        () => {
          drop()
          waiting?.crash()
        }
      )
      worker.draw({ id, source, dark })
    })
  return (source: string, dark: boolean): Promise<MermaidImage> => {
    const next = queue.then(() => drawOne(source, dark))
    queue = next.catch(() => undefined)
    return next
  }
}

export const renderMermaid = createDrawer((answer, crash) => {
  const worker = new Worker(new URL('./mermaid.worker.ts', import.meta.url), { type: 'module' })
  worker.addEventListener('message', ({ data }: MessageEvent<DrawAnswer>) => answer(data))
  worker.addEventListener('error', crash)
  return { draw: (job) => worker.postMessage(job, []), stop: () => worker.terminate() }
})
