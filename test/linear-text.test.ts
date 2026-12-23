/*
 * Tests the one-pass markup helpers and what uses them: htmlToText of task attachments, docxToText, the plain title of
 * a document and the error text of a tracker page. Ordinary markup gives the text it gave with the patterns, and 200 KB
 * of unclosed openers (`<a `, `<li `, `<!--`, `<script `, a long run of spaces) is read in well under a second.
 */
import { zipSync, strToU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { docTitle } from '../src/shared/documents'
import { dropElements, stripComments, stripTags, trimLineEnds } from '../src/shared/linear-text'
import { docxToText, htmlToText } from '../src/shared/task-attachments'

const millis = (fn: () => unknown): number => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

describe('helpers', () => {
  it('cut what the patterns cut and leave an opener without a closer', () => {
    expect(stripTags('a <b>c</b> <> d < e')).toBe('a c <> d < e')
    expect(stripTags('x <> y', '', true)).toBe('x  y')
    expect(stripTags('<i>a</i>', (tag) => (tag === '<i>' ? '*' : ''))).toBe('*a')
    expect(stripComments('a<!-- x -->b<!-- open')).toBe('ab<!-- open')
    expect(dropElements('<HEAD>t</Head>x<header>h</header><script a>s</SCRIPT >y', ['script', 'style', 'head'])).toBe(
      'x<header>h</header>y'
    )
    expect(dropElements('<script>open <style>s</style>z', ['script', 'style'])).toBe('<script>open z')
    expect(trimLineEnds('a  \nb\t\n c  ')).toBe('a\nb\n c  ')
  })
})

describe('htmlToText', () => {
  it('turns ordinary markup into the same text as before', () => {
    const html =
      '<head><title>t</title></head><body><!-- c --><h1>Head</h1><p>One<br>two  </p><ul><li>a</li><li class="x">b</li></ul>' +
      '<table><tr><td>1</td><td>2</td></tr></table><script>x()</script>&amp;</body>'
    expect(htmlToText(html)).toBe('Head\nOne\ntwo\n\n- a\n- b\n1\t2\n\n&')
  })

  it('reads 200 KB of unclosed openers and of spaces in well under a second', () => {
    for (const piece of ['<a ', '<li ', '<!--', '<script ', '<header>', '<head x></head>', ' ']) {
      expect(millis(() => htmlToText(piece.repeat(Math.ceil(200_000 / piece.length))))).toBeLessThan(1000)
    }
    expect(millis(() => htmlToText('<script >x</script><style>'.repeat(10_000)))).toBeLessThan(1000)
  })
})

describe('other readers', () => {
  it('read a Word file and a title of 200 KB of unclosed openers in one pass', () => {
    const zip = zipSync({ 'word/document.xml': strToU8(`<w:p>hi</w:p>${'<a '.repeat(70_000)}`) })
    expect(millis(() => docxToText(zip))).toBeLessThan(1000)
    expect(docxToText(zipSync({ 'word/document.xml': strToU8('<w:p>one</w:p><w:p>two</w:p>') }))).toBe('one\ntwo')
    expect(millis(() => docTitle('x.md', `# ${'<a '.repeat(70_000)}`))).toBeLessThan(1000)
  })
})
