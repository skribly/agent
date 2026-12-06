/*
 * Tests scratch chats: the folder name and attaching to a project.
 */
import { describe, expect, it } from 'vitest'
import { attachPatch, scratchName, scratchTitle } from '../src/shared/scratch-chat'

describe('scratch chat', () => {
  it('names the folder by time and a safe suffix', () => {
    expect(scratchName(new Date(2026, 11, 6, 9, 5, 3), 'ab/../c9')).toBe('20261206-090503-abc9')
    expect(scratchName(new Date(2026, 0, 1, 0, 0, 0), '..')).toBe('20260101-000000-x')
  })
  it('titles scratch chats', () => {
    expect(scratchTitle(2)).toBe('Szkic 2')
  })
  it('moves the chat to the project and replays the history', () => {
    expect(attachPatch({ id: 'p1', path: '/work/p1' })).toEqual({
      projectId: 'p1',
      cwd: '/work/p1',
      scratch: false,
      sessionId: undefined,
      forked: true
    })
  })
})

describe('unusedScratch', () => {
  it('lists only scratch folders no chat uses', async () => {
    const { unusedScratch } = await import('../src/shared/scratch-chat')
    const names = ['20261206-090503-abc9', '20261206-090504-zz', 'notes', '..']
    expect(unusedScratch(names, ['/data/scratch/20261206-090503-abc9/'], '/data/scratch')).toEqual([
      '20261206-090504-zz'
    ])
  })
})
