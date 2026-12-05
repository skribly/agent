/*
 * This test file verifies code search ranking, query parsing, tree flattening, and agent prompts.
 * It protects the code workspace helpers used for file navigation and code actions.
 */

import { describe, expect, it } from 'vitest'
import { must } from './helpers/must'
import { flattenTree, fuzzyScore, parseQuery, rankFiles } from '../src/renderer/src/components/code/fuzzy'
import { buildPrompt, minimalChange } from '../src/renderer/src/components/code/prompt'
import { globFilter, parseRgLine, preview } from '../src/main/services/search'

describe('fuzzyScore', () => {
  it('odrzuca, gdy znaki nie występują po kolei', () => {
    expect(fuzzyScore('src/app.ts', 'zz')).toBeNull()
    expect(fuzzyScore('abc', 'cba')).toBeNull()
  })
  it('ciągłe trafienie wygrywa z rozrzuconym', () => {
    expect(must(fuzzyScore('codeeditor', 'code')).score).toBeGreaterThan(must(fuzzyScore('cxoxdxe', 'code')).score)
  })
  it('premiuje początki słów', () => {
    expect(must(fuzzyScore('git_graph', 'gg')).score).toBeGreaterThan(must(fuzzyScore('eggs', 'gg')).score - 1)
    expect(must(fuzzyScore('CodeEditor', 'ce')).score).toBeGreaterThan(must(fuzzyScore('voice', 'ce')).score)
  })
  it('zwraca pozycje trafień', () => {
    expect(must(fuzzyScore('src/app.ts', 'app', true)).positions).toEqual([4, 5, 6])
  })
})

describe('rankFiles', () => {
  const files = [
    'src/renderer/src/views/Code.tsx',
    'src/renderer/src/components/CodeEditor.tsx',
    'src/main/services/git.ts',
    'docs/code-style.md',
    'src/coder/x.ts'
  ]
  it('trafienie w nazwie pliku jest wyżej niż w ścieżce', () => {
    expect(rankFiles(files, 'code')[0].path).toBe('src/renderer/src/views/Code.tsx')
    expect(rankFiles(files, 'gitts')[0].path).toBe('src/main/services/git.ts')
  })
  it('ostatnio otwierane pliki idą wyżej przy remisie i bez zapytania', () => {
    expect(rankFiles(files, '', ['docs/code-style.md'])[0].path).toBe('docs/code-style.md')
    const r = rankFiles(['a/foo.ts', 'b/foo.ts'], 'foo', ['b/foo.ts'])
    expect(r[0].path).toBe('b/foo.ts')
  })
  it('pozycje podświetlenia wskazują nazwę pliku', () => {
    const r = rankFiles(['src/main/git.ts'], 'git')[0]
    expect(r.positions).toEqual([9, 10, 11])
  })
})

describe('parseQuery i flattenTree', () => {
  it('rozpoznaje :linia i :linia:kolumna', () => {
    expect(parseQuery('app.ts:120')).toEqual({ query: 'app.ts', line: 120, col: undefined })
    expect(parseQuery('app.ts:12:5')).toEqual({ query: 'app.ts', line: 12, col: 5 })
    expect(parseQuery('app.ts')).toEqual({ query: 'app.ts', line: undefined, col: undefined })
  })
  it('spłaszcza drzewo do listy plików', () => {
    expect(
      flattenTree([
        { name: 'src', path: 'src', dir: true, children: [{ name: 'a.ts', path: 'src/a.ts', dir: false }] },
        { name: 'b', path: 'b', dir: false }
      ])
    ).toEqual(['src/a.ts', 'b'])
  })
})

