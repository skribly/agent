/*
 * kindOfProgram (src/main/services/importers/layout.ts) maps the program a Herdr pane runs to an agent kind. A program
 * named like a property of Object.prototype, such as `constructor`, is not an agent and must read as `shell`.
 */
import { describe, expect, it } from 'vitest'
import { kindOfProgram } from '../src/main/services/importers/layout'

describe('kindOfProgram', () => {
  it('maps known programs and falls back to shell', () => {
    expect(kindOfProgram('claude')).toBe('claude')
    expect(kindOfProgram('/usr/local/bin/cursor-agent')).toBe('cursor')
    expect(kindOfProgram('gh')).toBe('copilot')
    expect(kindOfProgram('zsh')).toBe('shell')
    expect(kindOfProgram(undefined)).toBe('shell')
  })

  it('reads a program named like a property of Object.prototype as shell', () => {
    for (const name of ['constructor', '__proto__', 'hasOwnProperty', 'valueOf', '/usr/bin/constructor']) {
      expect(kindOfProgram(name)).toBe('shell')
    }
  })
})
