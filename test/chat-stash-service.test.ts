/*
 * Tests the main-process store of stashed chat drafts on an in-memory data folder: a saved draft gets an id and a
 * time and is listed, an empty draft is refused with a plain message, and removing one keeps the others.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const files = new Map<string, unknown>()

vi.mock('../src/main/store', () => ({
  readJson: <T>(name: string, fallback: T): T => (files.has(name) ? (files.get(name) as T) : fallback),
  writeJson: <T>(name: string, value: T): T => (files.set(name, JSON.parse(JSON.stringify(value))), value)
}))

const { chatStashList, chatStashRemove, chatStashSave } = await import('../src/main/services/chat-stash')

beforeEach(() => files.clear())

describe('chat stash service', () => {
  it('saves a draft with an id and a time and lists it', () => {
    const item = chatStashSave({ text: 'Check the cart totals', files: ['/p/a.ts'], chatId: 'c1' })
    expect(item.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(Number.isNaN(Date.parse(item.savedAt))).toBe(false)
    expect(chatStashList().map((s) => s.text)).toContain('Check the cart totals')
    expect(chatStashList()[0]?.chatId).toBe('c1')
  })

  it('refuses an empty draft', () => {
    expect(() => chatStashSave({ text: '   ' })).toThrow(/pustego szkicu/)
    expect(chatStashList()).toEqual([])
  })

  it('removes one draft and keeps the others', () => {
    const a = chatStashSave({ text: 'first' })
    const b = chatStashSave({ text: 'second' })
    expect(chatStashRemove(a.id).map((s) => s.id)).toEqual([b.id])
    expect(chatStashList().map((s) => s.id)).toEqual([b.id])
  })
})
