/*
 * Tests for the MCP health check and the copy of one server entry between agents. Everything runs against made-up
 * configuration files in a made-up home folder and a tiny fake server script: a server that answers, one that hangs,
 * one that prints garbage, one that exits at once, one that is not there. They check that nothing starts on its own,
 * that every started program is stopped, that no secret reaches a plan, a result or a preview, that a remote address
 * is not contacted while the network switch is on, and that a copy writes one entry, keeps a backup and refuses to
 * overwrite an entry or a file it cannot parse.
 */
import fs from 'node:fs'
import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type * as OsModule from 'node:os'
import os from 'node:os'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { McpServer } from '@shared/types'

const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-health-home-')))
const project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-health-project-')))
vi.mock('node:os', async (orig) => {
  const real = (await orig()) as typeof OsModule
  return { ...real, default: { ...real, homedir: () => home }, homedir: () => home }
})
vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/agents', () => ({ resolveAgent: vi.fn<() => undefined>(() => undefined) }))
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ path: project }),
  listProjects: () => [{ path: project }]
}))

const { mcpList } = await import('../src/main/services/integrations')
const { mcpCopyApply, mcpCopyPreview, mcpPlan, mcpTest, parseCodexEntry } =
  await import('../src/main/services/mcp-health')
const { registerNetworkSwitch } = await import('../src/main/services/network')

const SECRET = 'placeholder-value-1'
const scratch = path.join(home, 'scratch')
const marker = path.join(scratch, 'started')
const pidFile = path.join(scratch, 'pid')
const fake = path.join(scratch, 'fake-server.mjs')

const FAKE = `
import fs from 'node:fs'
import readline from 'node:readline'
const mode = process.argv[2]
fs.writeFileSync(${JSON.stringify(marker)}, mode)
fs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid))
if (mode === 'exit') {
  console.error('boom: token ' + process.env.FAKE_SECRET + ' rejected')
  process.exit(3)
}
if (mode === 'garbage') {
  console.log('Welcome to the server!')
  console.log('{not json')
  setInterval(() => {}, 1000)
}
if (mode === 'hang') setInterval(() => {}, 1000)
if (mode === 'ok') {
  const rl = readline.createInterface({ input: process.stdin })
  rl.on('line', (line) => {
    const m = JSON.parse(line)
    if (m.method === 'initialize')
      console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'fake', version: '9.9' } } }))
    if (m.method === 'tools/list') {
      const page = m.params?.cursor === 'two'
      console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: page
        ? { tools: [{ name: 'env-' + (process.env.FAKE_SECRET ? 'set' : 'unset') }] }
        : { tools: [{ name: 'alpha' }, { name: 'beta' }], nextCursor: 'two' } }))
    }
  })
  setInterval(() => {}, 1000)
}
`

const write = (file: string, body: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, body)
}
const readJson = (file: string) => JSON.parse(fs.readFileSync(file, 'utf8'))
const stdio = (mode: string, extra: Record<string, unknown> = {}) => ({
  command: process.execPath,
  args: [fake, mode],
  env: { FAKE_SECRET: SECRET },
  ...extra
})

let httpServer: http.Server
let httpUrl = ''
let httpCalls: Array<{ method?: string; auth?: string; body: string }> = []

beforeAll(async () => {
  write(fake, FAKE)
  httpServer = http.createServer((req, res) => {
    let body = ''
    req.on('data', (d) => (body += d))
    req.on('end', () => {
      httpCalls.push({ method: req.method, auth: req.headers.authorization, body })
      if (req.url === '/locked') return void res.writeHead(401).end('nope')
      if (req.method !== 'POST') return void res.writeHead(200).end()
      const m = body ? JSON.parse(body) : {}
      if (m.method === 'notifications/initialized') return void res.writeHead(202).end()
      const result =
        m.method === 'initialize'
          ? { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'remote', version: '2' } }
          : { tools: [{ name: 'ping' }] }
      const payload = JSON.stringify({ jsonrpc: '2.0', id: m.id, result })
      if (req.url === '/sse')
        res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`event: message\ndata: ${payload}\n\n`)
      else res.writeHead(200, { 'content-type': 'application/json', 'mcp-session-id': 's1' }).end(payload)
    })
  })
  await new Promise<void>((r) => httpServer.listen(0, '127.0.0.1', r))
  httpUrl = `http://127.0.0.1:${(httpServer.address() as AddressInfo).port}`
})

