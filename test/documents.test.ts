/*
 * Tests the Documents view's shared rules and reader: front matter and titles, the fields of a decision record, the
 * changelog with its unreleased part first, the link rule (anchors, project files, https only, nothing out of the
 * project folder, hidden schemes), the search, and the reader on a throwaway project: the index, reading one
 * document, refusing a path or a link out of the folder, and images only from inside it. A scan of the renderer's
 * source makes sure it never inserts an HTML string into the page.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  adrRecord,
  docPrompt,
  docTitle,
  frontMatter,
  resolveDocLink,
  searchDocs,
  slugify,
  unreleasedFirst
} from '@shared/documents'
import { docsAsset, docsIndex, docsRead, docsSearch, docsStamp } from '../src/main/services/documents'

const temp: string[] = []
const project = (files: Record<string, string | Buffer>): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-docs-'))
  temp.push(root)
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(root, rel)
    fs.mkdirSync(path.dirname(full), { recursive: true })
    fs.writeFileSync(full, content)
  }
  return root
}
afterAll(() => temp.forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
)

describe('front matter and titles', () => {
  it('reads simple front matter and the first level-one heading', () => {
    const fm = frontMatter('---\ntitle: "Use SQLite"\nstatus: accepted\n---\n# Other\n')
    expect(fm.data).toEqual({ title: 'Use SQLite', status: 'accepted' })
    expect(fm.lines).toBe(4)
    expect(docTitle('a.md', '# **Getting** started\n## x')).toBe('Getting started')
    expect(docTitle('a.md', 'Setext title\n===\n')).toBe('Setext title')
    expect(docTitle('a.md', '```\n# not a title\n```\n## Second\n')).toBe('a.md')
    expect(docTitle('docs/b.md', '---\ntitle: From front matter\n---\n# Heading\n')).toBe('From front matter')
  })
})

describe('decision records', () => {
  it('reads number, title, status and date from front matter', () => {
    const adr = adrRecord(
      '.docs/adr/0007-sqlite.md',
      '---\nstatus: Accepted\ndate: 2026-03-02\n---\n# Use SQLite for the local cache\n'
    )
    expect(adr).toEqual({
      path: '.docs/adr/0007-sqlite.md',
      number: '7',
      title: 'Use SQLite for the local cache',
      status: 'Accepted',
      date: '2026-03-02'
    })
  })

  it('falls back to the body in the common formats', () => {
    expect(
      adrRecord('adr/ADR-012.md', '# ADR 12: Split the worker\n\nStatus: Superseded\nDate: 2025-01-01\n')
    ).toMatchObject({ number: '12', title: 'Split the worker', status: 'Superseded', date: '2025-01-01' })
    expect(adrRecord('doc/adr/3-use-x.md', '# 3. Use X\n\n## Status\n\nProposed\n\n## Context\n')).toMatchObject({
      number: '3',
      title: 'Use X',
      status: 'Proposed',
      date: ''
    })
    expect(adrRecord('docs/adr/0002-keep-it-light.md', 'no heading\n')).toMatchObject({
      number: '2',
      title: 'keep it light',
      status: ''
    })
  })
})

describe('changelog', () => {
  it('moves the unreleased section first and keeps everything else', () => {
    const text = '# Changelog\n\nIntro.\n\n## [1.0.0]\n\n- one\n\n## [Unreleased]\n\n### Added\n\n- next\n'
    const out = unreleasedFirst(text)
    expect(out.indexOf('## [Unreleased]')).toBeLessThan(out.indexOf('## [1.0.0]'))
    expect(out.indexOf('Intro.')).toBeLessThan(out.indexOf('## [Unreleased]'))
    expect(out.indexOf('- next')).toBeLessThan(out.indexOf('## [1.0.0]'))
    expect(out).toContain('- one')
    expect(
      out
        .split('\n')
        .filter((l) => l.trim())
        .toSorted()
    ).toEqual(
      text
        .split('\n')
        .filter((l) => l.trim())
        .toSorted()
    )
  })
  it('leaves a changelog alone when the unreleased part is already first or missing', () => {
    const first = '# C\n\n## Unreleased\n\n- a\n\n## 1.0\n'
    expect(unreleasedFirst(first)).toBe(first)
    expect(unreleasedFirst('# C\n\n## 1.0\n')).toBe('# C\n\n## 1.0\n')
  })
})

describe('links in a document', () => {
  it('resolves anchors and files of the project', () => {
    expect(resolveDocLink('.docs/how-to/a.md', '#usage')).toEqual({ kind: 'anchor', id: 'usage' })
    expect(resolveDocLink('.docs/how-to/a.md', '../README.md#top')).toEqual({
      kind: 'file',
      path: '.docs/README.md',
      anchor: 'top'
    })
    expect(resolveDocLink('.docs/a.md', '/docs/b%20c.md')).toEqual({ kind: 'file', path: 'docs/b c.md', anchor: '' })
    expect(resolveDocLink('README.md', 'b.md?x=1')).toEqual({ kind: 'file', path: 'b.md', anchor: '' })
  })
  it('opens only https addresses outside the app', () => {
    expect(resolveDocLink('a.md', 'https://example.com/x')).toEqual({ kind: 'external', url: 'https://example.com/x' })
    expect(resolveDocLink('a.md', 'HTTPS://example.com')).toEqual({ kind: 'external', url: 'https://example.com/' })
    for (const href of [
      'http://example.com',
      'javascript:alert(1)',
      'JaVaScRiPt:alert(1)',
      ' javascript:alert(1)',
      'java\tscript:alert(1)',
      'java\u0000script:alert(1)',
      'java\u200bscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:x',
      'file:///etc/passwd',
      'mailto:a@b.c',
      '//evil.example/x',
      '\\\\server\\share'
    ])
      expect(resolveDocLink('a.md', href).kind).toBe('blocked')
  })
  it('refuses a link out of the project folder', () => {
    expect(resolveDocLink('README.md', '../outside.md')).toEqual({ kind: 'blocked', reason: 'outside' })
    expect(resolveDocLink('.docs/a.md', '../../../etc/passwd')).toEqual({ kind: 'blocked', reason: 'outside' })
    expect(resolveDocLink('a.md', 'C:/Windows/win.ini')).toEqual({ kind: 'blocked', reason: 'outside' })
    expect(resolveDocLink('a.md', '/../x.md')).toEqual({ kind: 'blocked', reason: 'outside' })
  })
  it('makes heading ids like the code hosts do', () => {
    expect(slugify('Getting Started: the 1st step!')).toBe('getting-started-the-1st-step')
    expect(slugify('Zażółć gęślą')).toBe('zażółć-gęślą')
  })
})

describe('search and prompt', () => {
  it('finds titles first, then lines of text', () => {
    const hits = searchDocs(
      [
        { path: 'README.md', title: 'Shop', text: '# Shop\nThe cart keeps prices in cents.\n' },
        { path: '.docs/cart.md', title: 'Cart', text: '# Cart\nNothing here.\n' }
      ],
      'cart'
    )
    expect(hits.map((h) => [h.path, h.inTitle, h.line])).toEqual([
      ['.docs/cart.md', true, 1],
      ['README.md', false, 2],
      ['.docs/cart.md', false, 1]
    ])
    expect(searchDocs([], '  ')).toEqual([])
  })
  it('names the file in the prompt', () => {
    expect(docPrompt('.docs/adr/0001-x.md', 'Use X')).toContain('.docs/adr/0001-x.md')
  })
})

describe('docs reader', () => {
  const files = {
    'README.md': '# Shop\n\nSee [the guide](.docs/guide.md).\n',
    'CHANGELOG.md': '# Changelog\n\n## [1.0.0]\n- a\n\n## [Unreleased]\n- b\n',
    '.docs/guide.md': '# Guide\n\n![logo](img/logo.png)\n',
    '.docs/img/logo.png': PNG,
    '.docs/adr/0001-record.md': '---\nstatus: accepted\ndate: 2026-01-02\n---\n# Record decisions\n',
    '.docs/adr/0002-use-sqlite.md': '# 2. Use SQLite\n\n## Status\n\nProposed\n',
    'docs/api.md': '# API\n\nThe cart endpoint.\n',
    'adr/0003-top.md': '# Top level decision\n',
    'docs/notes.txt': 'not markdown',
    'node_modules/x/docs/a.md': '# skipped\n',
    'src/index.ts': 'export {}\n'
  }

  it('lists the readme, the changelog, the two folders as trees and the decision records', () => {
    const root = project(files)
    const index = docsIndex(root)
    expect(index.readme).toEqual({ path: 'README.md', title: 'Shop', kind: 'readme' })
    expect(index.changelog?.path).toBe('CHANGELOG.md')
    expect(index.trees.map((t) => t.root)).toEqual(['.docs', 'docs'])
    const docs = index.trees[0].nodes
    expect(docs.map((n) => [n.name, n.dir])).toEqual([
      ['guide.md', false],
      ['adr', true]
    ])
    expect(index.trees[1].nodes.map((n) => n.name)).toEqual(['api.md'])
    expect(index.adrs.map((a) => [a.number, a.title, a.status, a.date])).toEqual([
      ['1', 'Record decisions', 'accepted', '2026-01-02'],
      ['2', 'Use SQLite', 'Proposed', ''],
      ['3', 'Top level decision', '', '']
    ])
    expect(index.files.find((f) => f.path === 'adr/0003-top.md')?.kind).toBe('adr')
    expect(index.files.some((f) => f.path.includes('node_modules') || f.path.endsWith('.txt'))).toBe(false)
    expect(docsStamp(root)).toBe(index.stamp)
  })

  it('reads one document and refuses other files and paths out of the project', () => {
    const outside = project({ 'secret.md': '# secret\n' })
    const root = project(files)
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(root, 'linked.md'))
    expect(docsRead(root, '.docs/guide.md').text).toContain('# Guide')
    expect(() => docsRead(root, 'src/index.ts')).toThrow('To nie jest plik Markdown.')
    expect(() => docsRead(root, '../secret.md')).toThrow('Ścieżka poza katalogiem projektu.')
    expect(() => docsRead(root, path.join(outside, 'secret.md'))).toThrow('Ścieżka poza katalogiem projektu.')
    expect(() => docsRead(root, 'linked.md')).toThrow('Ścieżka poza katalogiem projektu.')
    fs.writeFileSync(path.join(root, 'bad.md'), Buffer.from([0x23, 0x20, 0xff, 0xfe]))
    expect(docsRead(root, 'bad.md')).toEqual({ path: 'bad.md', error: 'encoding' })
  })

  it('gives an image only from inside the project and only of an image type', () => {
    const outside = project({ 'x.png': PNG })
    const root = project(files)
    fs.symlinkSync(path.join(outside, 'x.png'), path.join(root, '.docs', 'linked.png'))
    expect(docsAsset(root, '.docs/guide.md', 'img/logo.png')).toMatch(/^data:image\/png;base64,/)
    expect(docsAsset(root, '.docs/guide.md', '../../x.png')).toBeNull()
    expect(docsAsset(root, '.docs/guide.md', 'linked.png')).toBeNull()
    expect(docsAsset(root, '.docs/guide.md', 'https://example.com/x.png')).toBeNull()
    expect(docsAsset(root, '.docs/guide.md', '../README.md')).toBeNull()
    expect(docsAsset(root, '.docs/guide.md', 'img/missing.png')).toBeNull()
  })

  it('searches the titles and the text of the listed files only', () => {
    const root = project(files)
    const hits = docsSearch(root, 'cart')
    expect(hits.map((h) => h.path)).toEqual(['docs/api.md'])
    expect(docsSearch(root, 'skipped')).toEqual([])
    expect(docsSearch(root, ' ')).toEqual([])
  })

  it('writes nothing', () => {
    const root = project(files)
    const before = fs.readdirSync(root, { recursive: true }).toSorted()
    docsIndex(root)
    docsSearch(root, 'a')
    docsRead(root, 'README.md')
    expect(fs.readdirSync(root, { recursive: true }).toSorted()).toEqual(before)
  })
})

describe('the Documents renderer', () => {
  it('never inserts an HTML string into the page', () => {
    for (const file of ['src/renderer/src/lib/doc-render.tsx', 'src/renderer/src/views/Documents.tsx']) {
      const source = fs.readFileSync(path.resolve(__dirname, '..', file), 'utf8')
      expect(source).not.toMatch(/dangerouslySetInnerHTML|innerHTML|outerHTML|insertAdjacentHTML|srcdoc/)
    }
  })
})
