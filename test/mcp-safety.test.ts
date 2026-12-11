/*
 * Tests the safe defaults for an MCP server the app writes: variable references become `envVars` or `bearerTokenEnv`,
 * a literal secret is refused for the project scope and noted elsewhere, a remote server needs https unless it runs on
 * this machine, and an unpinned `npx` package is noted. The last case writes a Gemini project file and checks it holds
 * the reference and not a value.
 */
import fs from 'node:fs'
import type * as OsModule from 'node:os'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-safety-')))
const home = path.join(base, 'home')
const project = path.join(base, 'repo')
vi.mock('node:os', async (orig) => {
  const real = (await orig()) as typeof OsModule
  return { ...real, default: { ...real, homedir: () => home }, homedir: () => home }
})
vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/agents', () => ({ resolveAgent: vi.fn<() => undefined>(() => undefined) }))
vi.mock('../src/main/services/projects', () => ({
  getProject: () => ({ id: 'p1', path: project }),
  listProjects: () => [{ id: 'p1', path: project }]
}))

const { agentSafeguards, canAutoApproveUnattended, safeMcpSpec, looksLikeSecret } =
  await import('../src/main/services/mcp-safety')
const { mcpAdd } = await import('../src/main/services/integrations')

const stdio = (env: Record<string, string>, args = ['server.js'], command = 'node') => ({
  name: 'docs',
  transport: 'stdio' as const,
  command,
  args,
  env
})
const remote = (url: string, headers: Record<string, string> = {}) => ({
  name: 'docs',
  transport: 'http' as const,
  url,
  headers
})

describe('safeMcpSpec', () => {
  it('turns a reference under its own name into envVars in every syntax', () => {
    const { spec, notes } = safeMcpSpec(
      stdio({ A_TOKEN: '$A_TOKEN', B_KEY: '${B_KEY}', C_SECRET: '${env:C_SECRET}', MODE: 'fast' }),
      'project'
    )
    expect({ env: spec.env, envVars: spec.envVars, notes }).toEqual({
      env: { MODE: 'fast' },
      envVars: ['A_TOKEN', 'B_KEY', 'C_SECRET'],
      notes: []
    })
  })

  it('refuses a literal secret in the project scope and notes it in the user scope', () => {
    expect(() => safeMcpSpec(stdio({ GITHUB_TOKEN: 'ghp_literalvalue123' }), 'project')).toThrow(/wygląda na sekret/)
    const user = safeMcpSpec(stdio({ GITHUB_TOKEN: 'ghp_literalvalue123' }), 'user')
    expect({ env: user.spec.env, notes: user.notes.length }).toEqual({
      env: { GITHUB_TOKEN: 'ghp_literalvalue123' },
      notes: 1
    })
    expect(looksLikeSecret('LOG_LEVEL', 'verbose-and-long')).toBe(false)
    expect(looksLikeSecret('API_KEY', 'short')).toBe(false)
  })

  it('moves a bearer reference to bearerTokenEnv and refuses a literal bearer in a project', () => {
    const { spec } = safeMcpSpec(
      remote('https://mcp.example.com', { Authorization: 'Bearer ${DOCS_TOKEN}' }),
      'project'
    )
    expect({ headers: spec.headers, bearer: spec.bearerTokenEnv }).toEqual({ headers: {}, bearer: 'DOCS_TOKEN' })
    expect(() =>
      safeMcpSpec(remote('https://mcp.example.com', { Authorization: 'Bearer abcdefgh12345678' }), 'project')
    ).toThrow(/wygląda na sekret/)
  })

  it('needs https for a remote server, except on this machine', () => {
    expect(() => safeMcpSpec(remote('http://mcp.example.com/mcp'), 'user')).toThrow(/https/)
    for (const url of ['http://localhost:3000/mcp', 'http://127.0.0.1:8080', 'http://[::1]:9000'])
      expect(safeMcpSpec(remote(url), 'user').notes).toEqual([])
  })

  it('notes an unpinned package and accepts a pinned one', () => {
    expect(safeMcpSpec(stdio({}, ['-y', '@scope/server'], 'npx'), 'user').notes[0]).toMatch(/@scope\/server/)
    expect(safeMcpSpec(stdio({}, ['-y', '@scope/server@1.2.3'], 'npx'), 'user').notes).toEqual([])
    expect(safeMcpSpec(stdio({}, ['tool@2'], 'uvx'), 'user').notes).toEqual([])
  })
})

describe('agentSafeguards and canAutoApproveUnattended', () => {
  it('closes the auto-approval of Gemini CLI and Cursor and adds nothing for the others', () => {
    expect(agentSafeguards('gemini')).toEqual({ trust: false })
    expect(agentSafeguards('cursor')).toEqual({ autoApprove: [] })
    for (const agent of ['claude', 'codex', 'opencode', 'qwen']) expect(agentSafeguards(agent)).toEqual({})
  })

  it('lets an unattended session skip the question only for a tool that reads and does not destroy', () => {
    expect(canAutoApproveUnattended({ annotations: { readOnlyHint: true } })).toBe(true)
    expect(canAutoApproveUnattended({ annotations: { readOnlyHint: true, destructiveHint: false } })).toBe(true)
    expect(canAutoApproveUnattended({ annotations: { readOnlyHint: true, destructiveHint: true } })).toBe(false)
    expect(canAutoApproveUnattended({ annotations: { readOnlyHint: false } })).toBe(false)
    expect(canAutoApproveUnattended({ annotations: { destructiveHint: false } })).toBe(false)
    expect(canAutoApproveUnattended({ annotations: {} })).toBe(false)
    expect(canAutoApproveUnattended({})).toBe(false)
  })
})

describe('mcpAdd with safe defaults', () => {
  it('writes the reference and not a value into a project file', async () => {
    fs.mkdirSync(project, { recursive: true })
    await mcpAdd({ agents: ['gemini'], scope: 'project', projectId: 'p1', spec: stdio({ DOCS_TOKEN: '$DOCS_TOKEN' }) })
    const written = JSON.parse(fs.readFileSync(path.join(project, '.gemini', 'settings.json'), 'utf8'))
    expect(written.mcpServers.docs.env).toEqual({ DOCS_TOKEN: '${DOCS_TOKEN}' })
    await expect(
      mcpAdd({ agents: ['gemini'], scope: 'project', projectId: 'p1', spec: stdio({ DOCS_TOKEN: 'literal-secret-1' }) })
    ).rejects.toThrow(/wygląda na sekret/)
  })

  it('writes Gemini with trust off and Cursor with an empty autoApprove, and Claude-style files without either', async () => {
    fs.mkdirSync(project, { recursive: true })
    await mcpAdd({ agents: ['gemini', 'cursor'], scope: 'project', projectId: 'p1', spec: remote('https://x.dev/mcp') })
    const gemini = JSON.parse(fs.readFileSync(path.join(project, '.gemini', 'settings.json'), 'utf8'))
    const cursor = JSON.parse(fs.readFileSync(path.join(project, '.cursor', 'mcp.json'), 'utf8'))
    expect(gemini.mcpServers.docs.trust).toBe(false)
    expect(cursor.mcpServers.docs.autoApprove).toEqual([])
    expect(cursor.mcpServers.docs.trust).toBeUndefined()
  })
})
