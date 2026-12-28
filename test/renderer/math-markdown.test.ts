/*
 * Tests of LaTeX formulas in rendered Markdown: marked keeps the source of a formula whole and leaves code, prices and
 * escaped brackets alone, a document gives the same formulas as elements, and KaTeX with the options of the app draws
 * no link, image, class or style that a hostile formula asks for and stops at a macro that never ends.
 */
import { renderToString } from 'katex'
import { Marked } from 'marked'
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { renderDocument } from '../../src/renderer/src/lib/doc-render'
import { FORMULA_CLASS, FORMULA_OPTIONS, mathExtension } from '../../src/renderer/src/lib/math'

const marked = new Marked({ gfm: true, breaks: true }).use(mathExtension)
const html = (text: string): string => marked.parse(text, { async: false })
const found = (text: string): string[] =>
  Array.from(
    html(text).matchAll(new RegExp(`<span class="${FORMULA_CLASS}" data-tex="([^"]*)"( data-display)?`, 'g')),
    ([, tex, display]) => (display ? `block ${tex}` : tex)
  )
const draw = (tex: string): string =>
  renderToString(tex, FORMULA_OPTIONS).replace(/<annotation [^>]*>[^<]*<\/annotation>/, '')

describe('formulas in Markdown', () => {
  it('keeps the source of a formula whole', () => {
    expect(found('Let $a_1 * b_1 * c$ and *$x$*.')).toEqual(['a_1 * b_1 * c', 'x'])
    expect(found('Text\n$$\na\n- b\n= c < d\n$$\nmore')).toEqual(['block a\n- b\n= c &lt; d'])
    expect(html('Text\n$$\na\n- b\n$$\nmore')).not.toContain('<li>')
    expect(found('- item\n\n  $$x^2$$\n\n| a |\n| - |\n| $y$ |')).toEqual(['block x^2', 'y'])
    expect(found('```math\nx\n```')).toEqual(['block x'])
    expect(found('see \\(x^2\\) and\n\n\\[ \\frac{1}{2} \\]')).toEqual(['x^2', 'block \\frac{1}{2}'])
  })

  it('leaves code, prices and escaped brackets as they were', () => {
    for (const text of [
      '`$a$` and ```$b$```',
      '```sh\necho $a$\n```',
      '    $indented$ code',
      'From $5 to $10, US$5 or 5$ too.',
      '\\[TASK_12\\] \\(see below\\) \\$x$',
      '$$ not closed'
    ])
      expect(html(text)).toBe(new Marked({ gfm: true, breaks: true }).parse(text))
  })

  it('escapes the source, so it cannot leave its element', () => {
    const out = html('$a"><img src=x onerror=alert(1)>$')
    expect(out).not.toContain('<img')
    expect(out).toContain('data-tex="a&quot;&gt;&lt;img src=x onerror=alert(1)&gt;"')
  })

  it('gives the same formulas in a document, with the source on screen until it is drawn', () => {
    const ctx = {
      from: 'a.md',
      onFile: () => undefined,
      onAnchor: () => undefined,
      onExternal: () => undefined,
      loadImage: async () => null
    }
    const text = '## Energy $E$\n\nLet $a_1$ be\n\n$$\nb\n$$\n\nand `$c$` for $5.'
    const out = renderToStaticMarkup(createElement(Fragment, null, renderDocument(text, ctx)))
    expect(out).toContain('id="doc-energy-e"')
    expect(out).toContain('<span>$a_1$</span>')
    expect(out).toContain('$$\nb\n$$')
    expect(out).toContain('<code>$c$</code>')
    expect(out).toContain('for $5.')
  })
})

describe('drawing a formula', () => {
  it('has MathML for a screen reader', () => {
    expect(draw('\\frac{1}{2}')).toContain('<mfrac>')
  })

  it('draws nothing that a formula could reach the page or the network with', () => {
    const hostile = [
      '\\href{javascript:alert(1)}{x}',
      '\\url{https://evil.example}',
      '\\includegraphics{https://evil.example/a.png}',
      '\\htmlClass{overlay}{x}',
      '\\htmlStyle{position:fixed}{x}',
      '\\htmlData{x=y}{x}',
      '\\text{<img src=x onerror=alert(1)>}'
    ]
    for (const tex of hostile) {
      const out = draw(tex)
      expect(out).not.toMatch(/<(?:a|img|script)\b|href=|position:fixed|class="[^"]*overlay|data-x/)
    }
  })

  it('refuses invalid LaTeX and a macro that never ends, and limits the size', () => {
    expect(() => draw('\\frac{1}')).toThrow('KaTeX parse error')
    expect(() => draw('\\def\\a{\\a\\a}\\a')).toThrow('Too many expansions')
    expect(draw('\\rule{9999em}{9999em}')).not.toContain('9999')
  })
})
