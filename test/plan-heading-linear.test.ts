/*
 * Plans read closing hashes of a heading from the end:
 * the earlier pattern read a run of spaces again from every space.
 */
import { describe, expect, it } from 'vitest'
import { parsePlan } from '../src/shared/plan'

const titles = (heading: string): string[] =>
  parsePlan(`${heading}\n- [ ] task\n`).sections.map((section) => section.title)

describe('plan headings in one pass', () => {
  it('keeps removing closing hashes only after a space or a tab', () => {
    expect(titles('## Build ##')).toEqual(['Build'])
    expect(titles('## C#')).toEqual(['C#'])
    expect(titles('## ###')).toEqual([''])
    expect(titles('# Plan\t#')).toEqual(['Plan'])
  })

  it('keeps recognizing only valid heading lines', () => {
    expect(titles('   ### Plan')).toEqual(['Plan'])
    expect(titles('    # Plan')).toEqual([''])
    expect(titles('####### Plan')).toEqual([''])
    expect(titles('#Plan')).toEqual([''])
  })

  it('reads a heading with many spaces quickly', () => {
    const spaces = ' '.repeat(40_000)
    const started = Date.now()
    expect(titles(`# a${spaces}b`)).toEqual([`a${spaces}b`])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
