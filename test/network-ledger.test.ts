/*
 * Tests the privacy ledger kept by services/network.ts: a call let out and a call stopped by the switch are noted with
 * the entry id and the host only, never the path or the query; loopback calls are not noted; a repeated call keeps its
 * first time and moves to the top; the list stays at 200 entries; netFetch notes its call before it is sent.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest'

const network = await import('../src/main/services/network')

describe('privacy ledger', () => {
  let off = false
  beforeEach(() => {
    off = false
    network.registerNetworkSwitch(() => off)
  })

  it('notes the host only and whether the switch stopped the call', () => {
    network.noteCall('pull-requests', 'https://api.github.com/repos/a/b?access_token=x', false, 1000)
    off = true
    expect(network.networkBlocked('translation', 'https://translate.googleapis.com/x?q=secret')).toBe(true)
    const [last, first] = network.networkLedger()
    expect(last).toMatchObject({ id: 'translation', host: 'translate.googleapis.com', blocked: true })
    expect(first).toEqual({ id: 'pull-requests', host: 'api.github.com', blocked: false, first: 1000, last: 1000 })
    expect(JSON.stringify(network.networkLedger())).not.toMatch(/secret|access_token|repos/)
  })

  it('skips loopback and keeps the first time of a repeated call', () => {
    const before = network.networkLedger().length
    network.noteCall('mcp-test', 'http://127.0.0.1:3000/mcp', false, 5)
    network.noteCall('mcp-test', 'http://localhost:3000/mcp', false, 5)
    expect(network.networkLedger()).toHaveLength(before)
    network.noteCall('updates', 'https://github.com/x', false, 2000)
    network.noteCall('updates', 'https://github.com/y', false, 3000)
    expect(network.networkLedger()[0]).toEqual({
      id: 'updates',
      host: 'github.com',
      blocked: false,
      first: 2000,
      last: 3000
    })
  })

  it('keeps at most 200 entries', () => {
    for (let i = 0; i < 260; i++) network.noteCall('agent-fork', `https://h${i}.example.com`, false, i)
    const list = network.networkLedger()
    expect(list).toHaveLength(200)
    expect(list[0]?.host).toBe('h259.example.com')
  })

  it('notes a netFetch call before it is sent', async () => {
    const transport = vi.fn<(input: string | URL) => Promise<Response>>(async () => new Response('ok'))
    await network.netFetch('skills-sync', 'https://skills.example.org/index.json', undefined, transport)
    expect(transport).toHaveBeenCalledTimes(1)
    expect(network.networkLedger()[0]).toMatchObject({ id: 'skills-sync', host: 'skills.example.org', blocked: false })
  })
})
