/*
 * Tests of the stored per-agent consent that gates reads of an agent's history files: a malformed value is treated as
 * not yet asked, only a yes opens that agent's roots, and agents without a yes are listed as withheld.
 */
import { describe, expect, it } from 'vitest'
import { HISTORY_AGENTS } from '../src/shared/history'
import {
  DEFAULT_HISTORY_CONSENT,
  consentState,
  historyRootsFor,
  normalizeHistoryConsent,
  usageRootsFor,
  readsAny,
  withheldAgents
} from '../src/shared/history-consent'

const defaults = { claude: ['/c'], codex: ['/x'], copilot: ['/p'] }

describe('history consent', () => {
  it('treats a missing or malformed value as not yet asked', () => {
    expect(normalizeHistoryConsent(undefined)).toEqual(DEFAULT_HISTORY_CONSENT)
    expect(normalizeHistoryConsent('yes')).toEqual({})
    expect(normalizeHistoryConsent({ claude: 'yes', gemini: true, codex: false })).toEqual({ codex: false })
    expect(consentState({}, 'claude')).toBe('unasked')
  })

  it('keeps only true and false answers for the history agents', () => {
    const consent = normalizeHistoryConsent({ claude: true, codex: false, copilot: true, cursor: true })
    expect(consent).toEqual({ claude: true, codex: false, copilot: true })
    expect(consentState(consent, 'claude')).toBe('allowed')
    expect(consentState(consent, 'codex')).toBe('refused')
    expect(consentState(consent, 'copilot')).toBe('allowed')
  })

  it('opens only the roots of agents who were allowed', () => {
    const consent = { claude: true, codex: false }
    expect(usageRootsFor(consent)).toEqual({ claudeRoots: undefined, codexRoots: [], copilotRoots: [] })
    expect(historyRootsFor(consent, defaults)).toEqual({ claude: ['/c'], codex: [], copilot: [] })
    expect(withheldAgents(consent)).toEqual(['codex', 'copilot'])
    expect(withheldAgents({ claude: true, codex: true, copilot: true })).toEqual([])
    expect(withheldAgents({})).toEqual([...HISTORY_AGENTS])
    expect([{}, { claude: false }, undefined].map(readsAny)).toEqual([false, false, false])
    expect(readsAny({ claude: false, codex: true })).toBe(true)
  })
})
