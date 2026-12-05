/*
 * Defines code actions and builds bounded prompts for agents.
 * It is used by the code editor to describe selections, files, and requested agent work.
 *
 * Pure functions of the Code view. Prompts save tokens: they always give path:from-to and attach the code
 * only for a short selection or unsaved changes, because longer fragments the agent reads from disk itself.
 * An editor with unsaved changes is invisible on disk, so the code goes in the prompt. Code is cut to a
 * limit of lines and characters. The minimal change that turns a into b (common start and end) makes a
 * reload from disk move neither the cursor nor the scroll beyond the changed place.
 */

export type AgentAction = 'ask' | 'explain' | 'fix' | 'tests' | 'review'

export const ACTIONS: Array<{ id: AgentAction; label: string; hint: string }> = [
  { id: 'ask', label: 'Zapytaj agenta…', hint: 'Własne pytanie o zaznaczony kod' },
  { id: 'explain', label: 'Wyjaśnij', hint: 'Co robi ten kod i dlaczego' },
  { id: 'fix', label: 'Napraw', hint: 'Znajdź i popraw błędy' },
  { id: 'tests', label: 'Napisz testy', hint: 'Testy w konwencji projektu' },
  { id: 'review', label: 'Przejrzyj (review)', hint: 'Uwagi jak w code review' }
]

const INSTRUCTION: Record<Exclude<AgentAction, 'ask'>, string> = {
  explain: 'Wyjaśnij zwięźle, co robi ten kod i dlaczego. Nie zmieniaj plików.',
  fix: 'Znajdź i napraw błędy w tym kodzie. Zmieniaj tylko to, co konieczne, i krótko opisz poprawkę.',
  tests: 'Napisz testy dla tego kodu we frameworku i konwencji testów używanych w projekcie, potem je uruchom.',
  review:
    'Zrób code review tego kodu: błędy, przypadki brzegowe, bezpieczeństwo, wydajność, czytelność. Wypisz uwagi z numerami linii. Nie zmieniaj plików.'
}

export interface PromptInput {
  action: AgentAction
  path: string
  startLine: number
  endLine: number
  code: string
  language?: string
  question?: string
  dirty?: boolean
  wholeFile?: boolean
}

const MAX_INLINE_LINES = 40
const MAX_INLINE_CHARS = 2400
const MAX_DIRTY_LINES = 150
const MAX_DIRTY_CHARS = 8000

export function truncateCode(code: string, maxLines: number, maxChars: number): { text: string; cut: boolean } {
  let lines = code.split('\n')
  let cut = false
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines)
    cut = true
  }
  let text = lines.join('\n')
  if (text.length > maxChars) {
    text = text.slice(0, maxChars)
    cut = true
  }
  return { text, cut }
}

export function buildPrompt(p: PromptInput): string {
  const head =
    p.action === 'ask' ? (p.question || '').trim() || 'Odpowiedz na pytanie o ten kod.' : INSTRUCTION[p.action]
  const ref = p.wholeFile
    ? `\`${p.path}\``
    : `\`${p.path}:${p.startLine === p.endLine ? p.startLine : `${p.startLine}-${p.endLine}`}\``
  const parts = [head, `Plik: ${ref}${p.wholeFile ? ' (cały plik)' : ''}`]
  const code = p.code.replace(/\s+$/, '')
  const lines = code ? code.split('\n').length : 0
  const small = !p.wholeFile && lines <= MAX_INLINE_LINES && code.length <= MAX_INLINE_CHARS
  if (code && (small || p.dirty)) {
    const t = small ? { text: code, cut: false } : truncateCode(code, MAX_DIRTY_LINES, MAX_DIRTY_CHARS)
    if (p.dirty) parts.push('Uwaga: kod ma niezapisane zmiany — poniżej wersja z edytora, nie z dysku.')
    parts.push(
      '```' +
        (p.language && p.language !== 'plaintext' ? p.language : '') +
        '\n' +
        t.text +
        '\n```' +
        (t.cut ? `\n(ucięto — pełny fragment: ${ref})` : '')
    )
  } else if (code) parts.push('Przeczytaj ten fragment z pliku.')
  return parts.join('\n')
}

export function minimalChange(a: string, b: string): { start: number; end: number; text: string } | null {
  if (a === b) return null
  let start = 0
  const max = Math.min(a.length, b.length)
  while (start < max && a.charCodeAt(start) === b.charCodeAt(start)) start++
  let endA = a.length
  let endB = b.length
  while (endA > start && endB > start && a.charCodeAt(endA - 1) === b.charCodeAt(endB - 1)) {
    endA--
    endB--
  }
  return { start, end: endA, text: b.slice(start, endB) }
}

export const crumbs = (file: string): Array<{ name: string; path: string }> =>
  file.split('/').map((name, i, parts) => ({ name, path: parts.slice(0, i + 1).join('/') }))
