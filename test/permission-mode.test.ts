/*
 * Tests of the four session permission modes: migration from the old allowEdits flag, which modes an
 * agent actually offers, the Claude Code --permission-mode flag, and cycling with the shortcut.
 */
import { describe, expect, it } from 'vitest'
import {
  allowsEdits,
  availableModes,
  claudePermissionFlag,
  fromAllowEdits,
  modeAvailable,
  nextPermissionMode,
  normalizePermissionMode,
  resolvePermissionMode
} from '@shared/permission-mode'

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
  it('offers auto only for Antigravity, and only Claude Code offers full access', () => {
    expect(availableModes('claude')).toEqual(['supervised', 'accept-edits', 'full'])
    expect(availableModes('codex')).toEqual(['supervised', 'accept-edits'])
    expect(modeAvailable('auto', 'claude')).toBe(false)
    expect(availableModes('antigravity')).toEqual(['supervised', 'accept-edits', 'auto'])
    expect(modeAvailable('full', 'codex')).toBe(false)
    expect(allowsEdits('supervised')).toBe(false)
    expect(allowsEdits('full')).toBe(true)
  })

  it('maps Claude Code onto default, acceptEdits and bypassPermissions', () => {
    expect(claudePermissionFlag('supervised')).toBe('default')
    expect(claudePermissionFlag('accept-edits')).toBe('acceptEdits')
    expect(claudePermissionFlag('full')).toBe('bypassPermissions')
    expect(claudePermissionFlag('auto')).toBe('acceptEdits')
  })

  it('cycles only through the modes the agent can actually use', () => {
    expect(nextPermissionMode('supervised', 'claude')).toBe('accept-edits')
    expect(nextPermissionMode('accept-edits', 'claude')).toBe('full')
    expect(nextPermissionMode('full', 'claude')).toBe('supervised')
    expect(nextPermissionMode('accept-edits', 'codex')).toBe('supervised')
    expect(nextPermissionMode('auto', 'codex')).toBe('supervised')
  })
})