describe('parseRgLine', () => {
  it('przelicza przesunięcia bajtowe UTF-8 na kolumny', () => {
    const line = JSON.stringify({
      type: 'match',
      data: {
        path: { text: 't.txt' },
        lines: { text: 'aaaa żółw kot żółw\n' },
        line_number: 3,
        submatches: [
          { match: { text: 'żółw' }, start: 5, end: 12 },
          { match: { text: 'żółw' }, start: 17, end: 24 }
        ]
      }
    })
    expect(parseRgLine(line)).toEqual([
      { file: 't.txt', line: 3, col: 6, len: 4, text: 'aaaa żółw kot żółw', at: 5 },
      { file: 't.txt', line: 3, col: 15, len: 4, text: 'aaaa żółw kot żółw', at: 14 }
    ])
  })
  it('obsługuje ścieżki i linie w base64 oraz pomija inne komunikaty', () => {
    const line = JSON.stringify({
      type: 'match',
      data: {
        path: { bytes: Buffer.from('./a.bin').toString('base64') },
        lines: { bytes: Buffer.from('xy\n').toString('base64') },
        line_number: 1,
        submatches: [{ start: 1, end: 2 }]
      }
    })
    expect(parseRgLine(line)).toEqual([{ file: 'a.bin', line: 1, col: 2, len: 1, text: 'xy', at: 1 }])
    expect(parseRgLine('{"type":"begin","data":{"path":{"text":"a"}}}')).toEqual([])
    expect(parseRgLine('nie json')).toEqual([])
  })
  it('skraca długie linie wokół trafienia', () => {
    const p = preview('x'.repeat(1000) + 'NEEDLE' + 'y'.repeat(1000), 1000, 6)
    expect(p.text.slice(p.at, p.at + 6)).toBe('NEEDLE')
    expect(p.text.length).toBeLessThan(300)
  })
})

describe('globFilter', () => {
  it('glob bez ukośnika pasuje do nazwy na dowolnej głębokości, z wykluczeniami', () => {
    const f = globFilter('*.ts, !*.test.ts')
    expect(f('src/a.ts')).toBe(true)
    expect(f('src/a.test.ts')).toBe(false)
    expect(f('src/a.tsx')).toBe(false)
  })
  it('glob ze ścieżką i **', () => {
    const f = globFilter('src/**/*.{ts,tsx}')
    expect(f('src/a/b/c.tsx')).toBe(true)
    expect(f('src/c.ts')).toBe(true)
    expect(f('test/c.ts')).toBe(false)
    expect(globFilter('')('cokolwiek')).toBe(true)
  })
})

describe('buildPrompt', () => {
  it('krótkie zaznaczenie: odwołanie z zakresem i kod', () => {
    const p = buildPrompt({
      action: 'explain',
      path: 'src/a.ts',
      startLine: 3,
      endLine: 5,
      code: 'const a = 1\nconst b = 2\n',
      language: 'typescript'
    })
    expect(p).toContain('`src/a.ts:3-5`')
    expect(p).toContain('```typescript\nconst a = 1\nconst b = 2\n```')
  })
  it('cały plik albo długi fragment: tylko odwołanie (oszczędność tokenów)', () => {
    const long = Array.from({ length: 200 }, (_, i) => `line ${i}`).join('\n')
    expect(
      buildPrompt({ action: 'review', path: 'a.ts', startLine: 1, endLine: 200, code: long, wholeFile: true })
    ).not.toContain('```')
    expect(buildPrompt({ action: 'fix', path: 'a.ts', startLine: 1, endLine: 200, code: long })).not.toContain(
      'line 199'
    )
  })
  it('niezapisane zmiany: kod w poleceniu, ucięty', () => {
    const long = Array.from({ length: 400 }, (_, i) => `line ${i}`).join('\n')
    const p = buildPrompt({ action: 'tests', path: 'a.ts', startLine: 1, endLine: 400, code: long, dirty: true })
    expect(p).toContain('line 0')
    expect(p).not.toContain('line 399')
    expect(p).toContain('ucięto')
  })
  it('pytanie użytkownika jako polecenie', () => {
    expect(
      buildPrompt({ action: 'ask', path: 'a.ts', startLine: 2, endLine: 2, code: 'x()', question: 'Po co to?' }).split(
        '\n'
      )[0]
    ).toBe('Po co to?')
  })
})

describe('minimalChange', () => {
  it('zwraca tylko zmieniony środek', () => {
    expect(minimalChange('abcXYZdef', 'abc123def')).toEqual({ start: 3, end: 6, text: '123' })
    expect(minimalChange('abc', 'abcd')).toEqual({ start: 3, end: 3, text: 'd' })
    expect(minimalChange('same', 'same')).toBeNull()
  })
})
