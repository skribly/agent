/*
 * Verifies opening a queued message with attachments for editing, preserving
 * queue order on save, and removing empty edited entries.
 */

import { describe, expect, it } from 'vitest'
import { applyQueuedMessageEdit, beginQueuedMessageEdit, type QueuedMessage } from '../src/shared/queued-message-edit'

describe('queued-message-edit', () => {
  const queue: QueuedMessage[] = [
    {
      id: 'q1',
      text: 'Run tests',
      attachments: [{ id: 'a1', name: 'log.txt', path: '/tmp/log.txt' }],
      createdAt: 100
    },
    { id: 'q2', text: 'Push branch', attachments: [], createdAt: 200 }
  ]

  it('clones a queued message into a draft and updates it in place', () => {
    const draft = beginQueuedMessageEdit(queue, 'q1')
    if (!draft) throw new Error('expected draft')
    draft.text = 'Run unit and lint tests'
    draft.attachments.push({ id: 'a2', name: 'spec.md', path: '/tmp/spec.md' })

    const updated = applyQueuedMessageEdit(queue, draft, 500)
    expect(updated.map((q) => q.id)).toEqual(['q1', 'q2'])
    expect(updated[0].text).toBe('Run unit and lint tests')
    expect(updated[0].attachments).toHaveLength(2)
    expect(updated[0].updatedAt).toBe(500)
  })

  it('removes a queued entry when edited to empty text with no attachments', () => {
    const updated = applyQueuedMessageEdit(queue, { messageId: 'q2', text: '   ', attachments: [] })
    expect(updated.map((q) => q.id)).toEqual(['q1'])
  })
})
