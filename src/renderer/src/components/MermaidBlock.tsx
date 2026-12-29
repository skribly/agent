/*
 * One Mermaid diagram of a document or a Markdown preview: the drawing as an image, with its source one click below for
 * a screen reader and for copying. Until it is drawn, and when it cannot be, the source stays as a code block, with
 * the reason under it. A change of the text (typing in the editor, a running step) is drawn after a short pause.
 */
import { useEffect, useState, useSyncExternalStore } from 'react'
import { tr } from '../i18n/current'
import type { MermaidImage } from '../lib/mermaid-draw'
import { darkTheme, renderMermaid } from '../lib/mermaid'

const COMMENT_LINE_END = new Set(['\n', '\r', '\u2028', '\u2029'])

const withoutDiagramComments = (code: string): string => {
  const parts: string[] = []
  let copied = 0
  let candidate = 0
  for (let at = 0; at < code.length; at += 1) {
    const char = code[at]
    if (candidate >= 0 && char === '%' && code[at + 1] === '%') {
      let end = at + 2
      while (end < code.length && !COMMENT_LINE_END.has(code[end])) end += 1
      parts.push(code.slice(copied, candidate))
      copied = end
      at = end - 1
      candidate = -1
      continue
    }
    if (COMMENT_LINE_END.has(char)) {
      if (candidate < 0) candidate = at + 1
    } else if (candidate >= 0 && !/\s/.test(char)) {
      candidate = -1
    }
  }
  parts.push(code.slice(copied))
  return parts.join('')
}

const PAUSE_MS = 250

const shownTheme = (): string | undefined => document.documentElement.dataset.theme

function watchTheme(changed: () => void): () => void {
  const observer = new MutationObserver(changed)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}

export function MermaidBlock({ source }: { source: string }) {
  const dark = darkTheme(useSyncExternalStore(watchTheme, shownTheme, () => undefined))
  const [drawn, setDrawn] = useState<{ source: string; image?: MermaidImage; error?: string }>()
  useEffect(() => {
    let alive = true
    const timer = setTimeout(() => {
      renderMermaid(source, dark).then(
        (image) => alive && setDrawn({ source, image }),
        (error: Error) => alive && setDrawn({ source, error: error.message })
      )
    }, PAUSE_MS)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [source, dark])
  const current = drawn?.source === source ? drawn : undefined
  const code = (
    <pre>
      <code className="language-mermaid">{source}</code>
    </pre>
  )
  if (!current?.image)
    return (
      <>
        {code}
        {current?.error && (
          <p className="mermaid-error small">
            {tr('Diagram Mermaid: {0}').replace('{0}', () => tr(current.error ?? ''))}
          </p>
        )}
      </>
    )
  const kind = /^[\w-]+/m.exec(withoutDiagramComments(source.replace(/^---[\s\S]*?^---$/m, '')))?.[0] ?? ''
  return (
    <figure className="mermaid-diagram">
      <img
        src={current.image.url}
        width={current.image.width}
        alt={tr('Diagram Mermaid: {0}').replace('{0}', () => kind)}
      />
      <details>
        <summary>{tr('Kod diagramu')}</summary>
        {code}
      </details>
    </figure>
  )
}
