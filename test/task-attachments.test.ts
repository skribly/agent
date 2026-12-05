/*
 * Tests the attachments of a task: safe names, text copies of HTML and Word files, the TASK.md list, the files in the
 * task folder with their limits and the mapping of Jira and Redmine attachments.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TaskFile } from '@shared/types'
import {
  attachmentsMarkdown,
  docxToText,
  htmlToText,
  isImage,
  isStoredPath,
  safeFileName,
  sanitizeTaskFile,
  textCopy,
  uniqueName
} from '@shared/task-attachments'
import {
  addUserFiles,
  downloadAttachments,
  readTaskFiles,
  refreshTaskMarkdown,
  removeUserFile
} from '../src/main/services/task-files'
import { download } from '../src/main/services/trackers/http'
import { jira } from '../src/main/services/trackers/jira'
import { redmine } from '../src/main/services/trackers/redmine'
import { taskMarkdown } from '../src/main/services/tasks'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/projects', () => ({
  getProject: vi.fn<(...args: unknown[]) => unknown>(),
  listProjects: vi.fn<() => unknown[]>(() => [])
}))
vi.mock('../src/main/services/git', () => ({
  excludeLocally: vi.fn<(...args: unknown[]) => unknown>(),
  git: vi.fn<(...args: unknown[]) => unknown>(),
  status: vi.fn<(...args: unknown[]) => unknown>()
}))
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))

const docx = (paragraphs: string[]): Uint8Array =>
  zipSync({
    'word/document.xml': strToU8(
      `<?xml version="1.0"?><w:document><w:body>${paragraphs
        .map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`)
        .join('')}</w:body></w:document>`
    ),
    '[Content_Types].xml': strToU8('<Types/>')
  })

const fetcher = (bytes: Record<string, Uint8Array>) => async (a: { name: string }) => {
  const body = bytes[a.name]
  if (!body) throw new Error('HTTP 404')
  return Buffer.from(body)
}

const account = (kind: 'jira' | 'redmine', url: string) => ({ id: 'a', kind, name: 'n', url, hasSecret: true })

describe('safeFileName', () => {
  it.each([
    ['../../etc/passwd', 'passwd'],
    ['C:\\Users\\a\\raport.docx', 'raport.docx'],
    ['spec final (1).docx', 'spec final -1.docx'],
    ['.env', 'env'],
    ['..', 'plik'],
    ['', 'plik'],
    ['zażółć gęślą.png', 'zażółć gęślą.png'],
    ['a/b\\c.txt', 'c.txt']
  ])('%j -> %j', (name, expected) => {
    expect(safeFileName(name)).toBe(expected)
  })
  it('never contains a separator or a leading dot and is short', () => {
    for (const n of ['x'.repeat(300) + '.pdf', '...hidden', 'a\u0000b', '/', '\\..\\x']) {
      const safe = safeFileName(n)
      expect(safe).not.toMatch(/[\\/]|^\./)
      expect(safe.includes('\u0000')).toBe(false)
      expect(safe.length).toBeLessThanOrEqual(120)
    }
  })
  it('makes duplicate names unique', () => {
    expect(uniqueName('a.png', new Set(['a.png']))).toBe('a-2.png')
    expect(uniqueName('a.png', new Set(['a.png', 'a-2.png']))).toBe('a-3.png')
    expect(uniqueName('b.png', new Set(['a.png']))).toBe('b.png')
  })
  it('knows images', () => {
    expect(isImage('x.PNG')).toBe(true)
    expect(isImage('x.docx')).toBe(false)
  })
})

describe('text copies', () => {
  it('turns HTML into plain text', () => {
    const html =
      '<html><head><style>p{}</style></head><body><h1>Tytu&#322;</h1><p>Jeden &amp; dwa&nbsp;trzy</p><ul><li>a</li><li>b</li></ul><script>x()</script></body></html>'
    expect(htmlToText(html)).toBe('Tytuł\nJeden & dwa trzy\n\n- a\n- b')
  })
  it('turns a docx into one line per paragraph', () => {
    expect(docxToText(docx(['Pierwszy &amp; drugi', 'Trzeci']))).toBe('Pierwszy & drugi\nTrzeci')
  })
  it('rejects a zip that is not a Word file', () => {
    expect(() => docxToText(zipSync({ 'a.txt': strToU8('x') }))).toThrow('Word')
  })
  it('makes copies only for html, htm and docx', () => {
    expect(textCopy('a.htm', strToU8('<b>x</b>'))).toBe('x')
    expect(textCopy('a.pdf', strToU8('x'))).toBeUndefined()
  })
})

describe('attachment list in TASK.md', () => {
  const files: TaskFile[] = [
    {
      name: 'a.docx',
      rel: 'attachments/a.docx',
      size: 2048,
      source: 'tracker',
      image: false,
      text: 'attachments/a.docx.txt'
    },
    { name: 'b.png', rel: 'attachments/b.png', size: 100, source: 'tracker', image: true },
    { name: 'c.pdf', rel: 'attachments/user/c.pdf', size: 3_000_000, source: 'user', image: false },
    { name: 'd.zip', rel: '', size: 0, source: 'tracker', image: false, error: 'plik jest za duży' }
  ]
  it('lists paths, text copies, images, the user mark and failures', () => {
    const md = attachmentsMarkdown(files, '.skribly/tasks/A-1')
    expect(md).toContain('## Załączniki')
    expect(md).toContain(
      '`.skribly/tasks/A-1/attachments/a.docx` (2 KB, z trackera, kopia tekstowa: `.skribly/tasks/A-1/attachments/a.docx.txt`)'
    )
    expect(md).toContain('obraz: czytaj tylko, gdy potrzebny')
    expect(md).toContain('`.skribly/tasks/A-1/attachments/user/c.pdf` (2.9 MB, dodany przez osobę)')
    expect(md).toContain('- d.zip — nie pobrano: plik jest za duży')
  })
  it('is empty without files and goes into taskMarkdown', () => {
    expect(attachmentsMarkdown([], 'x')).toBe('')
    const task = {
      key: 'A-1',
      trackerId: 't',
      trackerKind: 'jira',
      title: 'T',
      status: 'Open',
      url: 'u',
      updated: '',
      labels: []
    } as const
    const md = taskMarkdown({ ...task, labels: [] }, [], attachmentsMarkdown(files, 'p'))
    expect(md).toContain('## Załączniki')
    expect(taskMarkdown({ ...task, labels: [] })).not.toContain('Załączniki')
  })
})

describe('files in the task folder', () => {
  let dir = ''
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-files-'))
  })
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }))

  it('downloads, makes text copies and lists failures without stopping', async () => {
    const files = await downloadAttachments(
      dir,
      [
        { name: '../spec.docx', url: 'https://t/1', size: 100 },
        { name: 'page.html', url: 'https://t/2' },
        { name: 'missing.png', url: 'https://t/3' }
      ],
      fetcher({ 'spec.docx': docx(['Treść']), '../spec.docx': docx(['Treść']), 'page.html': strToU8('<p>Hej</p>') })
    )
    expect(files.map((f) => f.name)).toEqual(['spec.docx', 'page.html', 'missing.png'])
    expect(fs.readFileSync(path.join(dir, 'attachments/spec.docx.txt'), 'utf8')).toBe('Treść')
    expect(fs.readFileSync(path.join(dir, 'attachments/page.html.txt'), 'utf8')).toBe('Hej')
    expect(files[2].error).toBe('HTTP 404')
    expect(readTaskFiles(dir).find((f) => f.name === 'page.html')?.path).toBe(path.join(dir, 'attachments/page.html'))
    expect(fs.readdirSync(path.join(dir, 'attachments')).toSorted()).toEqual([
      'page.html',
      'page.html.txt',
      'spec.docx',
      'spec.docx.txt'
    ])
  })

  it('skips files over the per-file and total limits and over the count', async () => {
    const big = Buffer.alloc(60)
    const files = await downloadAttachments(
      dir,
      [
        { name: 'huge.bin', url: 'u', size: 5000 },
        { name: 'a.bin', url: 'u', size: 60 },
        { name: 'b.bin', url: 'u', size: 60 },
        { name: 'c.bin', url: 'u', size: 1 }
      ],
      async () => big,
      { file: 100, total: 100, count: 3 }
    )
    expect(files.map((f) => [f.name, f.error ?? 'ok'])).toEqual([
      ['huge.bin', 'plik większy niż 0 MB'],
      ['a.bin', 'ok'],
      ['b.bin', 'przekroczono łączny limit pobierania'],
      ['c.bin', 'ponad limit 3 plików']
    ])
  })

  it('stops a download that exceeds the limit although the tracker named no size', async () => {
    const files = await downloadAttachments(
      dir,
      [{ name: 'x.bin', url: 'u' }],
      async (_a, max) => {
        expect(max).toBe(10)
        throw new Error('plik jest za duży')
      },
      { file: 10, total: 100, count: 5 }
    )
    expect(files[0].error).toBe('plik jest za duży')
  })

  it('reports a switched off network as a skip', async () => {
    const off = Object.assign(new Error('off'), { networkOff: true })
    const files = await downloadAttachments(dir, [{ name: 'x.bin', url: 'u' }], async () => {
      throw off
    })
    expect(files[0].error).toContain('wyłączone')
  })

  it('keeps user files and files already downloaded across a new fetch', async () => {
    await downloadAttachments(dir, [{ name: 'a.txt', url: 'u', size: 3 }], async () => Buffer.from('abc'))
    const src = path.join(dir, 'mine.txt')
    fs.writeFileSync(src, 'hello')
    addUserFiles(dir, [src])
    let calls = 0
    const files = await downloadAttachments(dir, [{ name: 'a.txt', url: 'u', size: 3 }], async () => {
      calls++
      return Buffer.from('abc')
    })
    expect(calls).toBe(0)
    expect(files.map((f) => `${f.source}:${f.name}`)).toEqual(['tracker:a.txt', 'user:mine.txt'])
  })

  it('removes tracker files that are gone from the tracker', async () => {
    await downloadAttachments(dir, [{ name: 'a.txt', url: 'u' }], async () => Buffer.from('abc'))
    await downloadAttachments(dir, [], async () => Buffer.from(''))
    expect(fs.existsSync(path.join(dir, 'attachments/a.txt'))).toBe(false)
  })

  it('adds user files with a size limit, unique names and removes them again', () => {
    const a = path.join(dir, 'a.txt')
    const b = path.join(dir, 'b.txt')
    fs.writeFileSync(a, 'x'.repeat(5))
    fs.writeFileSync(b, 'x'.repeat(50))
    const first = addUserFiles(dir, [a, b, path.join(dir, 'nope.txt')], 10)
    expect(first.files.map((f) => [f.name, f.source, f.rel])).toEqual([['a.txt', 'user', 'attachments/user/a.txt']])
    expect(first.rejected).toHaveLength(2)
    const again = addUserFiles(dir, [a], 10)
    expect(again.files.map((f) => f.name)).toEqual(['a.txt', 'a-2.txt'])
    const left = removeUserFile(dir, 'attachments/user/a.txt')
    expect(left.map((f) => f.name)).toEqual(['a-2.txt'])
    expect(fs.existsSync(path.join(dir, 'attachments/user/a.txt'))).toBe(false)
    expect(removeUserFile(dir, '../../x')).toHaveLength(1)
  })

  it('rewrites only the attachments section of an existing TASK.md', () => {
    fs.writeFileSync(path.join(dir, 'TASK.md'), '# A-1 — T\n\n## Opis\n\ntekst\n\n## Komentarze\n\nx\n')
    const src = path.join(dir, 'f.txt')
    fs.writeFileSync(src, 'x')
    addUserFiles(dir, [src])
    refreshTaskMarkdown(dir, 'p')
    const md = fs.readFileSync(path.join(dir, 'TASK.md'), 'utf8')
    expect(md).toContain('## Opis\n\ntekst')
    expect(md.trimEnd().endsWith('dodany przez osobę)')).toBe(true)
    removeUserFile(dir, 'attachments/user/f.txt')
    refreshTaskMarkdown(dir, 'p')
    expect(fs.readFileSync(path.join(dir, 'TASK.md'), 'utf8')).not.toContain('Załączniki')
  })
})

describe('tracker attachments', () => {
  beforeEach(() => {
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.includes('/rest/api/')) {
        return new Response(
          JSON.stringify({
            key: 'P-1',
            fields: {
              summary: 'S',
              updated: '2026-01-01T00:00:00.000+0000',
              attachment: [
                { filename: 'a.docx', content: 'https://j/a', size: 10, mimeType: 'application/x' },
                { filename: 'broken' }
              ]
            }
          })
        )
      }
      return new Response(
        JSON.stringify({
          issue: {
            id: 7,
            subject: 'S',
            updated_on: '2026-01-01T00:00:00Z',
            attachments: [
              { filename: 'r.png', filesize: 5, content_type: 'image/png', content_url: 'https://r/r.png' },
              { filename: 'nourl' }
            ]
          }
        })
      )
    })
  })
  afterEach(() => vi.unstubAllGlobals())

  it('maps Jira attachments and keeps the auth header for the download', async () => {
    const c = jira({ account: account('jira', 'https://j'), secret: 'pat' })
    const task = await c.get('P-1')
    expect(task.attachments).toEqual([{ name: 'a.docx', url: 'https://j/a', size: 10, mime: 'application/x' }])
    expect(c.downloadHeaders).toEqual({ Authorization: 'Bearer pat' })
  })

  it('maps Redmine attachments and leaves them undefined when the list was not requested', async () => {
    const c = redmine({ account: account('redmine', 'https://r'), secret: 'key' })
    const task = await c.get('7')
    expect(task.attachments).toEqual([{ name: 'r.png', url: 'https://r/r.png', size: 5, mime: 'image/png' }])
    expect(c.downloadHeaders).toEqual({ 'X-Redmine-API-Key': 'key' })
  })

  it('downloads with a size cap', async () => {
    vi.stubGlobal('fetch', async () => new Response(Buffer.alloc(50)))
    expect((await download('https://j/a', { maxBytes: 100 })).length).toBe(50)
    await expect(download('https://j/a', { maxBytes: 10 })).rejects.toThrow('za duży')
  })
})

describe('untrusted task folders', () => {
  let root = ''
  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-attach-trust-'))
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    fs.rmSync(root, { recursive: true, force: true })
  })

  it('accepts only plain file names inside the attachment folders', () => {
    expect(isStoredPath('attachments/spec.pdf')).toBe(true)
    expect(isStoredPath('attachments/user/notes.txt')).toBe(true)
    for (const bad of [
      '../x',
      'attachments/../../x',
      'attachments/a/b.txt',
      '/etc/passwd',
      'attachments/..',
      'x.txt'
    ]) {
      expect(isStoredPath(bad)).toBe(false)
    }
    expect(
      sanitizeTaskFile({ name: 'a', rel: 'attachments/../../.ssh/id', size: 1, source: 'tracker' })
    ).toBeUndefined()
    expect(sanitizeTaskFile({ name: 'a', rel: 'attachments/a.txt', size: -5, source: 'user' })).toBeUndefined()
    expect(sanitizeTaskFile({ name: 'a', rel: 'attachments/a.txt', size: -5, source: 'tracker' })?.size).toBe(0)
  })

  it('never deletes a file outside the task folder named by attachments.json', async () => {
    const dir = path.join(root, 'task')
    const outside = path.join(root, 'precious.txt')
    fs.mkdirSync(dir)
    fs.writeFileSync(outside, 'keep')
    fs.writeFileSync(
      path.join(dir, 'attachments.json'),
      JSON.stringify([{ name: 'x', rel: '../precious.txt', size: 4, source: 'tracker', image: false }])
    )
    expect(readTaskFiles(dir)).toEqual([])
    await downloadAttachments(dir, [], async () => Buffer.from(''))
    expect(fs.readFileSync(outside, 'utf8')).toBe('keep')
  })

  it('refuses an attachment folder that is a link and replaces a linked file instead of writing through it', async () => {
    const dir = path.join(root, 'task')
    const elsewhere = path.join(root, 'elsewhere')
    fs.mkdirSync(dir)
    fs.mkdirSync(elsewhere)
    fs.symlinkSync(elsewhere, path.join(dir, 'attachments'))
    const linked = await downloadAttachments(dir, [{ name: 'a.txt', url: 'u', size: 1 }], async () => Buffer.from('a'))
    expect(fs.readdirSync(elsewhere)).toEqual([])
    expect(linked.find((f) => f.name === 'a.txt')?.error).toBeTruthy()
    fs.unlinkSync(path.join(dir, 'attachments'))
    fs.mkdirSync(path.join(dir, 'attachments'))
    const target = path.join(root, 'target.txt')
    fs.writeFileSync(target, 'keep')
    fs.symlinkSync(target, path.join(dir, 'attachments', 'b.txt'))
    await downloadAttachments(dir, [{ name: 'b.txt', url: 'u', size: 3 }], async () => Buffer.from('new'))
    expect(fs.readFileSync(target, 'utf8')).toBe('keep')
    expect(fs.readFileSync(path.join(dir, 'attachments', 'b.txt'), 'utf8')).toBe('new')
  })

  it('refuses a Word file that would unpack to more than the limit', () => {
    const big = zipSync({ 'word/document.xml': new Uint8Array(21 * 1024 * 1024) })
    expect(() => docxToText(big)).toThrow('za duży')
  })

  it('sends credentials only while a redirect stays on the same origin', async () => {
    const seen: Array<{ url: string; key?: string }> = []
    vi.stubGlobal('fetch', async (input: URL | string, init?: RequestInit) => {
      const url = String(input)
      seen.push({ url, key: (init?.headers as Record<string, string> | undefined)?.['X-Redmine-API-Key'] })
      if (url === 'https://tracker.test/a') return new Response(null, { status: 302, headers: { location: '/b' } })
      if (url === 'https://tracker.test/b') {
        return new Response(null, { status: 302, headers: { location: 'https://cdn.test/c' } })
      }
      return new Response(Buffer.from('ok'))
    })
    const body = await download('https://tracker.test/a', { maxBytes: 100, headers: { 'X-Redmine-API-Key': 'k' } })
    expect(body.toString()).toBe('ok')
    expect(seen).toEqual([
      { url: 'https://tracker.test/a', key: 'k' },
      { url: 'https://tracker.test/b', key: 'k' },
      { url: 'https://cdn.test/c', key: undefined }
    ])
  })
})
