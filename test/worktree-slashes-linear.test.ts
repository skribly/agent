/*
 * Recent work and worktree comparisons convert backslashes and remove final slashes by reading from the end.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

function extract(file: string, from: string, to: string, result: string): (value: string) => string {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8')
  const start = source.indexOf(from)
  const end = source.indexOf(to, start)
  if (start < 0 || end < 0) throw new Error(`Could not read ${from} from ${file}`)
  const code = source.slice(start, end).replace('(p: string): string', '(p)')
  return new Function(`${code}\nreturn ${result}`)() as (value: string) => string
}

const readers = [
  ['recent work', extract('../src/shared/recent-work.ts', 'const flat =', 'export const insideDir', 'flat')],
  [
    'worktree board',
    extract('../src/shared/worktree-board.ts', 'const norm =', 'export function treeOfFolder', 'norm')
  ],
  ['worktree pool', extract('../src/shared/worktree-pool.ts', 'const norm =', 'export const isInside', 'norm')]
] as const

describe('slashes in recent work and worktree paths', () => {
  it('normalises the same paths as the earlier pattern', () => {
    const values = ['']
    let level = ['']
    for (let count = 0; count < 5; count += 1) {
      level = level.flatMap((text) => ['/', '\\', 'a'].map((part) => text + part))
      values.push(...level)
    }
    for (const [, read] of readers) {
      for (const value of values) {
        expect(read(value)).toBe(value.replace(/\\/g, '/').replace(/\/+$/, ''))
      }
    }
  })

  it('reads a long path with many slashes in one pass', () => {
    const value = `/work${'/\\'.repeat(50_000)}x`
    const expected = value.replace(/\\/g, '/')
    const started = Date.now()
    for (const [, read] of readers) expect(read(`${value}/\\/`) === expected).toBe(true)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
