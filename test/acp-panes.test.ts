/*
 * Tests ACP session panes (W3-A-T15): the launch specs the registry loader builds for npx, uvx and binary entries, and
 * a pane started through the registry list against the fake ACP agent fixture, with its transcript, its states
 * (working, blocked on a permission request, done after the stopReason), the approval answered from the pane's
 * buttons with the same fingerprint check as PTY approvals, a stale answer refused, a turn the person cancelled, and the
 * pane closed.
 */
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseAcpRegistry } from '../src/main/services/acp/registry'
import { workFeed } from '../src/main/services/work-feed'

vi.mock('../src/main/bus', () => ({ emit: vi.fn<() => void>() }))

const fixture = path.resolve(process.cwd(), 'test/fixtures/acp-agent.mjs')
const FAKE = {
  id: 'fake',
  name: 'Fake',
  version: '1.0.0',
  description: '',
  launch: { command: process.execPath, args: [fixture] }
}

describe('ACP registry launch specs', () => {
  it('builds npx, uvx and binary launches from validated tokens only', () => {
    const agents = parseAcpRegistry(
      {
        agents: [
          { id: 'a', name: 'A', distribution: { npx: { package: '@scope/a@1.0.0', args: ['--acp'] } } },
          { id: 'b', name: 'B', distribution: { uvx: { package: 'b==1.0', args: ['-x'], env: { B_MODEL: 'x' } } } },
          {
            id: 'c',
            name: 'C',
            distribution: { binary: { 'linux-x86_64': { cmd: './goose', args: ['acp'] } } }
          },
          { id: 'd', name: 'D', distribution: { npx: { package: 'bad;rm -rf /' } } }
        ]
      },
      'linux-x86_64'
    )
    expect(agents.find((a) => a.id === 'a')?.launch).toEqual({
      command: 'npx',
      args: ['--yes', '--', '@scope/a@1.0.0', '--acp']
    })
    expect(agents.find((a) => a.id === 'b')?.launch).toEqual({
      command: 'uvx',
      args: ['b==1.0', '-x'],
      env: { B_MODEL: 'x' }
    })
    expect(agents.find((a) => a.id === 'c')?.launch).toEqual({ command: 'goose', args: ['acp'] })
    expect(agents.find((a) => a.id === 'd')?.launch).toBeUndefined()
  })
})

describe('ACP session panes', () => {
  afterEach(async () => {
    const panes = await import('../src/main/services/acp/panes')
    panes.killAllAcpPanes()
    panes.setAcpRegistryForTests(undefined)
  })

  it('starts a pane, maps updates and approvals, and ends the turn as done', async () => {
    const panes = await import('../src/main/services/acp/panes')
    panes.setAcpRegistryForTests([FAKE])
    const info = await panes.startAcpPane({ agentId: 'fake', cwd: process.cwd() })
    expect(info.acp).toEqual({ agentId: 'fake', name: 'Fake' })
    expect(panes.listAcpPanes().map((p) => p.id)).toContain(info.id)
    const status = () => panes.listAcpPanes().find((p) => p.id === info.id)?.status
    await vi.waitFor(() => expect(status() === 'idle').toBe(true))

    await panes.acpPrompt(info.id, 'hello')
    await vi.waitFor(() => expect(status() === 'done').toBe(true))
    const transcript = panes.acpTranscript(info.id)
    expect(transcript.lines.some((l) => l.kind === 'user' && l.text === 'hello')).toBe(true)
    expect(transcript.lines.some((l) => l.kind === 'agent' && l.text.includes('Echo: hello'))).toBe(true)
    expect(transcript.lines.some((l) => l.kind === 'tool')).toBe(true)
    expect(transcript.plan.length).toBeGreaterThan(0)

    panes.markAcpSeen(info.id)
    expect(status()).toBe('idle')

    await panes.acpPrompt(info.id, 'ask-permission')
    await vi.waitFor(() => expect(status() === 'blocked').toBe(true))
    const approval = panes.listAcpPanes().find((p) => p.id === info.id)?.approval
    expect(approval?.options.map((o) => o.kind)).toEqual(['yes', 'no'])
    expect(panes.approveAcpPane(info.id, 'stale', 'yes')).toEqual({ ok: false, reason: 'already-answered' })
    expect(panes.approveAcpPane(info.id, approval?.fingerprint ?? '', 'yes')).toEqual({ ok: true })
    await vi.waitFor(() => expect(status() === 'done').toBe(true))

    panes.killAcpPane(info.id)
    expect(panes.isAcpPaneId(info.id)).toBe(false)
  })

  it('passes the updates on, and a turn the person cancels ends with the session still open', async () => {
    const panes = await import('../src/main/services/acp/panes')
    panes.setAcpRegistryForTests([FAKE])
    const heard: unknown[] = []
    const onAcp = (id: string, update: unknown): void => void heard.push([id, update])
    workFeed.on('acp', onAcp)
    const info = await panes.startAcpPane({ agentId: 'fake', cwd: process.cwd() })
    const status = () => panes.listAcpPanes().find((p) => p.id === info.id)?.status
    await vi.waitFor(() => expect(status() === 'idle').toBe(true))
    expect(panes.cancelAcpTurn(info.id)).toBe(false)

    await panes.acpPrompt(info.id, 'work-on')
    await vi.waitFor(() => expect(heard).toHaveLength(2))
    expect(heard[1]).toEqual([info.id, expect.objectContaining({ sessionUpdate: 'tool_call', kind: 'read' })])
    workFeed.off('acp', onAcp)
    await panes.acpPrompt(info.id, 'and then this')
    expect(panes.cancelAcpTurn(info.id)).toBe(true)
    await vi.waitFor(() => expect(status() === 'idle').toBe(true))
    const said = panes.acpTranscript(info.id).lines
    expect(said.filter((l) => l.kind === 'user').map((l) => l.text)).toEqual(['work-on'])
    expect(said).toContainEqual(expect.objectContaining({ kind: 'note', text: 'Nie wysłano: and then this' }))

    await panes.acpPrompt(info.id, 'ask-permission')
    await vi.waitFor(() => expect(status() === 'blocked').toBe(true))
    expect(panes.cancelAcpTurn(info.id)).toBe(true)
    await vi.waitFor(() => expect(status() === 'idle').toBe(true))
    expect(panes.listAcpPanes().find((p) => p.id === info.id)?.approval).toBeUndefined()
    expect(panes.cancelAcpTurn('acp-gone')).toBe(false)
  })
})
