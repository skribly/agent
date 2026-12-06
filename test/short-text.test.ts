/*
 * Tests the optional endpoint for short text: settings, request, answer and when a chat gets a title.
 */
import { describe, expect, it } from 'vitest'
import {
  TITLE_MAX,
  cleanTitle,
  isLocalHost,
  completionsUrl,
  normalizeShortText,
  parseCompletion,
  titleRequest,
  wantsTitle
} from '../src/shared/short-text'

describe('short text model', () => {
  it('keeps only a usable endpoint', () => {
    expect(normalizeShortText({ url: 'http://localhost:11434/v1/', model: ' llama3 ' })).toEqual({
      url: 'http://localhost:11434/v1',
      model: 'llama3'
    })
    expect(normalizeShortText({ url: 'file:///x', model: 'm' })).toBeUndefined()
    expect(normalizeShortText({ url: 'http://u:p@host', model: 'm' })).toBeUndefined()
    expect(normalizeShortText({ url: 'http://localhost', model: '' })).toBeUndefined()
    expect(normalizeShortText(null)).toBeUndefined()
    expect(normalizeShortText({ url: 'https://api.example.com/v1', model: 'm' })).toBeUndefined()
    expect(normalizeShortText({ url: 'http://192.168.1.5:11434', model: 'm' })).toBeUndefined()
    expect(normalizeShortText({ url: 'http://127.0.0.1:1234/v1', model: 'm' })?.url).toBe('http://127.0.0.1:1234/v1')
    expect(normalizeShortText({ url: 'http://[::1]:8080', model: 'm' })).toBeDefined()
    expect(normalizeShortText({ url: 'http://ollama.localhost', model: 'm' })).toBeDefined()
  })
  it('knows local hosts', () => {
    expect(isLocalHost('LOCALHOST')).toBe(true)
    expect(isLocalHost('127.255.0.1')).toBe(true)
    expect(isLocalHost('127.0.0.256')).toBe(false)
    expect(isLocalHost('localhost.evil.com')).toBe(false)
    expect(isLocalHost('128.0.0.1')).toBe(false)
  })
  it('builds the completions request', () => {
    const m = { url: 'http://localhost:1234/v1', model: 'qwen' }
    expect(completionsUrl(m)).toBe('http://localhost:1234/v1/chat/completions')
    expect(completionsUrl({ ...m, url: `${m.url}/chat/completions` })).toBe(`${m.url}/chat/completions`)
    const body = titleRequest(m, 'q'.repeat(2000), 'a') as { messages: { content: string }[]; model: string }
    expect(body.model).toBe('qwen')
    expect(body.messages[1]?.content.length).toBeLessThan(700)
  })
  it('reads and cleans the answer', () => {
    expect(parseCompletion({ choices: [{ message: { content: 'Title: "Fix login"' } }] })).toBe('Title: "Fix login"')
    expect(parseCompletion({})).toBe('')
    expect(cleanTitle('<think>hmm</think>\nTytuł: „Naprawa logowania”.')).toBe('Naprawa logowania')
    expect(cleanTitle('x'.repeat(100))).toHaveLength(TITLE_MAX)
  })
  it('titles a chat once, after the first answer', () => {
    const first = [
      { role: 'user', text: 'Hi' },
      { role: 'agent', text: 'Hello' }
    ]
    expect(wantsTitle(first)).toBe(true)
    expect(wantsTitle(first, true)).toBe(false)
    expect(wantsTitle([{ role: 'user', text: 'Hi' }])).toBe(false)
    expect(wantsTitle([...first, { role: 'user', text: 'More' }])).toBe(false)
  })
})
