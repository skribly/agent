/*
 * Tests of a chat goal: parsing a stored value, ignoring an empty one, and
 * prepending an active goal to the prompt that goes to the agent.
 */
import { describe, expect, it } from 'vitest'
import { parseChatGoal, withGoal } from '../src/shared/chat-goal'

describe('chat goal', () => {
  it('parses a stored goal and drops an empty or broken value', () => {
    expect(parseChatGoal({ text: '  Ship the patch  ', status: 'paused' })).toEqual({
      text: 'Ship the patch',
      status: 'paused'
    })
    expect(parseChatGoal({ text: '  ', status: 'active' })).toBeUndefined()
    expect(parseChatGoal(null)).toBeUndefined()
    expect(parseChatGoal({ text: 'Go', status: 'nope' })?.status).toBe('active')
  })

  it('prepends only an active goal to the prompt', () => {
    expect(withGoal('Do the tests.', { text: 'Ship the patch', status: 'active' })).toBe(
      'Current goal (keep working toward this until it is met, paused or cleared):\nShip the patch\n\nDo the tests.'
    )
    expect(withGoal('Do the tests.', { text: 'Ship the patch', status: 'paused' })).toBe('Do the tests.')
    expect(withGoal('Do the tests.', { text: 'Ship the patch', status: 'met' })).toBe('Do the tests.')
    expect(withGoal('Do the tests.')).toBe('Do the tests.')
  })
})
