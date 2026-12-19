/*
 * Tests for safe JSONC/TOML editing, pre-write 0600 backups (capped at 10 per agent), and end-to-end
 * mcpAdd / mcpToggle / mcpRemove flows on commented ~/.claude.json, .gemini/settings.json, .cursor/mcp.json,
 * and Codex config.toml in an isolated temp home (W3-A-T19), plus one inline snapshot per agent showing the
 * safe defaults written by mcpAdd.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ userData: '', projectPath: '' }))
vi.mock('electron', async () => {
  const stub = await import('./helpers/electron')
  return {
    ...stub,
    app: {
      ...stub.app,
      getPath: (name: string) => (name === 'userData' ? state.userData : stub.app.getPath())
    }
  }
})
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/agents', () => ({ resolveAgent: vi.fn<() => undefined>(() => undefined) }))
vi.mock('../src/main/services/git', () => ({ excludeLocally: vi.fn<() => Promise<void>>(async () => undefined) }))
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ id: 'p1', name: 'Demo', path: state.projectPath }),
  listProjects: () => (state.projectPath ? [{ id: 'p1', name: 'Demo', path: state.projectPath }] : [])
}))

import {
  editJsoncConfig,
  editJsoncConfigBatch,
  mcpAdd,
  mcpRemove,
  mcpToggle,
  parseJsoncConfig,
  validateCodexToml
} from '../src/main/services/integrations'

const tmpDirs: string[] = []
const prevTestHome = process.env.SKRIBLY_TEST_HOME
const prevCodexHome = process.env.CODEX_HOME

function makeTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-t19-jsonc-'))
  tmpDirs.push(dir)
  return dir
}

afterEach(() => {
  if (prevTestHome === undefined) delete process.env.SKRIBLY_TEST_HOME
  else process.env.SKRIBLY_TEST_HOME = prevTestHome
  if (prevCodexHome === undefined) delete process.env.CODEX_HOME
  else process.env.CODEX_HOME = prevCodexHome
  state.projectPath = ''
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('safe JSONC/TOML editing, backups, and end-to-end MCP lifecycle (W3-A-T19)', () => {
  it('runs mcpAdd, mcpToggle, and mcpRemove on commented ~/.claude.json and .gemini/settings.json while keeping comments and 0600 backups', async () => {
    const dir = makeTmp()
    const fakeHome = path.join(dir, 'home')
    state.userData = path.join(dir, 'userdata')
    state.projectPath = path.join(dir, 'proj')
    fs.mkdirSync(path.join(fakeHome, '.gemini'), { recursive: true })
    fs.mkdirSync(state.projectPath, { recursive: true })
    process.env.SKRIBLY_TEST_HOME = fakeHome

    const claudeFile = path.join(fakeHome, '.claude.json')
    const geminiFile = path.join(fakeHome, '.gemini', 'settings.json')
    const claudeOriginal = `{\n  // Claude user comment\n  "theme": "dark",\n  "mcpServers": {\n    "existing": { "type": "stdio", "command": "node", "args": ["a.js"] }\n  }\n}\n`
    const geminiOriginal = `{\n  // Gemini user comment\n  "model": "gemini-2.5-pro",\n  "mcpServers": {}\n}\n`
    fs.writeFileSync(claudeFile, claudeOriginal)
    fs.writeFileSync(geminiFile, geminiOriginal)

    await mcpAdd({
      agents: ['claude', 'gemini'],
      scope: 'user',
      spec: { name: 'skribly', transport: 'stdio', command: 'skribly', args: ['mcp'], envVars: ['SKRIBLY_TOKEN'] }
    })

    const claudeAfterAdd = fs.readFileSync(claudeFile, 'utf8')
    const geminiAfterAdd = fs.readFileSync(geminiFile, 'utf8')
    expect(claudeAfterAdd).toContain('// Claude user comment')
    expect(claudeAfterAdd).toContain('"theme": "dark"')
    expect(claudeAfterAdd).toContain('"existing"')
    expect(claudeAfterAdd).toContain('"skribly"')
    expect(geminiAfterAdd).toContain('// Gemini user comment')
    expect(geminiAfterAdd).toContain('"trust": false')

    const backupDir = path.join(state.userData, 'backups', 'mcp')
    const backups = fs.readdirSync(backupDir)
    expect(backups.length).toBeGreaterThanOrEqual(2)
    const firstMode =
      process.platform === 'win32' ? 0o600 : fs.statSync(path.join(backupDir, backups[0] ?? '')).mode & 0o777
    expect(firstMode).toBe(0o600)

    await mcpToggle({
      server: {
        name: 'skribly',
        agent: 'gemini',
        scope: 'user',
        file: geminiFile,
        enabled: true,
        transport: 'stdio',
        target: 'skribly mcp'
      },
      enabled: false
    })
    expect(fs.readFileSync(geminiFile, 'utf8')).not.toContain('"skribly"')
    expect(fs.readFileSync(geminiFile, 'utf8')).toContain('// Gemini user comment')

    await mcpToggle({
      server: {
        name: 'skribly',
        agent: 'gemini',
        scope: 'user',
        file: geminiFile,
        enabled: false,
        transport: 'stdio',
        target: 'skribly mcp'
      },
      enabled: true
    })
    expect(fs.readFileSync(geminiFile, 'utf8')).toContain('"skribly"')

    await mcpRemove({
      server: {
        name: 'skribly',
        agent: 'claude',
        scope: 'user',
        file: claudeFile,
        enabled: true,
        transport: 'stdio',
        target: 'skribly mcp'
      }
    })
    const claudeAfterRemove = fs.readFileSync(claudeFile, 'utf8')
    expect(claudeAfterRemove).toContain('// Claude user comment')
    expect(claudeAfterRemove).toContain('"existing"')
    expect(claudeAfterRemove).not.toContain('"skribly"')
  })

  it('caps backups per agent and applies batch edits in a single backup/write', () => {
    const dir = makeTmp()
    state.userData = path.join(dir, 'userdata')
    const file = path.join(dir, 'settings.local.json')
    fs.writeFileSync(file, '{\n  "disabledMcpjsonServers": []\n}\n')

    editJsoncConfigBatch(file, 'claude', [
      { path: ['disabledMcpjsonServers'], value: ['a'] },
      { path: ['enabledMcpjsonServers'], value: ['b'] }
    ])
    const backupDir = path.join(state.userData, 'backups', 'mcp')
    expect(fs.readdirSync(backupDir).filter((n) => n.startsWith('claude-'))).toHaveLength(1)

    for (let i = 0; i < 14; i++) {
      editJsoncConfig(file, 'claude', ['disabledMcpjsonServers'], [`s${i}`])
    }
    expect(fs.readdirSync(backupDir).filter((n) => n.startsWith('claude-'))).toHaveLength(10)
  })

  it('refuses broken JSONC and broken Codex TOML without modifying the files', async () => {
    const dir = makeTmp()
    state.userData = path.join(dir, 'userdata')
    const brokenJson = path.join(dir, 'broken.json')
    const brokenJsonBody = '{ "mcpServers": { "broken": [1, 2, '
    fs.writeFileSync(brokenJson, brokenJsonBody)

    expect(() => parseJsoncConfig(brokenJson)).toThrow(/błędy składni JSON\/JSONC/u)
    expect(() =>
      editJsoncConfig(brokenJson, 'claude', ['mcpServers', 'skribly'], { command: 'skribly', args: ['mcp'] })
    ).toThrow(/błędy składni JSON\/JSONC/u)
    expect(fs.readFileSync(brokenJson, 'utf8')).toBe(brokenJsonBody)

    const codexDir = path.join(dir, 'codex')
    fs.mkdirSync(codexDir, { recursive: true })
    process.env.CODEX_HOME = codexDir
    const brokenToml = path.join(codexDir, 'config.toml')
    const brokenTomlBody = '[mcp_servers.broken\ncommand = "unclosed\n'
    fs.writeFileSync(brokenToml, brokenTomlBody)

    expect(() => validateCodexToml(brokenTomlBody, brokenToml)).toThrow(/błąd składni TOML/u)
    await expect(
      mcpAdd({
        agents: ['codex'],
        scope: 'user',
        spec: { name: 'skribly', transport: 'stdio', command: 'skribly', args: ['mcp'] }
      })
    ).rejects.toThrow(/błąd składni TOML/u)
    expect(fs.readFileSync(brokenToml, 'utf8')).toBe(brokenTomlBody)
  })

  it('matches per-agent default snapshots for claude, codex, gemini, and cursor', async () => {
    const dir = makeTmp()
    const fakeHome = path.join(dir, 'home')
    state.userData = path.join(dir, 'userdata')
    state.projectPath = path.join(dir, 'proj')
    fs.mkdirSync(fakeHome, { recursive: true })
    fs.mkdirSync(state.projectPath, { recursive: true })
    process.env.SKRIBLY_TEST_HOME = fakeHome
    process.env.CODEX_HOME = path.join(fakeHome, '.codex')

    await mcpAdd({
      agents: ['claude', 'codex', 'gemini', 'cursor'],
      scope: 'user',
      spec: {
        name: 'skribly',
        transport: 'http',
        url: 'https://mcp.skribly.pl/mcp',
        bearerTokenEnv: 'SKRIBLY_TOKEN'
      }
    })

    const claude = JSON.parse(fs.readFileSync(path.join(fakeHome, '.claude.json'), 'utf8'))
    const gemini = JSON.parse(fs.readFileSync(path.join(fakeHome, '.gemini', 'settings.json'), 'utf8'))
    const cursor = JSON.parse(fs.readFileSync(path.join(fakeHome, '.cursor', 'mcp.json'), 'utf8'))
    const codex = fs.readFileSync(path.join(fakeHome, '.codex', 'config.toml'), 'utf8')

    expect(claude.mcpServers.skribly).toMatchInlineSnapshot(`
      {
        "headers": {
          "Authorization": "Bearer \${SKRIBLY_TOKEN}",
        },
        "type": "http",
        "url": "https://mcp.skribly.pl/mcp",
      }
    `)
    expect(gemini.mcpServers.skribly).toMatchInlineSnapshot(`
      {
        "headers": {
          "Authorization": "Bearer \${SKRIBLY_TOKEN}",
        },
        "httpUrl": "https://mcp.skribly.pl/mcp",
        "trust": false,
      }
    `)
    expect(cursor.mcpServers.skribly).toMatchInlineSnapshot(`
      {
        "headers": {
          "Authorization": "Bearer \${env:SKRIBLY_TOKEN}",
        },
        "url": "https://mcp.skribly.pl/mcp",
      }
    `)
    expect(codex.trim()).toMatchInlineSnapshot(`
      "[mcp_servers.skribly]
      url = "https://mcp.skribly.pl/mcp"
      bearer_token_env_var = "SKRIBLY_TOKEN""
    `)
  })
})
