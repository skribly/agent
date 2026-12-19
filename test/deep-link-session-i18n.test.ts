/*
 * The notices of an "Open in Skribly Agent" link that names a session (src/renderer/src/lib/deep-link-open.ts).
 * The session note is part of the dictionary entry, so every language translates the word "sesja" too, instead of
 * showing it in Polish inside an otherwise translated notice.
 */
import fs from 'node:fs'
import { describe, expect, it } from 'vitest'
import { lookupIn } from '../src/renderer/src/i18n/lookup'
import type { DeepLinkOpen } from '../src/shared/types'

const g = globalThis as Record<string, unknown>
const storage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined }
g.window ??= {
  localStorage: storage,
  matchMedia: () => ({ matches: false, addEventListener: () => undefined }),
  addEventListener: () => undefined,
  navigator: { language: 'pl' }
}
g.localStorage ??= storage
const { openDeepLink } = await import('../src/renderer/src/lib/deep-link-open')
const { useApp } = await import('../src/renderer/src/store/app')

const dict = (file: string) =>
  new Map(Object.entries(JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>))

function lastToast(link: DeepLinkOpen): string {
  const seen: string[] = []
  useApp.setState({ toast: (_kind, text) => void seen.push(text), projects: [{ id: 'p1' }] as never })
  openDeepLink(link)
  return seen.at(-1) ?? ''
}

describe('deep link notices with a session', () => {
  it('builds a notice for an opened task with a session that every language translates', () => {
    const text = lastToast({ key: 'ABC-123', projectId: 'p1', sessionId: 's1' })
    expect(lookupIn(dict('src/renderer/src/i18n/en.json'), text)).toBe('Opened task ABC-123 (session s1) from a link.')
  })

  it('builds a notice for a task without a project with a session that every language translates', () => {
    const text = lastToast({ key: 'ABC-123', sessionId: 's1' })
    expect(lookupIn(dict('src/renderer/src/i18n/en.json'), text)).toBe(
      'Task ABC-123 (session s1) is not in any project. Fetch it from the tracker in the Tasks view.'
    )
  })

  it('keeps the notices without a session', () => {
    expect(lastToast({ key: 'ABC-123', projectId: 'p1' })).toBe('Otwarto zadanie ABC-123 z linku.')
    expect(lastToast({ key: 'ABC-123' })).toBe(
      'Zadania ABC-123 nie ma w żadnym projekcie. Pobierz je z trackera w widoku Zadania.'
    )
  })
})
