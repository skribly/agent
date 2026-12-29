/*
 * Tests that the change preview reads a renamed path of `git diff --numstat` in one pass. The pattern
 * `/^(.*)\{.* => (.*)\}(.*)$/` took about 13 s for a path with 80 KB of `{`.
 */
import { describe, expect, it } from 'vitest'
import { parseNumstat, renameTarget } from '../src/shared/pane-changes'

describe('renamed paths in one pass', () => {
  it('reads a path with 200 KB of braces in well under a second', () => {
    const started = Date.now()
    renameTarget(`${'{'.repeat(200_000)} => x`)
    renameTarget(`a => ${'{'.repeat(200_000)}`)
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('keeps the paths the old patterns gave', () => {
    expect(renameTarget('src/{old => new}.ts')).toBe('src/new.ts')
    expect(renameTarget('old.ts => new.ts')).toBe('new.ts')
    expect(renameTarget('a{b{c => d}e}')).toBe('a{bd}e')
    expect(renameTarget('p{a => b}{c => d}')).toBe('b}d')
    const map = parseNumstat('1\t2\tsrc/{old => new}.ts\n3\t0\tplain.ts\n')
    expect([...map.keys()]).toEqual(['src/new.ts', 'plain.ts'])
  })
})
