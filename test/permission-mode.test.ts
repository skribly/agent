/*
 * Tests of the four session permission modes: migration from the old allowEdits flag, which modes an
 * agent actually offers, the flags each of them gets, and cycling with the shortcut.
 */
import { describe, expect, it } from 'vitest'
import {
  allowsEdits,
  availableModes,
  claudePermissionFlag,
  fitPermissionMode,
  fromAllowEdits,
  nextPermissionMode,
  normalizePermissionMode,
  resolvePermissionMode,
  startingMode
} from '@shared/permission-mode'
import { agentSpec } from '../src/main/services/agents'

describe('normalize and migrate', () => {
  it('keeps a known mode and falls back otherwise', () => {
    expect(normalizePermissionMode('full')).toBe('full')
    expect(normalizePermissionMode('nope')).toBe('accept-edits')
  })

  it('rebuilds a mode from the older allowEdits flag', () => {
    expect(fromAllowEdits(true)).toBe('accept-edits')
    expect(fromAllowEdits(false)).toBe('supervised')
    expect(resolvePermissionMode({ permissionMode: 'full', allowEdits: false })).toBe('full')
    expect(resolvePermissionMode({ allowEdits: false })).toBe('supervised')
    expect(resolvePermissionMode(undefined)).toBe('accept-edits')
  })
})

describe('availability and flags', () => {
  it('offers only the modes that the agent has', () => {
    expect(availableModes('claude')).toEqual(['supervised', 'accept-edits', 'auto', 'full'])
    expect(availableModes('cursor')).toEqual(['supervised', 'accept-edits', 'auto', 'full'])
    expect(availableModes('antigravity')).toEqual(['supervised', 'accept-edits', 'auto', 'full'])
    expect(availableModes('codex')).toEqual(['supervised', 'accept-edits', 'full'])
    expect(availableModes('gemini')).toEqual(['supervised', 'accept-edits'])
    expect(allowsEdits('supervised')).toBe(false)
    expect(allowsEdits('full')).toBe(true)
  })

  it('lowers a mode the agent does not have, and never raises one', () => {
    expect(fitPermissionMode('auto', 'codex')).toBe('accept-edits')
    expect(fitPermissionMode('full', 'gemini')).toBe('accept-edits')
    expect(fitPermissionMode('supervised', 'amp')).toBe('supervised')
    expect(fitPermissionMode('auto', 'cursor')).toBe('auto')
  })

  it('starts Cursor and Antigravity in auto, where they may run commands, and the others in accept edits', () => {
    expect(startingMode('cursor')).toBe('auto')
    expect(startingMode('antigravity')).toBe('auto')
    expect(startingMode('claude')).toBe('accept-edits')
    expect(startingMode()).toBe('accept-edits')
  })

  it('asks Antigravity for a short text without the plan mode, which answers with a plan and no text', () => {
    expect(agentSpec('antigravity').headlessArgs('hi', false)).toEqual(['-p', 'hi', '--output-format', 'stream-json'])
  })

  it.each([
    ['cursor', 'supervised', ['--mode', 'ask']],
    ['cursor', 'accept-edits', []],
    ['cursor', 'auto', ['--auto-review']],
    ['cursor', 'full', ['--force']],
    ['antigravity', 'supervised', ['--mode', 'plan']],
    ['antigravity', 'accept-edits', ['--mode', 'accept-edits']],
    ['antigravity', 'auto', ['--mode', 'auto']],
    ['antigravity', 'full', ['--dangerously-skip-permissions']],
    ['codex', 'supervised', ['--sandbox', 'read-only']],
    ['codex', 'accept-edits', ['--sandbox', 'workspace-write']],
    ['codex', 'full', ['--dangerously-bypass-approvals-and-sandbox']]
  ] as const)('runs %s in %s with the flags of that mode', (agent, mode, flags) => {
    const args = agentSpec(agent).headlessArgs('hi', allowsEdits(mode), undefined, mode)
    const known = /^--(mode|auto-review|force|sandbox|dangerously.*)$/
    expect(args.filter((a, i) => known.test(a) || (i > 0 && /^--(mode|sandbox)$/.test(args[i - 1])))).toEqual(flags)
  })

  it('maps Claude Code onto default, acceptEdits and bypassPermissions', () => {
    expect(claudePermissionFlag('supervised')).toBe('default')
    expect(claudePermissionFlag('accept-edits')).toBe('acceptEdits')
    expect(claudePermissionFlag('full')).toBe('bypassPermissions')
    expect(claudePermissionFlag('auto')).toBe('auto')
  })

  it('cycles only through the modes the agent can actually use', () => {
    expect(nextPermissionMode('supervised', 'claude')).toBe('accept-edits')
    expect(nextPermissionMode('accept-edits', 'claude')).toBe('auto')
    expect(nextPermissionMode('full', 'claude')).toBe('supervised')
    expect(nextPermissionMode('full', 'codex')).toBe('supervised')
    expect(nextPermissionMode('auto', 'codex')).toBe('supervised')
  })
})