afterAll(async () => {
  await new Promise((r) => httpServer.close(r))
  for (const dir of [home, project]) fs.rmSync(dir, { recursive: true, force: true })
})

beforeEach(() => {
  fs.rmSync(marker, { force: true })
  fs.rmSync(pidFile, { force: true })
  httpCalls = []
  registerNetworkSwitch(() => false)
  for (const f of ['.claude.json', '.cursor', '.gemini', '.codex'])
    fs.rmSync(path.join(home, f), { recursive: true, force: true })
})
afterEach(() => registerNetworkSwitch(() => false))

const claudeFile = () => path.join(home, '.claude.json')
const serverOf = (name: string, agent = 'claude', projectId?: string): McpServer => {
  const s = mcpList(projectId).find((x) => x.name === name && x.agent === agent)
  if (!s) throw new Error(`no server ${name} of ${agent}`)
  return s
}
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

describe('listing and plan', () => {
  it('lists the servers of every agent and starts nothing', () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { a: stdio('ok') } }))
    write(path.join(home, '.cursor/mcp.json'), JSON.stringify({ mcpServers: { b: { url: httpUrl } } }))
    write(path.join(home, '.gemini/settings.json'), JSON.stringify({ mcpServers: { c: stdio('ok') } }))
    write(path.join(home, '.codex/config.toml'), '[mcp_servers.d]\ncommand = "node"\nargs = ["x"]\n')
    const list = mcpList()
    expect(list.map((s) => `${s.agent}:${s.name}`)).toEqual(['claude:a', 'codex:d', 'cursor:b', 'gemini:c'])
    mcpPlan({ server: list[0] })
    expect(fs.existsSync(marker)).toBe(false)
  })

  it('shows the command first, with names but never values of secrets', () => {
    write(
      claudeFile(),
      JSON.stringify({
        mcpServers: {
          a: {
            command: 'npx',
            args: ['-y', 'pkg', '--api-key', SECRET, `--token=${SECRET}`],
            env: { FAKE_SECRET: SECRET }
          },
          r: {
            type: 'http',
            url: `https://user:${SECRET}@example.com/mcp?key=${SECRET}`,
            headers: { Authorization: `Bearer ${SECRET}` }
          }
        }
      })
    )
    const local = mcpPlan({ server: serverOf('a') })
    expect(local.command).toBe('npx -y pkg --api-key ••• --token=•••')
    expect(local.envNames).toEqual(['FAKE_SECRET'])
    const remote = mcpPlan({ server: serverOf('r') })
    expect(remote.headerNames).toEqual(['Authorization'])
    expect(JSON.stringify([local, remote])).not.toContain(SECRET)
    expect(remote.url).toBe('https://•••:•••@example.com/mcp?key=•••')
  })

  it('reads env and header subtables of a Codex entry', () => {
    const toml = `[mcp_servers.x]
command = "node"
args = ["a", "b"]
env_vars = ["HOME_TOKEN"]
bearer_token_env_var = "GH"

[mcp_servers.x.env]
K = "v"

[mcp_servers.y]
url = "https://e.com"
`
    expect(parseCodexEntry(toml, 'x')).toEqual({
      command: 'node',
      args: ['a', 'b'],
      env: { K: 'v', HOME_TOKEN: '${HOME_TOKEN}' },
      url: undefined,
      headers: { Authorization: 'Bearer ${GH}' }
    })
    expect(parseCodexEntry(toml, 'nope')).toBeUndefined()
  })
})

