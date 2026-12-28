/*
 * Tests of the row that shows a model or effort switch in the chat: it names the old and the new value, calls an empty
 * value the default, says nothing when nothing changed, and stays visible when the agent work is hidden.
 */
import { describe, expect, it } from 'vitest'
import { modelChangeText } from '../src/shared/model-change'
import { quietRows } from '../src/shared/chat-activity'

describe('model and effort change row', () => {
  it('names the switch', () => {
    expect(modelChangeText({ model: 'sonnet' }, { model: 'opus' })).toBe('Model: sonnet → opus')
    expect(modelChangeText({}, { model: 'opus' })).toBe('Model: domyślny → opus')
    expect(modelChangeText({ effort: 'high' }, { effort: undefined })).toBe('Wysiłek: high → domyślny')
  })
  it('says nothing when nothing changed', () => {
    expect(modelChangeText({ model: 'opus' }, { model: 'opus' })).toBeUndefined()
    expect(modelChangeText({ model: 'opus' }, {})).toBeUndefined()
  })
  it('stays visible when the agent work is hidden', () => {
    expect(
      quietRows([
        { role: 'tool', text: 'read' },
        { role: 'tool', text: 'Model: a → b', change: true }
      ])
    ).toEqual([
      { kind: 'tools', from: 0, count: 1 },
      { kind: 'message', index: 1 }
    ])
  })
})
