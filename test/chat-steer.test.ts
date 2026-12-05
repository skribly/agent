/*
 * Tests of steering a follow-up into a running turn: inject only when the
 * agent accepts it, otherwise the message stays on the existing chat queue.
 */
import { describe, expect, it } from 'vitest'
import { decideSteer, steerEnabled, steerQueueHint } from '../src/shared/chat-steer'

describe('chat steer', () => {
  it('sends when the chat is idle, and injects only when the turn accepts it', () => {
    expect(decideSteer({ busy: false })).toEqual({ action: 'send', reason: 'send' })
    expect(decideSteer({ busy: true, injectable: true })).toEqual({ action: 'inject', reason: 'injected' })
    expect(decideSteer({ busy: true })).toEqual({ action: 'queue', reason: 'queued-unsupported' })
    expect(decideSteer({ busy: true, steer: false })).toEqual({ action: 'queue', reason: 'queued-off' })
    expect(steerEnabled(undefined)).toBe(true)
    expect(steerEnabled(false)).toBe(false)
  })

  it('explains why a follow-up went to the queue', () => {
    expect(steerQueueHint('queued-unsupported')).toMatch(/nie jest dostępne/)
    expect(steerQueueHint('queued-off')).toMatch(/wyłączone/)
    expect(steerQueueHint('injected')).toBeUndefined()
  })
})