describe('test of a program', () => {
  it('does the handshake, lists the tools of every page and stops the program', async () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { a: stdio('ok') } }))
    const r = await mcpTest({ server: serverOf('a'), timeoutMs: 5000 })
    expect(r).toMatchObject({ ok: true, serverName: 'fake', serverVersion: '9.9', tools: ['alpha', 'beta', 'env-set'] })
    expect(r.ms).toBeGreaterThanOrEqual(0)
    const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0
    await vi.waitFor(() => expect(!pid || !alive(pid)).toBe(true), { timeout: 4000 })
  })

  it('gives up on a server that hangs, and stops it', async () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { h: stdio('hang') } }))
    const r = await mcpTest({ server: serverOf('h'), timeoutMs: 1500 })
    expect(r).toMatchObject({ ok: false, reason: 'timeout' })
    const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0
    await vi.waitFor(() => expect(!pid || !alive(pid)).toBe(true), { timeout: 4000 })
  })

  it('names a server that prints garbage instead of JSON-RPC', async () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { g: stdio('garbage') } }))
    const r = await mcpTest({ server: serverOf('g'), timeoutMs: 8000 })
    expect(r).toMatchObject({ ok: false, reason: 'garbage' })
    const pid = fs.existsSync(pidFile) ? Number(fs.readFileSync(pidFile, 'utf8')) : 0
    await vi.waitFor(() => expect(!pid || !alive(pid)).toBe(true), { timeout: 4000 })
  })

  it('reports a server that exits at once, with its exit code and without the secret it printed', async () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { e: stdio('exit') } }))
    const r = await mcpTest({ server: serverOf('e'), timeoutMs: 5000 })
    expect(r).toMatchObject({ ok: false, reason: 'exit' })
    expect(r.detail).toContain('exit code 3')
    expect(r.detail).toContain('boom')
    expect(JSON.stringify(r)).not.toContain(SECRET)
  })

  it('reports a command that does not exist', async () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { n: { command: path.join(scratch, 'no-such-program') } } }))
    expect(await mcpTest({ server: serverOf('n'), timeoutMs: 5000 })).toMatchObject({ ok: false, reason: 'not-found' })
  })

  it('does not start a server that is switched off', async () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { a: stdio('ok', { disabled: true }) } }))
    expect(await mcpTest({ server: serverOf('a'), timeoutMs: 1000 })).toMatchObject({ ok: false, reason: 'disabled' })
    expect(fs.existsSync(marker)).toBe(false)
  })

  it('starts a project server in the folder of the project', async () => {
    write(path.join(project, '.mcp.json'), JSON.stringify({ mcpServers: { p: stdio('ok') } }))
    const server = serverOf('p', 'claude', 'any')
    expect(mcpPlan({ server, projectId: 'any' }).cwd).toBe(project)
    expect(await mcpTest({ server, projectId: 'any', timeoutMs: 5000 })).toMatchObject({ ok: true })
    fs.rmSync(path.join(project, '.mcp.json'))
  })
})

