/*
 * Renders a project's Markdown document for the Documents view as React elements, read only. The text is split
 * into tokens by marked (GitHub flavour) and every token becomes an element here, so no HTML string is ever inserted
 * into the page: raw HTML in a file is shown as text, HTML comments are left out, and a script, an event attribute or
 * a frame in a file is never run. Links follow the shared link rule: an anchor scrolls the document, a file of the
 * project opens through the view, an `https:` address opens in the system browser, and every other link is plain
 * text. An image is shown only when the view loads it from the project folder; an image from the web is never
 * requested. A Mermaid block becomes a diagram (MermaidBlock.tsx) and LaTeX a formula (Formula.tsx). Headings get
 * ids from their text so in-document links work, one level below the view's own title.
 */

import { ExternalLink } from 'lucide-react'
import { Marked, type Token, type Tokens } from 'marked'
import { createElement, Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { resolveDocLink, slugify } from '@shared/documents'
import { Formula } from '../components/Formula'
import { MermaidBlock } from '../components/MermaidBlock'
import { mathExtension } from './math'
import { isMermaidBlock } from './mermaid'

export interface DocContext {
  from: string
  onFile: (path: string, anchor: string) => void
  onAnchor: (id: string) => void
  onExternal: (url: string) => void
  loadImage: (src: string) => Promise<string | null>
}

const lexer = new Marked({ gfm: true, breaks: false }).use(mathExtension)

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: String.fromCharCode(160),
  copy: '©',
  reg: '®',
  trade: '™',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  laquo: '«',
  raquo: '»',
  ldquo: '“',
  rdquo: '”',
  bdquo: '„',
  lsquo: '‘',
  rsquo: '’',
  middot: '·',
  times: '×',
  rarr: '→',
  larr: '←',
  uarr: '↑',
  darr: '↓',
  check: '✓',
  deg: '°'
}

export function decodeEntities(text: string): string {
  return text.replace(/&(#\d{1,7}|#x[\da-f]{1,6}|[a-z]+);/gi, (whole, name: string) => {
    if (name[0] === '#') {
      const code = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
      return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : whole
    }
    return (Object.hasOwn(ENTITIES, name.toLowerCase()) ? ENTITIES[name.toLowerCase()] : undefined) ?? whole
  })
}

const withoutFinalNewlines = (text: string): string => {
  let end = text.length
  while (end > 0 && text[end - 1] === '\n') end -= 1
  return text.slice(0, end)
}

const isComment = (html: string) => /^\s*<!--[\s\S]*-->\s*$/.test(html)

class Slugs {
  private seen = new Map<string, number>()
  next(text: string): string {
    const base = slugify(text) || 'section'
    const n = this.seen.get(base) ?? 0
    this.seen.set(base, n + 1)
    return n ? `${base}-${n}` : base
  }
}

function plainText(tokens: Token[] | undefined): string {
  return (tokens ?? [])
    .map((t) => ('tokens' in t && t.tokens ? plainText(t.tokens) : 'text' in t ? decodeEntities(String(t.text)) : ''))
    .join('')
}

function DocLink({ token, ctx, children }: { token: Tokens.Link; ctx: DocContext; children?: ReactNode }) {
  const link = resolveDocLink(ctx.from, token.href)
  if (link.kind === 'external')
    return (
      <a
        href={link.url}
        title={token.title || `${link.url} — otwiera się w przeglądarce systemowej`}
        rel="noreferrer noopener"
        onClick={(e) => {
          e.preventDefault()
          ctx.onExternal(link.url)
        }}
      >
        {children}
        <ExternalLink className="doc-external" size={11} aria-hidden="true" />
      </a>
    )
  if (link.kind === 'file')
    return (
      <a
        href={`#${encodeURI(link.path)}`}
        title={token.title || link.path}
        onClick={(e) => {
          e.preventDefault()
          ctx.onFile(link.path, link.anchor)
        }}
      >
        {children}
      </a>
    )
  if (link.kind === 'anchor') {
    const id = slugify(link.id)
    return (
      <a
        href={`#doc-${id}`}
        onClick={(e) => {
          e.preventDefault()
          ctx.onAnchor(id)
        }}
      >
        {children}
      </a>
    )
  }
  return (
    <span
      className="doc-link-off"
      title={
        link.reason === 'outside'
          ? 'Link prowadzi poza folder projektu — nie jest otwierany.'
          : 'Ten link nie jest otwierany: aplikacja otwiera tylko adresy https: i pliki projektu.'
      }
    >
      {children}
    </span>
  )
}

function DocImage({ token, ctx }: { token: Tokens.Image; ctx: DocContext }) {
  const kind = resolveDocLink(ctx.from, token.href).kind
  const [loaded, setLoaded] = useState<{ src: string; url: string | null }>()
  useEffect(() => {
    if (kind !== 'file') return undefined
    let alive = true
    ctx.loadImage(token.href).then(
      (url) => alive && setLoaded({ src: token.href, url: url && url.startsWith('data:image/') ? url : null }),
      () => alive && setLoaded({ src: token.href, url: null })
    )
    return () => {
      alive = false
    }
  }, [kind, token.href, ctx])
  const alt = token.text || ''
  if (kind !== 'file')
    return (
      <span className="doc-image-off" title="Obrazy spoza folderu projektu nie są wczytywane.">
        [{alt || 'obraz'}]
      </span>
    )
  const current = loaded?.src === token.href ? loaded : undefined
  if (!current?.url)
    return (
      <span className="doc-image-off" title={current ? 'Nie udało się wczytać obrazu z projektu.' : undefined}>
        [{alt || 'obraz'}]
      </span>
    )
  return <img src={current.url} alt={alt} title={token.title || undefined} />
}

