/*
 * Tests of the Skribly MCP server of a session (src/shared/session-mcp.ts, src/main/services/session-mcp.ts): what each
 * agent gets when a session starts, that a path with spaces and quotes stays one value without double quotes, that
 * nothing asks for write tools, and that a session gets nothing while the switch is off or when the person's own
 * configuration already names a Skribly server, also one switched off in the app.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { acpSessionMcp, NO_SESSION_MCP, sessionMcp, sessionMcpFiles } from '../src/shared/session-mcp'

const root = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-session-mcp-'))
const state = vi.hoisted(() => ({ on: true, stash: [] as unknown[] }))
vi.mock('../src/main/store', () => ({
  dataDir: () => path.join(root, 'data'),
  readJson: (_name: string, fallback: unknown) => state.stash ?? fallback
}))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({ experimental: { sessionMcp: state.on } }) }))
vi.mock('../src/main/services/cli-shim', () => ({ paneBinDir: () => path.join(root, 'data', 'bin') }))
const { acpSessionMcpFor, foldersUp, hasOwnEntry, sessionMcpFor, switchedOff } =
  await import('../src/main/services/session-mcp')

const home = path.join(root, 'home')
const repo = path.join(root, 'repo')
const cwd = path.join(repo, 'packages', 'app')
const env = {
  HOME: home,
  CLAUDE_CONFIG_DIR: home,
  CODEX_HOME: path.join(home, '.codex'),
  COPILOT_HOME: path.join(home, '.copilot'),
  XDG_CONFIG_HOME: path.join(home, '.config')
}
const write = (file: string, content: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof content === 'string' ? content : JSON.stringify(content))
}
const own = (agent: string): boolean => hasOwnEntry(agent, cwd, env, home)

beforeEach(() => {
  state.on = true
  state.stash = []
  for (const dir of [home, repo, path.join(root, 'data')]) fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(cwd, { recursive: true })
  fs.mkdirSync(path.join(repo, '.git'))
})
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const server = { command: '/opt/Skribly Agent/bin/skribly', serversFile: '/d/servers.json', bareFile: '/d/bare.json' }
const args = (agent: string) => sessionMcp(agent, server).args
const entry = { command: 'skribly', args: ['mcp', '--allow-writes'] }

describe('sessionMcp', () => {
  it('hands each agent the server in its own way', () => {
    expect(args('claude')).toEqual(['--mcp-config', '/d/servers.json'])
    expect(args('qwen')).toEqual(['--mcp-config', '/d/servers.json'])
    expect(args('copilot')).toEqual(['--additional-mcp-config=@/d/servers.json'])
    expect(args('amp')).toEqual(['--mcp-config', '/d/bare.json'])
    expect(args('codex')).toEqual([
      '-c',
      "mcp_servers.skribly.command='/opt/Skribly Agent/bin/skribly'",
      '-c',
      "mcp_servers.skribly.args=['mcp']"
    ])
    expect(args('goose')).toEqual(['--with-extension', "'/opt/Skribly Agent/bin/skribly' mcp"])
  })

  it('names the server in both files', () => {
    const files = sessionMcpFiles(server.command)
    const named = { skribly: { command: server.command, args: ['mcp'] } }
    expect(JSON.parse(files.servers)).toEqual({ mcpServers: named })
    expect(JSON.parse(files.bare)).toEqual(named)
  })

  it('keeps a path with a single quote one value', () => {
    const odd = { ...server, command: "/home/o'neil/skribly" }
    expect(sessionMcp('codex', odd).args[1]).toBe('mcp_servers.skribly.command="/home/o\'neil/skribly"')
    expect(sessionMcp('goose', odd)).toEqual(NO_SESSION_MCP)
  })

  it('joins the server to the configuration OpenCode already gets, and leaves one it cannot read alone', () => {
    const content = (before?: string) =>
      sessionMcp('opencode', server, { OPENCODE_CONFIG_CONTENT: before }).env.OPENCODE_CONFIG_CONTENT
    const skribly = { type: 'local', command: [server.command, 'mcp'] }
    expect(JSON.parse(content())).toEqual({ mcp: { skribly } })
    const other = { type: 'local', command: ['other'] }
    expect(JSON.parse(content(JSON.stringify({ model: 'x', mcp: { other } })))).toEqual({
      model: 'x',
      mcp: { skribly, other }
    })
    expect(JSON.parse(content(JSON.stringify({ mcp: { skribly: other } })))).toEqual({ mcp: { skribly: other } })
    expect(content('{broken')).toBeUndefined()
    expect(content('[]')).toBeUndefined()
  })

  it('gives other agents nothing and never asks for write tools', () => {
    for (const agent of ['cursor', 'gemini', 'aider', 'droid', 'crush', 'kimi', 'grok', 'antigravity', 'custom:mine'])
      expect(sessionMcp(agent, server)).toEqual(NO_SESSION_MCP)
    const all = ['claude', 'codex', 'copilot', 'qwen', 'amp', 'goose', 'opencode'].map((a) => sessionMcp(a, server))
    expect(JSON.stringify([all, sessionMcpFiles('x'), acpSessionMcp('x')])).not.toContain('allow-writes')
  })
})

describe('hasOwnEntry', () => {
  it('stops at the repository', () => {
    expect(foldersUp(cwd)).toEqual([cwd, path.dirname(cwd), repo])
  })

  it.each([
    ['claude', path.join(home, '.claude.json'), { mcpServers: { skribly: entry } }],
    ['claude', path.join(home, '.claude.json'), { projects: { [repo]: { mcpServers: { skribly: entry } } } }],
    ['claude', path.join(repo, '.mcp.json'), { mcpServers: { tools: { command: '/usr/local/bin/skribly' } } }],
    ['codex', path.join(home, '.codex', 'config.toml'), 'model = "x"\n[mcp_servers.skribly]\ncommand = "skribly"\n'],
    ['codex', path.join(home, '.codex', 'config.toml'), '[mcp_servers.tools]\ncommand = "/usr/local/bin/skribly"\n'],
    ['codex', path.join(repo, '.codex', 'config.toml'), '[mcp_servers."skribly"]\nenabled = false\n'],
    ['copilot', path.join(home, '.copilot', 'mcp-config.json'), { mcpServers: { skribly: entry } }],
    ['qwen', path.join(home, '.qwen', 'settings.json'), { mcpServers: { skribly: entry } }],
    ['gemini', path.join(repo, '.gemini', 'settings.json'), { mcpServers: { skribly: entry } }],
    ['cursor', path.join(home, '.cursor', 'mcp.json'), { mcpServers: { skribly: entry } }],
    ['amp', path.join(home, '.config', 'amp', 'settings.json'), { 'amp.mcpServers': { skribly: entry } }],
    ['opencode', path.join(repo, 'opencode.jsonc'), '{ // mine\n "mcp": { "x": { "command": ["skribly", "mcp"] } } }'],
    ['goose', path.join(home, '.config', 'goose', 'config.yaml'), 'extensions:\n  skribly:\n    enabled: false\n'],
    ['goose', path.join(home, '.config', 'goose', 'config.yaml'), 'extensions:\n  tools:\n    cmd: skribly\n']
  ])('finds the entry of %s in %s', (agent, file, content) => {
    expect(own(agent)).toBe(false)
    write(file, content)
    expect(own(agent)).toBe(true)
  })

  it('does not take another server, a broken file or an entry of another folder for one', () => {
    write(path.join(home, '.claude.json'), {
      mcpServers: { other: { command: 'npx', args: ['skribly-notes'] } },
      projects: { '/elsewhere': { mcpServers: { skribly: entry } } }
    })
    write(path.join(repo, '.mcp.json'), '{ broken')
    write(path.join(home, '.codex', 'config.toml'), '[mcp_servers.skribly-notes]\ncommand = "npx"\n')
    expect(own('claude')).toBe(false)
    expect(own('codex')).toBe(false)
  })
})

const stashed = (scope: string, file: string, key = '') => ({
  key,
  server: { name: 'skribly', agent: 'claude', scope, file, enabled: false, transport: 'stdio', target: 'skribly' },
  config: entry
})

describe('switchedOff', () => {
  it('counts an entry switched off for the person or for this project', () => {
    expect(switchedOff('claude', cwd)).toBe(false)
    state.stash = [stashed('user', path.join(home, '.claude.json'))]
    expect(switchedOff('claude', cwd)).toBe(true)
    expect(switchedOff('codex', cwd)).toBe(false)
    state.stash = [stashed('project', path.join(repo, '.mcp.json'))]
    expect(switchedOff('claude', cwd)).toBe(true)
    state.stash = [stashed('local', path.join(home, '.claude.json'), `claude|local|x|skribly@${repo}`)]
    expect(switchedOff('claude', cwd)).toBe(true)
    state.stash = [stashed('project', '/elsewhere/.mcp.json')]
    expect(switchedOff('claude', cwd)).toBe(false)
  })
})

describe('sessionMcpFor', () => {
  it('writes the file of the app and names the command by its full path', () => {
    const file = path.join(root, 'data', 'session-mcp', 'servers.json')
    expect(sessionMcpFor('claude', cwd, env)).toEqual({ args: ['--mcp-config', file], env: {} })
    const { command, args: words } = JSON.parse(fs.readFileSync(file, 'utf8')).mcpServers.skribly
    expect(path.isAbsolute(command)).toBe(true)
    expect(path.basename(command)).toBe(process.platform === 'win32' ? 'skribly.cmd' : 'skribly')
    expect(words).toEqual(['mcp'])
  })

  it('gives nothing while the switch is off, and does not write a file', () => {
    state.on = false
    expect(sessionMcpFor('claude', cwd, env)).toEqual(NO_SESSION_MCP)
    expect(acpSessionMcpFor('fake', cwd)).toEqual([])
    expect(fs.existsSync(path.join(root, 'data'))).toBe(false)
  })

  it("leaves the person's own entry in place", () => {
    write(path.join(repo, '.mcp.json'), { mcpServers: { skribly: entry } })
    expect(sessionMcpFor('claude', cwd, env)).toEqual(NO_SESSION_MCP)
    expect(acpSessionMcpFor('claude-code-acp', cwd)).toEqual([])
    expect(acpSessionMcpFor('fake', cwd)).toEqual([
      { name: 'skribly', command: expect.stringContaining('skribly'), args: ['mcp'], env: [] }
    ])
  })
})

const read = (file: string) => fs.readFileSync(file, 'utf8')

describe('the starts of a session', () => {
  it('ask for the server in panes of this computer, headless runs and ACP panes', () => {
    expect(read('src/main/services/headless.ts')).toContain('sessionMcpFor(opts.agent, opts.cwd,')
    expect(read('src/main/services/pty.ts')).toContain('builtin && !machine && !wsl && !extra.attach && !extra.args')
    expect(read('src/main/services/acp/panes.ts')).toContain('mcpServers: acpSessionMcpFor(agent.id, cwd)')
  })
})