describe('test of an address', () => {
  it('does the handshake with a server on this machine, JSON or event stream, with its headers', async () => {
    write(
      claudeFile(),
      JSON.stringify({
        mcpServers: {
          j: { type: 'http', url: `${httpUrl}/json`, headers: { Authorization: `Bearer ${SECRET}` } },
          s: { type: 'http', url: `${httpUrl}/sse` }
        }
      })
    )
    const j = await mcpTest({ server: serverOf('j'), timeoutMs: 5000 })
    expect(j).toMatchObject({ ok: true, tools: ['ping'], serverName: 'remote' })
    expect(httpCalls[0].auth).toBe(`Bearer ${SECRET}`)
    expect(httpCalls.some((c) => c.method === 'DELETE')).toBe(true)
    expect(await mcpTest({ server: serverOf('s'), timeoutMs: 5000 })).toMatchObject({ ok: true, tools: ['ping'] })
  })

  it('says a server wants a login, without echoing the header', async () => {
    write(
      claudeFile(),
      JSON.stringify({
        mcpServers: { l: { type: 'http', url: `${httpUrl}/locked`, headers: { Authorization: `Bearer ${SECRET}` } } }
      })
    )
    const r = await mcpTest({ server: serverOf('l'), timeoutMs: 5000 })
    expect(r).toMatchObject({ ok: false, reason: 'auth', detail: 'HTTP 401' })
  })

  it('does not contact a remote address while the network switch is on, and says why', async () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { r: { type: 'http', url: 'https://mcp.example.com/mcp' } } }))
    registerNetworkSwitch(() => true)
    const spy = vi.spyOn(globalThis, 'fetch')
    const server = serverOf('r')
    expect(mcpPlan({ server }).blocked).toBe('network-off')
    expect(await mcpTest({ server })).toMatchObject({ ok: false, reason: 'network-off' })
    expect(spy).not.toHaveBeenCalled()
    spy.mockRestore()
  })

  it('still tests an address on this machine while the switch is on', async () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { j: { type: 'http', url: `${httpUrl}/json` } } }))
    registerNetworkSwitch(() => true)
    expect(await mcpTest({ server: serverOf('j'), timeoutMs: 5000 })).toMatchObject({ ok: true })
  })
})

const opts = (
  server: McpServer,
  toAgent: 'claude' | 'codex' | 'cursor' | 'gemini',
  toScope: 'user' | 'project' | 'local' = 'user'
) => ({
  server,
  toAgent,
  toScope
})

