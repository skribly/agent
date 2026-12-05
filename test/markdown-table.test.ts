/*
 * The Markdown tables of a chat answer: finding GFM pipe tables outside code fences and copying one as tab-separated text
 * or as an escaped HTML table.
 */
import { describe, expect, it } from 'vitest'
import { markdownTables, tableAsHtml, tableAsText } from '../src/shared/markdown-table'
import { must } from './helpers/must'

const ANSWER = [
  'Here are the results:',
  '',
  '| File | Lines | Note |',
  '|:-----|------:|:----:|',
  '| a.ts | 12 | uses a \\| b |',
  '| b.ts | 3 |',
  '',
  'And in a fence:',
  '```',
  '| x | y |',
  '|---|---|',
  '| 1 | 2 |',
  '```',
  'name | value',
  '--- | ---',
  'k | <v> & "w"'
].join('\n')

describe('markdown tables', () => {
  it('finds the tables outside code fences', () => {
    const tables = markdownTables(ANSWER)
    expect(tables).toHaveLength(2)
    expect(tables[0]).toEqual({
      header: ['File', 'Lines', 'Note'],
      rows: [
        ['a.ts', '12', 'uses a | b'],
        ['b.ts', '3', '']
      ]
    })
    expect(must(tables[1]).header).toEqual(['name', 'value'])
  })

  it('accepts a compact separator row', () => {
    expect(markdownTables('|a|b|\n|-|:-:|\n|1|2|')).toEqual([{ header: ['a', 'b'], rows: [['1', '2']] }])
  })

  it('ignores text without a separator row or with a mismatched one', () => {
    expect(markdownTables('a | b\nc | d')).toEqual([])
    expect(markdownTables('| a | b |\n|---|\n| 1 | 2 |')).toEqual([])
    expect(markdownTables('')).toEqual([])
  })

  it('copies as tab-separated text', () => {
    const table = must(markdownTables(ANSWER)[0])
    expect(tableAsText(table)).toBe('File\tLines\tNote\na.ts\t12\tuses a | b\nb.ts\t3\t')
  })

  it('copies as an escaped HTML table', () => {
    const table = must(markdownTables(ANSWER)[1])
    expect(tableAsHtml(table)).toBe(
      '<table><thead><tr><th>name</th><th>value</th></tr></thead><tbody><tr><td>k</td><td>&lt;v&gt; &amp; &quot;w&quot;</td></tr></tbody></table>'
    )
  })
})
