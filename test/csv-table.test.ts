/*
 * Tests of the CSV reader behind the preview of an attached file: separators, quoted cells, line endings, uneven rows
 * and the limits on how much is kept.
 */
import { describe, expect, it } from 'vitest'
import { csvSeparator, csvTable, TABLE_COLUMNS_SHOWN, TABLE_ROWS_SHOWN } from '../src/shared/csv-table'

const cells = (text: string): string[][] => {
  const table = csvTable(text)
  return [table.head, ...table.rows.map((row) => row.cells)]
}

describe('csvSeparator', () => {
  it('takes the separator of the first line and ignores the ones inside quotes', () => {
    expect(csvSeparator('a,b,c\n1;2;3;4;5')).toBe(',')
    expect(csvSeparator('"a,b,c,d";e;f\n1,2,3')).toBe(';')
    expect(csvSeparator('a\tb')).toBe('\t')
    expect(csvSeparator('a|b|c,d')).toBe('|')
    expect(csvSeparator('one column')).toBe(',')
  })
})

describe('csvTable', () => {
  it('reads quoted cells with a separator, a line break and a doubled quote', () => {
    expect(cells('name,note\n"Nowak, Jan","line 1\nline 2"\nEwa,"says ""hi"""\n')).toEqual([
      ['name', 'note'],
      ['Nowak, Jan', 'line 1\nline 2'],
      ['Ewa', 'says "hi"']
    ])
  })

  it('reads every line ending, a byte order mark and empty lines', () => {
    expect(cells('\uFEFFa;b\r\n1;2\r\n\r\n3;4\r5;\n')).toEqual([
      ['a', 'b'],
      ['1', '2'],
      ['3', '4'],
      ['5', '']
    ])
  })

  it('keeps a quote in the middle of a cell and an unfinished quoted cell at the end', () => {
    expect(cells('size,name\n5" pipe,x\n1,"cut off')).toEqual([
      ['size', 'name'],
      ['5" pipe', 'x'],
      ['1', 'cut off']
    ])
  })

  it('has as many columns as the widest row', () => {
    const table = csvTable('a,b\n1,2,3\n4\n')
    expect(table.columns).toEqual([0, 1, 2])
    expect(table.head).toEqual(['a', 'b'])
    expect(table.allColumns).toBe(3)
  })

  it('keeps the first rows and columns and counts all of them', () => {
    const wide = Array.from({ length: TABLE_COLUMNS_SHOWN + 7 }, (_, i) => `c${i}`).join(',')
    const table = csvTable([wide, ...Array.from({ length: TABLE_ROWS_SHOWN + 25 }, (_, i) => String(i))].join('\n'))
    expect(table.columns).toHaveLength(TABLE_COLUMNS_SHOWN)
    expect(table.allColumns).toBe(TABLE_COLUMNS_SHOWN + 7)
    expect(table.allRows).toBe(TABLE_ROWS_SHOWN + 25)
    expect(table.rows).toHaveLength(TABLE_ROWS_SHOWN)
  })

  it('gives an empty table for an empty text', () => {
    expect(csvTable('')).toEqual({ columns: [], head: [], rows: [], allRows: 0, allColumns: 0 })
  })
})
