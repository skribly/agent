/*
 * Tests of the tracker uploads (a file for a comment): GitLab posts it to the project's uploads and returns their
 * Markdown, Jira attaches it to the issue with the X-Atlassian-Token header and links the attachment, a reply without
 * a link is an error, Redmine uploads raw bytes, attaches them with the token and links the download address (from the
 * upload id, or the issue's attachment on an older Redmine), and only GitLab, Jira and Redmine claim the capability.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TrackerAccount } from '@shared/types'
import { gitlab } from '../../src/main/services/trackers/gitlab'
import { jira } from '../../src/main/services/trackers/jira'
import { redmine } from '../../src/main/services/trackers/redmine'
import { linear } from '../../src/main/services/trackers/linear'
import { CAPABILITIES } from '../../src/main/services/trackers/index'

vi.mock('electron', () => import('../helpers/electron'))

type Sent = { url: string; method: string; headers: Record<string, string>; file?: File; body?: unknown }
let sent: Sent[] = []
let reply: unknown = {}
let replies: unknown[] = []

beforeEach(() => {
  sent = []
  replies = []
  vi.stubGlobal('fetch', async (url: string, init: RequestInit = {}) => {
    const form = init.body instanceof FormData ? init.body : undefined
    sent.push({
      url,
      method: init.method || 'GET',
      headers: init.headers as Record<string, string>,
      file: form?.get('file') as File | undefined,
      body: form ? undefined : init.body
    })
    return new Response(JSON.stringify(replies.length ? replies.shift() : reply), { status: 200 })
  })
})
afterEach(() => vi.unstubAllGlobals())

const URLS: Partial<Record<TrackerAccount['kind'], string>> = {
  gitlab: 'https://gitlab.example',
  redmine: 'https://redmine.example'
}
const account = (kind: TrackerAccount['kind'], extra: Partial<TrackerAccount> = {}): TrackerAccount => ({
  id: 'a1',
  kind,
  name: kind,
  url: URLS[kind] || 'https://example.atlassian.net',
  hasSecret: true,
  ...extra
})
const shot = { name: 'list.png', type: 'image/png', data: new Uint8Array([137, 80, 78, 71]) }

describe('tracker uploads', () => {
  it('GitLab: project uploads, their Markdown back', async () => {
    reply = { markdown: '![list.png](/uploads/abc/list.png)' }
    const client = gitlab({ account: account('gitlab'), secret: 's' })
    await expect(client.upload?.('grupa/app#7', shot)).resolves.toBe('![list.png](/uploads/abc/list.png)')
    expect(sent[0]).toMatchObject({ url: 'https://gitlab.example/api/v4/projects/grupa%2Fapp/uploads', method: 'POST' })
    expect(sent[0].headers['PRIVATE-TOKEN']).toBe('s')
    expect(sent[0].file?.name).toBe('list.png')
    expect(sent[0].file?.size).toBe(4)
    reply = {}
    await expect(client.upload?.('grupa/app#7', shot)).rejects.toThrow('nie zwrócił')
  })

  it('Jira: an issue attachment, linked', async () => {
    reply = [{ filename: 'list.png', content: 'https://example.atlassian.net/rest/api/3/attachment/content/10' }]
    const client = jira({ account: account('jira', { user: 'ja@firma.pl' }), secret: 's' })
    await expect(client.upload?.('WEB-1', shot)).resolves.toBe(
      '[list.png](https://example.atlassian.net/rest/api/3/attachment/content/10)'
    )
    expect(sent[0]).toMatchObject({
      url: 'https://example.atlassian.net/rest/api/3/issue/WEB-1/attachments',
      method: 'POST'
    })
    expect(sent[0].headers['X-Atlassian-Token']).toBe('no-check')
    reply = []
    await expect(client.upload?.('WEB-1', shot)).rejects.toThrow('nie zwróciła')
  })

  it('Redmine: raw upload, attached with its token, linked to the download', async () => {
    replies = [{ upload: { id: 42, token: '42.abc' } }, {}]
    const client = redmine({ account: account('redmine'), secret: 's' })
    await expect(client.upload?.('#7', shot)).resolves.toBe(
      '[list.png](https://redmine.example/attachments/download/42/list.png)'
    )
    expect(sent[0]).toMatchObject({ url: 'https://redmine.example/uploads.json?filename=list.png', method: 'POST' })
    expect(sent[0].headers).toMatchObject({ 'X-Redmine-API-Key': 's', 'Content-Type': 'application/octet-stream' })
    expect((sent[0].body as Uint8Array).length).toBe(4)
    expect(sent[1]).toMatchObject({ url: 'https://redmine.example/issues/7.json', method: 'PUT' })
    expect(JSON.parse(String(sent[1].body))).toEqual({
      issue: { uploads: [{ token: '42.abc', filename: 'list.png', content_type: 'image/png' }] }
    })
  })

  it('Redmine before 3.4: the link comes from the issue attachments', async () => {
    replies = [
      { upload: { token: '7.old' } },
      {},
      {
        issue: {
          id: 7,
          subject: 'x',
          attachments: [{ filename: 'list.png', content_url: 'https://redmine.example/a/9' }]
        }
      }
    ]
    const client = redmine({ account: account('redmine'), secret: 's' })
    await expect(client.upload?.('7', shot)).resolves.toBe('[list.png](https://redmine.example/a/9)')
    expect(sent[2].url).toBe('https://redmine.example/issues/7.json?include=attachments')
    replies = [{ upload: {} }]
    await expect(client.upload?.('7', shot)).rejects.toThrow('nie zwrócił tokenu')
  })

  it('Linear: fileUpload mutation, PUT to the upload address, image Markdown of the asset', async () => {
    replies = [
      {
        data: {
          fileUpload: {
            success: true,
            uploadFile: {
              uploadUrl: 'https://uploads.linear.app/upload/abc',
              assetUrl: 'https://uploads.linear.app/asset/abc',
              headers: [{ key: 'x-goog-content-length-range', value: '4,4' }]
            }
          }
        }
      },
      {}
    ]
    const client = linear({ account: account('linear'), secret: 'lin_secret' })
    await expect(client.upload?.('ABC-1', shot)).resolves.toBe('![list.png](https://uploads.linear.app/asset/abc)')
    expect(sent[0]).toMatchObject({ url: 'https://api.linear.app/graphql', method: 'POST' })
    expect(String(sent[0].body)).toContain('fileUpload')
    expect(sent[1]).toMatchObject({ url: 'https://uploads.linear.app/upload/abc', method: 'PUT' })
    expect(sent[1].headers['Authorization']).toBeUndefined()
    expect(sent[1].headers['x-goog-content-length-range']).toBe('4,4')
  })

  it('Linear: refuses an upload address outside linear.app', async () => {
    replies = [
      {
        data: {
          fileUpload: {
            success: true,
            uploadFile: { uploadUrl: 'https://evil.example/upload', assetUrl: 'https://uploads.linear.app/asset/abc' }
          }
        }
      }
    ]
    const client = linear({ account: account('linear'), secret: 'lin_secret' })
    await expect(client.upload?.('ABC-1', shot)).rejects.toThrow('spoza linear.app')
    expect(sent).toHaveLength(1)
  })

  it.each([
    { uploadUrl: 'https://uploads.linear.app/upload/abc', assetUrl: 'https://evil.example/a.png' },
    { uploadUrl: 'http://uploads.linear.app/upload/abc', assetUrl: 'https://uploads.linear.app/asset/abc' },
    { uploadUrl: 'https://uploads.linear.app.evil.example/u', assetUrl: 'https://uploads.linear.app/asset/abc' }
  ])('Linear: refuses $uploadUrl with the asset $assetUrl before anything is sent', async (uploadFile) => {
    replies = [{ data: { fileUpload: { success: true, uploadFile } } }]
    const client = linear({ account: account('linear'), secret: 'lin_secret' })
    await expect(client.upload?.('ABC-1', shot)).rejects.toThrow('spoza linear.app')
    expect(sent).toHaveLength(1)
  })

  it('only GitLab, Jira, Redmine and Linear take files', () => {
    expect(
      Object.entries(CAPABILITIES)
        .filter(([, caps]) => caps.attach)
        .map(([kind]) => kind)
    ).toEqual(['redmine', 'jira', 'gitlab', 'linear'])
  })
})