const h = createElement

const formula = ({ raw, tex, display }: Tokens.Generic): ReactNode => h(Formula, { raw, tex, display })
const alignOf = (a: Tokens.TableCell['align']) => (a ? { textAlign: a } : undefined)

function inline(tokens: Token[] | undefined, ctx: DocContext): ReactNode[] {
  return (tokens ?? []).map((t) => {
    switch (t.type) {
      case 'text':
        return 'tokens' in t && t.tokens?.length
          ? h('span', null, ...inline(t.tokens, ctx))
          : decodeEntities((t as Tokens.Text).text)
      case 'escape':
        return decodeEntities((t as Tokens.Escape).text)
      case 'strong':
        return h('strong', null, ...inline((t as Tokens.Strong).tokens, ctx))
      case 'em':
        return h('em', null, ...inline((t as Tokens.Em).tokens, ctx))
      case 'del':
        return h('del', null, ...inline((t as Tokens.Del).tokens, ctx))
      case 'codespan':
        return h('code', null, decodeEntities((t as Tokens.Codespan).text))
      case 'br':
        return h('br')
      case 'link':
        return h(DocLink, { token: t as Tokens.Link, ctx }, ...inline((t as Tokens.Link).tokens, ctx))
      case 'image':
        return h(DocImage, { token: t as Tokens.Image, ctx })
      case 'html':
        return isComment(t.raw) ? null : h('code', { className: 'doc-raw' }, t.raw)
      case 'checkbox':
        return null
      case 'math':
        return formula(t)
      default:
        return 'tokens' in t && t.tokens ? h('span', null, ...inline(t.tokens, ctx)) : (t.raw ?? '')
    }
  })
}

function listItem(item: Tokens.ListItem, ctx: DocContext, slugs: Slugs): ReactNode {
  const box = item.task
    ? h('input', {
        type: 'checkbox',
        checked: Boolean(item.checked),
        disabled: true,
        'aria-label': item.checked ? 'zrobione' : 'otwarte'
      })
    : null
  return h('li', { className: item.task ? 'doc-task' : undefined }, box, ...blocks(item.tokens, ctx, slugs))
}

function table(t: Tokens.Table, ctx: DocContext): ReactNode {
  const head = h('tr', null, ...t.header.map((c) => h('th', { style: alignOf(c.align) }, ...inline(c.tokens, ctx))))
  const rows = t.rows.map((row) =>
    h('tr', null, ...row.map((c) => h('td', { style: alignOf(c.align) }, ...inline(c.tokens, ctx))))
  )
  return h('table', null, h('thead', null, head), h('tbody', null, ...rows))
}

function blocks(tokens: Token[] | undefined, ctx: DocContext, slugs: Slugs): ReactNode[] {
  return (tokens ?? []).map((t) => {
    switch (t.type) {
      case 'space':
      case 'def':
      case 'checkbox':
        return null
      case 'heading': {
        const head = t as Tokens.Heading
        const id = `doc-${slugs.next(plainText(head.tokens) || head.text)}`
        return h(`h${Math.min(6, head.depth + 1)}`, { id, tabIndex: -1 }, ...inline(head.tokens, ctx))
      }
      case 'paragraph':
        return h('p', null, ...inline((t as Tokens.Paragraph).tokens, ctx))
      case 'text': {
        const text = t as Tokens.Text
        return text.tokens?.length ? h('span', null, ...inline(text.tokens, ctx)) : decodeEntities(text.text)
      }
      case 'code': {
        const code = t as Tokens.Code
        if (isMermaidBlock(code.lang)) return h(MermaidBlock, { source: code.text })
        const lang = /^[\w+-]{1,30}$/.test(code.lang ?? '') ? `language-${code.lang}` : undefined
        return h('pre', null, h('code', { className: lang }, code.text))
      }
      case 'mathBlock':
        return h('p', null, formula(t))
      case 'blockquote':
        return h('blockquote', null, ...blocks((t as Tokens.Blockquote).tokens, ctx, slugs))
      case 'hr':
        return h('hr')
      case 'list': {
        const list = t as Tokens.List
        const items = list.items.map((item) => listItem(item, ctx, slugs))
        return list.ordered
          ? h('ol', { start: typeof list.start === 'number' && list.start !== 1 ? list.start : undefined }, ...items)
          : h('ul', { className: list.items.some((x) => x.task) ? 'doc-tasks' : undefined }, ...items)
      }
      case 'table':
        return table(t as Tokens.Table, ctx)
      case 'html':
        return isComment(t.raw)
          ? null
          : h(
              'pre',
              { className: 'doc-raw', title: 'Kod HTML z pliku — pokazany jako tekst, nie uruchamiany.' },
              h('code', null, withoutFinalNewlines(t.raw))
            )
      default:
        return 'tokens' in t && t.tokens ? h('p', null, ...inline(t.tokens, ctx)) : null
    }
  })
}

export function renderDocument(text: string, ctx: DocContext): ReactNode {
  return h(Fragment, null, ...blocks(lexer.lexer(text), ctx, new Slugs()))
}

export function DocMarkdown({ text, ctx }: { text: string; ctx: DocContext }) {
  return useMemo(() => renderDocument(text, ctx), [text, ctx])
}
