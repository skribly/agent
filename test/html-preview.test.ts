/*
 * The sandboxed HTML preview of the Code view: which files open as a preview, and the iframe flags that never grant the
 * app's origin even when scripts are allowed.
 */
import { describe, expect, it } from 'vitest'
import {
  extractHtmlBlocks,
  htmlPreviewOnOpen,
  htmlSandbox,
  isHtmlDocument,
  isHtmlFile,
  previewSrcDoc
} from '../src/shared/html-preview'

describe('html preview', () => {
  it('recognises HTML file names', () => {
    expect(isHtmlFile('docs/page.html')).toBe(true)
    expect(isHtmlFile('index.HTM')).toBe(true)
    expect(isHtmlFile('notes.md')).toBe(false)
    expect(isHtmlFile('page.html.txt')).toBe(false)
    expect(isHtmlFile('C:\\\\docs\\\\index.html')).toBe(true)
  })

  it('opens a new HTML tab from the tree as a preview', () => {
    expect(htmlPreviewOnOpen('docs/page.html', false)).toBe(true)
    expect(htmlPreviewOnOpen('docs/page.html', false, true)).toBe(false)
    expect(htmlPreviewOnOpen('docs/page.html', true)).toBe(false)
    expect(htmlPreviewOnOpen('src/app.ts', false)).toBe(false)
  })

  it('never grants the app origin to the preview', () => {
    expect(htmlSandbox(false)).toBe('')
    expect(htmlSandbox(true)).toBe('allow-scripts')
    expect(htmlSandbox(true)).not.toMatch(/same-origin/)
  })

  it('extracts a fenced block or a full document from a chat answer', () => {
    expect(extractHtmlBlocks('```html\n<h1>Hi</h1>\n```')).toEqual(['<h1>Hi</h1>'])
    expect(isHtmlDocument('<!DOCTYPE html><html><body>Hi</body></html>')).toBe(true)
    expect(extractHtmlBlocks('<!DOCTYPE html><html><body>Hi</body></html>')).toEqual([
      '<!DOCTYPE html><html><body>Hi</body></html>'
    ])
    expect(extractHtmlBlocks('Just text.')).toEqual([])
  })

  it('wraps a chat preview in a CSP that blocks network and scripts by default', () => {
    const off = previewSrcDoc('<h1>Hi</h1>', false)
    expect(off).toContain("script-src 'none'")
    expect(off).toContain('<h1>Hi</h1>')
    const on = previewSrcDoc('<html><head></head><body>Hi</body></html>', true)
    expect(on).toContain("script-src 'unsafe-inline'")
    expect(on).toContain("connect-src 'none'")
  })
})

describe('html preview in one pass', () => {
  it('inserts the policy after the first head or html tag', () => {
    expect(previewSrcDoc('<HTML lang="en"><HEADER></HEADER><p>Hi</p></HTML>', false)).toMatch(
      /^<HTML lang="en">\n<head><meta http-equiv="Content-Security-Policy"/
    )
    expect(previewSrcDoc('<html><HEAD class="x"><title>T</title></HEAD></html>', false)).toMatch(
      /^<html><HEAD class="x">\n<meta http-equiv="Content-Security-Policy"/
    )
    expect(previewSrcDoc('<head class="x"', false)).toBe('<head class="x"')
    expect(previewSrcDoc('<html lang="en"', false)).toBe('<html lang="en"')
  })

  it('reads many unclosed head and html tags quickly', () => {
    const started = Date.now()
    const head = '<head '.repeat(40_000)
    const html = '<html '.repeat(40_000)
    expect(previewSrcDoc(head, false)).toBe(head)
    expect(previewSrcDoc(html, false)).toBe(html)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
