/*
 * Tests that check-wording reads HTML comments and tags in one pass. In the old tag pattern an unclosed `<` followed by
 * 80 KB of letters took about 60 s, and repeated unclosed `<!--` rescanned the rest.
 */
import { describe, expect, it } from 'vitest'
const { tagMatches } = (await import(new URL('../.tools/check-wording.mjs', import.meta.url).href)) as {
  tagMatches: (source: string) => Array<{ index: number; text: string; name: string | undefined }>
}

describe('check-wording tags in one pass', () => {
  it('reads unclosed tags and comments of 200 KB in well under a second', () => {
    const started = Date.now()
    tagMatches(`<${'a'.repeat(200_000)}`)
    tagMatches('<!--'.repeat(50_000))
    tagMatches('<a "'.repeat(50_000))
    expect(Date.now() - started).toBeLessThan(1000)
  })

  it('keeps the matches the old pattern found', () => {
    const found = tagMatches('x<!-- c -->y<a href="a>b">z</a><br/><!-- open <b>').map((m) => [m.index, m.text, m.name])
    expect(found).toEqual([
      [1, '<!-- c -->', undefined],
      [12, '<a href="a>b">', 'a'],
      [27, '</a>', 'a'],
      [31, '<br/>', 'br'],
      [46, '<b>', 'b']
    ])
    expect(tagMatches('<a <b>').map((m) => m.text)).toEqual(['<b>'])
    expect(tagMatches('<!-- a <!-- b -->').map((m) => m.text)).toEqual(['<!-- a <!-- b -->'])
  })
})
