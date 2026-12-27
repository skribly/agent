/*
 * Draws Mermaid diagrams in rendered Markdown: a code block marked `mermaid` in a Markdown preview or a document is
 * replaced by the diagram. Mermaid is loaded only when a page has such a block, runs with securityLevel strict, and the
 * SVG it returns is sanitized again before it is shown. A diagram with a syntax error stays a code block, with the
 * error under it.
 */
import DOMPurify from 'dompurify'
import { tr } from '../i18n/current'

export const isMermaidBlock = (lang: string | undefined): boolean => (lang ?? '').trim().toLowerCase() === 'mermaid'

let counter = 0

export async function renderMermaid(source: string, dark: boolean): Promise<string> {
  const mermaid = (await import('mermaid')).default
  mermaid.initialize({ startOnLoad: false, securityLevel: 'strict', theme: dark ? 'dark' : 'default' })
  counter += 1
  const { svg } = await mermaid.render(`skribly-mermaid-${counter}`, source)
  return DOMPurify.sanitize(svg, { USE_PROFILES: { svg: true, svgFilters: true }, ADD_TAGS: ['foreignObject'] })
}

const darkTheme = (): boolean => {
  const bg = getComputedStyle(document.body).backgroundColor
  const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(bg)
  if (!m) return false
  return Number(m[1]) * 0.299 + Number(m[2]) * 0.587 + Number(m[3]) * 0.114 < 128
}

export async function drawMermaidBlocks(root: HTMLElement): Promise<void> {
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('pre > code.language-mermaid'))
  await blocks.reduce(async (previous, code) => {
    await previous
    const pre = code.parentElement
    if (!pre || pre.dataset.mermaid || !pre.isConnected) return
    pre.dataset.mermaid = 'pending'
    try {
      const svg = await renderMermaid(code.textContent ?? '', darkTheme())
      if (!pre.isConnected) return
      const box = document.createElement('div')
      box.className = 'mermaid-diagram'
      box.innerHTML = svg
      pre.replaceWith(box)
    } catch (error) {
      pre.dataset.mermaid = 'error'
      const note = document.createElement('div')
      note.className = 'mermaid-error small'
      note.textContent = tr('Diagram Mermaid: {0}').replace('{0}', (error as Error).message.split('\n')[0])
      pre.after(note)
    }
  }, Promise.resolve())
}
