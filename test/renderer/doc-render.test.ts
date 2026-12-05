/*
 * Tests the Documents view's Markdown renderer against a hostile file: a script tag, an event attribute on an image,
 * a frame, a style block, `javascript:` and other schemes in links (also hidden by case and spaces), a link out of the
 * project folder and images from the web. The rendered markup must hold no element or attribute that could run code,
 * every such text must appear as text, and only project files and `https:` addresses may become links. It also checks
 * the ordinary parts (headings with ids, lists with checkboxes, tables, code).
 */
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import { decodeEntities, DocMarkdown, type DocContext } from '../../src/renderer/src/lib/doc-render'

const ctx = (from = '.docs/guide.md'): DocContext => ({
  from,
  onFile: vi.fn<DocContext['onFile']>(),
  onAnchor: vi.fn<DocContext['onAnchor']>(),
  onExternal: vi.fn<DocContext['onExternal']>(),
  loadImage: vi.fn<DocContext['loadImage']>(async () => null)
})
const render = (text: string, from?: string) =>
  renderToStaticMarkup(createElement(DocMarkdown, { text, ctx: ctx(from) }))

const HOSTILE = [
  '# Notes',
  '',
  '<script>alert("block")</script>',
  '',
  'Inline <img src=x onerror="alert(1)"> and <svg onload=alert(2)></svg> here.',
  '',
  '<iframe src="https://evil.example"></iframe>',
  '',
  '<style>body { display: none }</style>',
  '',
  '<a href="javascript:alert(3)">raw link</a>',
  '',
  '[js](javascript:alert(4)) [JS](JaVaScRiPt:alert(5)) [data](data:text/html;base64,PHNjcmlwdD4=)',
  '[vb](vbscript:msgbox) [file](file:///etc/passwd) [plain](http://example.com) [mail](mailto:a@b.c)',
  '[up](../../../etc/passwd) [abs](/../../secret.md) [proto](//evil.example/x)',
  '',
  '![remote](https://evil.example/track.png) ![up](../../outside.png) ![js](javascript:alert(6))',
  '',
  '[ok](other.md#part) [web](https://example.com/docs) [here](#notes)'
].join('\n')

describe('rendering a hostile document', () => {
  const html = render(HOSTILE)

  it('runs and inserts nothing', () => {
    expect(html).not.toMatch(/<script/i)
    expect(html).not.toMatch(/<iframe/i)
    expect(html).not.toMatch(/<style/i)
    expect([...html.matchAll(/<svg[^>]*>/gi)].every((m) => /class="lucide/.test(m[0]))).toBe(true)
    expect(html).not.toMatch(/<img/i)
    expect(html).not.toMatch(/<[a-z][^>]*\son[a-z]+\s*=/i)
    expect(html).not.toMatch(/(href|src)\s*=\s*"\s*(javascript|data|vbscript|file|http):/i)
    expect(html).not.toMatch(/(href|src)\s*=\s*"\/\//i)
  })

  it('shows the raw HTML of the file as text', () => {
    expect(html).toContain('&lt;script&gt;alert(&quot;block&quot;)&lt;/script&gt;')
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;')
    expect(html).toContain('&lt;iframe src=&quot;https://evil.example&quot;&gt;&lt;/iframe&gt;')
    expect(html).toContain('&lt;a href=&quot;javascript:alert(3)&quot;&gt;')
  })

  it('makes links only of project files, https addresses and anchors', () => {
    const hrefs = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1])
    expect(hrefs).toEqual(['#.docs/other.md', 'https://example.com/docs', '#doc-notes'])
    for (const text of ['js', 'JS', 'data', 'vb', 'file', 'plain', 'mail', 'up', 'abs', 'proto'])
      expect(html).toMatch(new RegExp(`<span class="doc-link-off"[^>]*>${text}</span>`))
  })

  it('never requests an image from the web or from outside the project', () => {
    const c = ctx()
    renderToStaticMarkup(createElement(DocMarkdown, { text: HOSTILE, ctx: c }))
    expect(html).toContain('[remote]')
    expect(html).toContain('[up]')
    expect(c.loadImage).not.toHaveBeenCalled()
  })
})

describe('rendering an ordinary document', () => {
  it('renders headings with ids one level down, task lists, tables, code and entities', () => {
    const html = render(
      [
        '# Guide',
        '## Guide',
        '- [x] done',
        '- [ ] open',
        '',
        '3. three',
        '4. four',
        '',
        '| a | b |',
        '|:--|--:|',
        '| 1 | **2** |',
        '',
        '```ts',
        'const a = "<b>"',
        '```',
        '',
        'Fish &amp; chips &copy; `a<b` \\* ~~gone~~',
        '',
        '> quoted',
        '',
        '<!-- a comment is left out -->'
      ].join('\n')
    )
    expect(html).toContain('<h2 id="doc-guide" tabindex="-1">Guide</h2>')
    expect(html).toContain('<h3 id="doc-guide-1" tabindex="-1">Guide</h3>')
    expect(html).toContain('<input type="checkbox" disabled="" aria-label="zrobione" checked=""/>')
    expect(html).toContain('<ol start="3">')
    expect(html).toContain('<th style="text-align:left">a</th>')
    expect(html).toContain('<td style="text-align:right"><strong>2</strong></td>')
    expect(html).toContain('<code class="language-ts">const a = &quot;&lt;b&gt;&quot;</code>')
    expect(html).toContain('Fish &amp; chips © <code>a&lt;b</code> * <del>gone</del>')
    expect(html).toContain('<blockquote><p>quoted</p></blockquote>')
    expect(html).not.toContain('comment')
  })

  it('decodes entities without making markup', () => {
    expect(decodeEntities('&lt;b&gt; &#x41; &#66; &unknown; &#0;')).toBe('<b> A B &unknown; &#0;')
  })
})
