/*
 * Tests of the searches that replace a plain pattern where the pattern read a long run of signs again from each of its
 * places. The plain patterns stay here as the reference: on texts put together from the parts of keys, both have to find
 * the same ranges. Long hostile texts have to end in time. Token-shaped values are built when the test runs.
 */
import { describe, expect, it } from 'vitest'
import { findSecret, secretRanges } from '../src/shared/additions'
import type { TextRange } from '../src/shared/pem-text'
import { urlCredentials, webTokens } from '../src/shared/token-ranges'

const NOT_A_VALUE = '(?!\\$|\\{|<|%|process\\.|os\\.|env[:.]|your|example|changeme|xxx|\\*{3})'
const WORDS = '(?:token|secret|passw(?:or)?d|api[_-]?key|apikey|private[_-]?key|access[_-]?key)'
const PLAIN = {
  token: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
  loose: /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  url: /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@$]+:(?!\$|\{)[^\s/@]+@/gi,
  flag: new RegExp(`(?:^|\\s)--[\\w-]*${WORDS}[\\w-]*\\s+["']?(?!-)${NOT_A_VALUE}[^\\s"',;]{8,}`, 'gi'),
  assignment: new RegExp(`\\b[\\w.-]*${WORDS}[\\w.-]*["']?\\s*[:=]\\s*["']?${NOT_A_VALUE}[^\\s"',;]{12,}`, 'gi')
}
const plain = (text: string, pattern: RegExp): TextRange[] =>
  Array.from(text.matchAll(pattern), (m) => [m.index, m.index + m[0].length])

const [head, claims, sign] = ['eyJhbGciOiJIUzI1', 'eyJzdWIiOiIxMjM0', 'c2lnbmF0dXJl']
const token = [head, claims, sign].join('.')
const found = (text: string) => webTokens(text).map(([start, end]) => text.slice(start, end))

describe('web tokens', () => {
  it('finds a token wherever a word can begin', () => {
    const before = ['', '-', '--', '+', 'session-', 'token-', 'a-b--', 'x_-', 'x.', 'a.b.', 'ż', 'Bearer ', '"', '\n-']
    for (const text of before) expect([text, found(`${text}${token}`)]).toEqual([text, [token]])
  })

  it('takes no token out of the middle of a word', () => {
    for (const text of ['x_', 'x', '9', '-_']) expect(found(`${text}${token}`)).toEqual([])
    expect(found(`${head}.${claims}`)).toEqual([])
    expect(found(`${head}.${claims}.short`)).toEqual([])
  })

  it('finds each of the tokens in a row and ends them at a word', () => {
    expect(found(`${token} ${token}`)).toEqual([token, token])
    expect(found(`${token}.${token}`)).toEqual([token, token])
    expect(found(`${token}--.${token}--`)).toEqual([token, token])
    expect(found(`${head}.${token}`)).toEqual([`${head}.${head}.${claims}`])
  })

  it('takes any second part only when asked', () => {
    const other = [head, 'x'.repeat(12), sign].join('.')
    expect(webTokens(other)).toEqual([])
    expect(webTokens(`a-${other}`, true)).toEqual([[2, 2 + other.length]])
  })
})

describe('the same ranges as the plain patterns', () => {
  const runs = [head, claims, sign, 'eyJ', 'x_eyJ', 'eyJ-eyJ', '----------', 'https', 'HTTP', '1ftp', 'git+ssh', 'user']
  runs.push(
    'token',
    'my-secret',
    'API_KEY',
    'apikey',
    'x.password.y',
    'passwd',
    'private-key',
    '--token',
    '--db-secret-x'
  )
  runs.push('hunter2hunter2', 'Zz9'.repeat(5), '$NAME', '{x}', 'example', '_', 'ż', 'a', '9')
  runs.push(`${head}.${claims}`, `${claims}.${sign}`, `${head}.${sign}`, token, 'https://user', 'a-b://x:y')
  const signs = [
    '.',
    '.',
    '-',
    '-',
    '_',
    ' ',
    ' ',
    '  ',
    '\n',
    ':',
    '://',
    '://',
    '@',
    '@',
    '=',
    '=',
    '"',
    "'",
    ',',
    ';',
    '/',
    ''
  ]
  let seed = 20261227
  const pick = (list: readonly string[]): string => {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0
    return list[Math.floor((seed / 2 ** 32) * list.length)]
  }
  const texts = Array.from({ length: 4000 }, (_, i) =>
    Array.from({ length: 4 + (i % 14) }, () => pick(runs) + pick(signs)).join('')
  )

  it('for web tokens and for a name and password in an address', () => {
    for (const text of texts) {
      expect([text, webTokens(text)]).toEqual([text, plain(text, PLAIN.token)])
      expect([text, webTokens(text, true)]).toEqual([text, plain(text, PLAIN.loose)])
      expect([text, urlCredentials(text)]).toEqual([text, plain(text, PLAIN.url)])
    }
    for (const pattern of [PLAIN.token, PLAIN.loose, PLAIN.url])
      expect(texts.filter((text) => plain(text, pattern).length).length).toBeGreaterThan(20)
  })

  it('for everything the screen mask hid before', () => {
    const { token: strict, ...rows } = PLAIN
    for (const text of texts) {
      const now = new Set(secretRanges(text).map(String))
      const before = Object.values(rows).flatMap((pattern) => plain(text, pattern).map(String))
      expect([text, before.filter((range) => !now.has(range))]).toEqual([text, []])
      expect([text, before.length > 0 && !findSecret(text)]).toEqual([text, false])
      expect(plain(text, strict).length === 0 || before.length > 0).toBe(true)
    }
    for (const pattern of [PLAIN.flag, PLAIN.assignment])
      expect(texts.filter((text) => plain(text, pattern).length).length).toBeGreaterThan(20)
  })
})

describe('long hostile texts', () => {
  it('end in time, also with a letter outside Latin-1', () => {
    const parts = [
      'eyJ-',
      'eyJaaaaaaaaaa.',
      'a-',
      'a.',
      '-',
      '.',
      ' ',
      'a://',
      'a://b:',
      '--token',
      '--token ',
      'token'
    ]
    parts.push('token-', 'token.', 'token ', 'token=', 'token:"', 'Bearer ', '-----BEGIN ')
    const starts = ['', 'token', '--token ', 'a://b:']
    const slow: string[] = []
    for (const part of parts)
      for (const start of starts)
        for (const letter of ['', 'ż']) {
          const text = `${letter}${start}${part.repeat(Math.ceil(400_000 / part.length))}!`
          const started = performance.now()
          secretRanges(text)
          webTokens(text)
          if (performance.now() - started > 2500) slow.push(`${letter}${start}|${part}`)
        }
    expect(slow).toEqual([])
  }, 120_000)
})
