/*
 * Tests of the instruction for chat titles: the saved instruction is trimmed, flattened to one line and capped, an
 * empty one is dropped, and the title request adds the instruction after the usual system text.
 */
import { describe, expect, it } from 'vitest'
import { TITLE_INSTRUCTION_MAX, normalizeTitleInstruction, titleRequest } from '../src/shared/short-text'

const system = (request: Record<string, unknown>): string =>
  (request.messages as { role: string; content: string }[])[0].content

describe('instruction for chat titles', () => {
  it('cleans the saved instruction', () => {
    expect(normalizeTitleInstruction('  start with\nthe project ')).toBe('start with the project')
    expect(normalizeTitleInstruction('   ')).toBeUndefined()
    expect(normalizeTitleInstruction(42)).toBeUndefined()
    expect(normalizeTitleInstruction('x'.repeat(900))).toHaveLength(TITLE_INSTRUCTION_MAX)
  })
  it('adds the instruction to the title request', () => {
    const model = { url: 'http://localhost:11434/v1', model: 'llama3.2' }
    const plain = system(titleRequest(model, 'q', 'a'))
    expect(plain.endsWith('Reply with the title only.')).toBe(true)
    expect(system(titleRequest(model, 'q', 'a', 'In English.'))).toBe(`${plain} In English.`)
    expect(system(titleRequest(model, 'q', 'a', '  '))).toBe(plain)
  })
})
