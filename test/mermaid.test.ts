/*
 * Tests of Mermaid diagrams in rendered Markdown: only a code block whose language is mermaid is drawn, whatever the
 * letter case.
 */
import { describe, expect, it } from 'vitest'
import { isMermaidBlock } from '../src/renderer/src/lib/mermaid'

describe('mermaid blocks', () => {
  it('recognises the mermaid language', () => {
    expect(isMermaidBlock('mermaid')).toBe(true)
    expect(isMermaidBlock(' Mermaid ')).toBe(true)
    expect(isMermaidBlock('js')).toBe(false)
    expect(isMermaidBlock(undefined)).toBe(false)
  })
})
