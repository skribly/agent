/*
 * Tests of the cleaners of a project's visual regression pages and widths (src/shared/visual-pages.ts): other
 * schemes, duplicates, odd widths and anything past the limits go; and of the run summary of `skribly visual check`.
 */
import { describe, expect, it } from 'vitest'
import { cleanVisualPages, cleanVisualWidths, summarizeVisual } from '../src/shared/visual-pages'

describe('cleanVisualPages', () => {
  it('keeps distinct http and https addresses up to the limit', () => {
    expect(
      cleanVisualPages([
        ' https://a.test/ ',
        'https://a.test/',
        'http://localhost:5173/x',
        'file:///etc/passwd',
        'nope',
        7
      ])
    ).toEqual(['https://a.test/', 'http://localhost:5173/x'])
    expect(cleanVisualPages(Array.from({ length: 30 }, (_, i) => `https://a.test/${i}`))).toHaveLength(20)
    expect(cleanVisualPages('https://a.test/')).toEqual([])
  })
})

describe('cleanVisualWidths', () => {
  it('keeps distinct whole widths from 320 to 2560, at most six', () => {
    expect(cleanVisualWidths([390, 390, 100, 900.5, 2561, '900', 1440])).toEqual([390, 1440])
    expect(cleanVisualWidths([320, 400, 500, 600, 700, 800, 900])).toHaveLength(6)
    expect(cleanVisualWidths(undefined)).toEqual([])
  })
})

const diff = (ratio: number) => ({
  width: 1,
  height: 1,
  sizeChanged: false,
  changedPixels: 0,
  totalPixels: 1,
  ratio,
  areas: []
})

describe('summarizeVisual', () => {
  it('passes a compare run only without changed, failed or missing pages', () => {
    const ok = summarizeVisual([{ url: 'https://a.test/', width: 390, status: 'passed', diff: diff(0) }], 'compare')
    expect(ok).toMatchObject({ passed: true, counts: { passed: 1 } })
    expect(ok.pages[0]).toEqual({ url: 'https://a.test/', width: 390, status: 'passed', ratio: 0, areas: 0 })
    expect(summarizeVisual([{ url: 'https://a.test/', width: 390, status: 'no-baseline' }], 'compare').passed).toBe(
      false
    )
  })
  it('passes a baseline run unless a page failed', () => {
    expect(summarizeVisual([{ url: 'https://a.test/', width: 390, status: 'baseline' }], 'baseline').passed).toBe(true)
    const failed = summarizeVisual([{ url: 'https://a.test/', width: 390, status: 'failed', error: 'x' }], 'baseline')
    expect(failed).toMatchObject({ passed: false, pages: [{ error: 'x' }] })
  })
})
