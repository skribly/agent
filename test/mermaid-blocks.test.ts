/*
 * Verifies Mermaid fenced-block extraction and diagram header validation
 * across Markdown documents.
 */

import { describe, expect, it } from 'vitest'
import { detectMermaidDiagramType, splitMermaidBlocks } from '../src/shared/mermaid-blocks'

describe('mermaid-blocks', () => {
  it('splits Markdown around fenced mermaid blocks and identifies supported headers', () => {
    const md = ['Intro text', '```mermaid', 'flowchart TD', '  A --> B', '```', 'Footer text'].join('\n')

    const segments = splitMermaidBlocks(md)
    expect(segments).toHaveLength(3)
    expect(segments[0]).toEqual({ kind: 'markdown', text: 'Intro text\n' })
    expect(segments[1]).toEqual({
      kind: 'mermaid',
      source: 'flowchart TD\n  A --> B',
      diagramType: 'flowchart',
      supported: true
    })
    expect(detectMermaidDiagramType('unknownDiagram\n  a -> b').supported).toBe(false)
  })
})
