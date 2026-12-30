/*
 * Extracts fenced Mermaid diagram blocks from Markdown text, validates
 * supported diagram headers, and splits Markdown into text and diagram segments.
 */

export type MarkdownDiagramSegment =
  { kind: 'markdown'; text: string } | { kind: 'mermaid'; source: string; diagramType: string; supported: boolean }

const SUPPORTED_HEADERS = new Set([
  'flowchart',
  'graph',
  'sequencediagram',
  'statediagram',
  'statediagram-v2',
  'classdiagram',
  'erdiagram',
  'gantt',
  'pie',
  'mindmap',
  'timeline',
  'xychart-beta'
])

const MERMAID_FENCE_RE = /```mermaid\s*\r?\n([\s\S]*?)```/g

export function detectMermaidDiagramType(source: string): { type: string; supported: boolean } {
  const lines = source.split(/\r?\n/)
  for (const raw of lines) {
    const line = raw.trim()
    if (!line || line.startsWith('%%')) continue
    const token = (line.split(/\s+/)[0] ?? '').toLowerCase()
    return {
      type: token || 'unknown',
      supported: SUPPORTED_HEADERS.has(token)
    }
  }
  return { type: 'unknown', supported: false }
}

export function splitMermaidBlocks(markdown: string): MarkdownDiagramSegment[] {
  const segments: MarkdownDiagramSegment[] = []
  let cursor = 0

  for (const match of markdown.matchAll(MERMAID_FENCE_RE)) {
    const start = match.index ?? 0
    if (start > cursor) {
      const text = markdown.slice(cursor, start)
      if (text.trim()) segments.push({ kind: 'markdown', text })
    }
    const source = (match[1] ?? '').trim()
    const { type, supported } = detectMermaidDiagramType(source)
    segments.push({ kind: 'mermaid', source, diagramType: type, supported })
    cursor = start + match[0].length
  }

  if (cursor < markdown.length) {
    const tail = markdown.slice(cursor)
    if (tail.trim()) segments.push({ kind: 'markdown', text: tail })
  }
  return segments
}
