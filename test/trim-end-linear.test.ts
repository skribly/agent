/*
 * Tests that text with a long run of blanks in the middle is trimmed in linear time: the repository link, the merged
 * field of a task file and the next field of a task. A pattern such as `\s+$` rescans the run from every start in it.
 */
import { describe, expect, it } from 'vitest'
import { markMerged } from '../src/shared/task-merged'
import { parseRepoLink } from '../src/shared/vcs'

const millis = (fn: () => unknown): number => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('trimming in linear time', () => {
  it('reads a repository link and a task text with 100 KB of blanks in the middle in well under a second', () => {
    const gap = ' '.repeat(100_000)
    expect(
      millis(() => expect(() => parseRepoLink(`x${gap}y`)).toThrow('To nie wygląda na adres repozytorium'))
    ).toBeLessThan(1000)
    expect(millis(() => markMerged(`# T\n\nbody${gap}end\n`))).toBeLessThan(1000)
  })

  it('still ends a task text with one line break before the field', () => {
    expect(markMerged('# T\n\nbody  \n\n')).toContain('body\n')
  })
})