describe('copy of one entry', () => {
  it('shows the entry masked, then writes only that entry and keeps a backup of the file', () => {
    const original = JSON.stringify({ mcpServers: { keep: { command: 'x' } } }, null, 2) + '\n'
    write(path.join(home, '.cursor/mcp.json'), original)
    write(claudeFile(), JSON.stringify({ mcpServers: { a: stdio('ok', { type: 'stdio' }) } }))
    const server = serverOf('a')
    const preview = mcpCopyPreview(opts(server, 'cursor'))
    expect(preview.file).toBe(path.join(home, '.cursor/mcp.json'))
    expect(preview.exists).toBe(false)
    expect(preview.entry).toContain('"FAKE_SECRET": "•••"')
    expect(JSON.stringify(preview)).not.toContain(SECRET)
    expect(readJson(preview.file)).toEqual(JSON.parse(original))

    const done = mcpCopyApply(opts(server, 'cursor'))
    const after = readJson(preview.file)
    expect(Object.keys(after.mcpServers)).toEqual(['keep', 'a'])
    expect(after.mcpServers.a).toEqual({ command: process.execPath, args: [fake, 'ok'], env: { FAKE_SECRET: SECRET } })
    expect(done.backup && fs.readFileSync(done.backup, 'utf8')).toBe(original)
    expect(readJson(claudeFile()).mcpServers.a.env.FAKE_SECRET).toBe(SECRET)
  })

  it('refuses to replace an entry that is already there', () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { a: stdio('ok') } }))
    write(path.join(home, '.cursor/mcp.json'), JSON.stringify({ mcpServers: { a: { command: 'mine' } } }))
    const server = serverOf('a')
    expect(mcpCopyPreview(opts(server, 'cursor')).exists).toBe(true)
    expect(() => mcpCopyApply(opts(server, 'cursor'))).toThrow('już serwer o tej nazwie')
    expect(readJson(path.join(home, '.cursor/mcp.json')).mcpServers.a.command).toBe('mine')
    expect(fs.readdirSync(path.join(home, '.cursor')).filter((f) => f.includes('backup'))).toEqual([])
  })

  it('leaves a file alone that is not valid JSON', () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { a: stdio('ok') } }))
    write(path.join(home, '.gemini/settings.json'), '{ "theme": "dark", // comment\n')
    expect(() => mcpCopyApply(opts(serverOf('a'), 'gemini'))).toThrow('nie jest poprawnym JSON')
    expect(fs.readFileSync(path.join(home, '.gemini/settings.json'), 'utf8')).toContain('// comment')
    expect(fs.readdirSync(path.join(home, '.gemini')).filter((f) => f.includes('backup'))).toEqual([])
  })

  it('writes a Codex section, turning references into env_vars and bearer_token_env_var', () => {
    write(
      claudeFile(),
      JSON.stringify({
        mcpServers: {
          r: { type: 'http', url: 'https://e.com/mcp', headers: { Authorization: 'Bearer ${GH_TOKEN}' } },
          c: { command: 'node', args: ['s.js'], env: { API: '${API}', PLAIN: SECRET } }
        }
      })
    )
    write(path.join(home, '.codex/config.toml'), 'model = "gpt-5"\n')
    const shown = mcpCopyPreview(opts(serverOf('c'), 'codex')).entry
    expect(shown).toContain('env_vars = ["API"]')
    expect(shown).not.toContain(SECRET)
    mcpCopyApply(opts(serverOf('r'), 'codex'))
    mcpCopyApply(opts(serverOf('c'), 'codex'))
    const toml = fs.readFileSync(path.join(home, '.codex/config.toml'), 'utf8')
    expect(toml).toContain('model = "gpt-5"')
    expect(toml).toContain('bearer_token_env_var = "GH_TOKEN"')
    expect(parseCodexEntry(toml, 'c')).toMatchObject({ command: 'node', env: { API: '${API}', PLAIN: SECRET } })
    expect(fs.readdirSync(path.join(home, '.codex')).filter((f) => f.includes('backup'))).toHaveLength(2)
  })

  it('copies from Codex to Gemini with the address in its own key, and refuses the same place', () => {
    write(path.join(home, '.codex/config.toml'), '[mcp_servers.w]\nurl = "https://e.com/mcp"\n')
    const server = serverOf('w', 'codex')
    expect(() => mcpCopyPreview(opts(server, 'codex'))).toThrow('To ten sam wpis')
    mcpCopyApply(opts(server, 'gemini'))
    expect(readJson(path.join(home, '.gemini/settings.json')).mcpServers.w).toEqual({ httpUrl: 'https://e.com/mcp' })
  })

  it('needs a project for a project scope', () => {
    write(claudeFile(), JSON.stringify({ mcpServers: { a: stdio('ok') } }))
    mcpCopyApply({ ...opts(serverOf('a'), 'cursor', 'project'), projectId: 'any' })
    expect(readJson(path.join(project, '.cursor/mcp.json')).mcpServers.a.command).toBe(process.execPath)
    fs.rmSync(path.join(project, '.cursor'), { recursive: true })
  })
})

describe('environment expansion by scope', () => {
  it('lets a project entry read only the variables it declares, and keeps references visible in the plan', async () => {
    const { expandEntry, maskUrl } = await import('../src/main/services/mcp-health')
    process.env.SKRIBLY_TEST_SECRET = 'topsecretvalue'
    const entry = {
      name: 'x',
      args: [],
      env: { OWN: 'declared-value' },
      url: 'https://example.test/mcp?k=${SKRIBLY_TEST_SECRET}&o=${OWN}',
      headers: { Authorization: 'Bearer ${SKRIBLY_TEST_SECRET}' }
    }
    const expanded = expandEntry(entry as never, 'project')
    expect(JSON.stringify(expanded)).not.toContain('topsecretvalue')
    expect(expanded.url).toContain('o=declared-value')
    const user = expandEntry(entry as never, 'user')
    expect(user.url).toContain('k=topsecretvalue')
    expect(maskUrl(entry.url)).toContain('${SKRIBLY_TEST_SECRET}')
    const mixed = maskUrl('https://example.test/mcp?a=literalsecret${X}&b=${Y:-fallbacksecret}&c=${Z}')
    expect(mixed).not.toContain('literalsecret')
    expect(mixed).not.toContain('fallbacksecret')
    expect(mixed).toContain('c=${Z}')
    delete process.env.SKRIBLY_TEST_SECRET
  })
})
