/*
 * Agent CLI updates: the npm package taken from the install command, the update command, and the version comparison.
 */
import { describe, expect, it } from 'vitest'
import { isNewer, npmPackageOf, updateCommandOf } from '../src/shared/cli-update'

describe('cli update', () => {
  it('reads the npm package and picks the update command', () => {
    expect(npmPackageOf('npm install -g @anthropic-ai/claude-code')).toBe('@anthropic-ai/claude-code')
    expect(npmPackageOf('curl -fsSL https://example.com/install | sh')).toBeUndefined()
    expect(updateCommandOf('npm install -g @anthropic-ai/claude-code', 'claude')).toBe('claude update')
    expect(updateCommandOf('npm install -g @openai/codex', 'codex')).toBe('npm install -g @openai/codex')
    expect(updateCommandOf('brew install charmbracelet/tap/crush', 'crush')).toBe(
      'brew upgrade charmbracelet/tap/crush'
    )
  })

  it('treats a later version as newer and ignores junk', () => {
    expect(isNewer('1.2.3', '1.2.4')).toBe(true)
    expect(isNewer('1.2.3', '1.2.3')).toBe(false)
    expect(isNewer('2.0.0', '1.9.9')).toBe(false)
    expect(isNewer('1.0', '1.0.1')).toBe(true)
    expect(isNewer('not-a-version', '1.0.0')).toBe(false)
  })
})
