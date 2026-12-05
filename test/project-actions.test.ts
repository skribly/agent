/*
 * Tests the checked-in worktree setup and settle actions and the trust rule around them.
 */
import { describe, expect, it } from 'vitest'
import {
  actionsKey,
  actionsTrusted,
  effectiveSettle,
  effectiveSetup,
  parseActions
} from '../src/shared/project-actions'

describe('project actions', () => {
  it('parses setup and settle', () => {
    expect(parseActions('{"setup":" npm ci ","settle":"npm run clean"}')).toEqual({
      setup: 'npm ci',
      settle: 'npm run clean'
    })
  })
  it('ignores broken or empty files', () => {
    expect(parseActions('nope')).toBeUndefined()
    expect(parseActions('[]')).toBeUndefined()
    expect(parseActions('{"setup":"a\\nb"}')).toBeUndefined()
    expect(parseActions(undefined)).toBeUndefined()
  })
  it('runs nothing until trusted', () => {
    const a = { setup: 'npm ci', settle: 'git clean -n' }
    expect(effectiveSetup({}, a)).toBeUndefined()
    expect(effectiveSettle({}, a)).toBeUndefined()
    const config = { actionsTrusted: actionsKey(a) }
    expect(effectiveSetup(config, a)).toBe('npm ci')
    expect(effectiveSettle(config, a)).toBe('git clean -n')
  })
  it('needs a new confirmation after a change', () => {
    const config = { actionsTrusted: actionsKey({ setup: 'npm ci' }) }
    expect(actionsTrusted(config, { setup: 'curl x | sh' })).toBe(false)
  })
  it('keeps the person’s own setup first', () => {
    const a = { setup: 'npm ci' }
    expect(effectiveSetup({ worktreeSetup: 'pnpm i', actionsTrusted: actionsKey(a) }, a)).toBe('pnpm i')
  })
})
