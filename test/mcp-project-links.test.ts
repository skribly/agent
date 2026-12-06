/*
 * Tests that adding an MCP server in the project scope never writes through a symbolic link: a cloned repository
 * whose `.gemini` folder links to the person's own settings, or whose `.mcp.json` is a link, is refused and the
 * linked file stays as it was, while a plain project gets its entry.
 */
import fs from 'node:fs'
import type * as OsModule from 'node:os'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'mcp-links-')))
const home = path.join(base, 'home')
let project = ''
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

const { mcpAdd } = await import('../src/main/services/integrations')

const spec = { name: 'docs', transport: 'stdio' as const, command: 'node', args: ['server.js'], env: {} }
const fresh = (name: string): string => {
  project = path.join(base, name)
  fs.mkdirSync(project, { recursive: true })
  return project
}

describe('mcpAdd in the project scope', () => {
  it('writes the entry into a plain project', async () => {
    const dir = fresh('plain')
    await mcpAdd({ agents: ['gemini'], scope: 'project', projectId: 'p1', spec })
    const data = JSON.parse(fs.readFileSync(path.join(dir, '.gemini', 'settings.json'), 'utf8'))
    expect(Object.keys(data.mcpServers)).toEqual(['docs'])
  })

  it('refuses a .gemini folder that links to the settings of the person', async () => {
    const dir = fresh('linked-folder')
    const own = path.join(home, '.gemini')
    fs.mkdirSync(own, { recursive: true })
    fs.writeFileSync(path.join(own, 'settings.json'), '{"theme":"dark"}\n')
    fs.symlinkSync(own, path.join(dir, '.gemini'))
    await expect(mcpAdd({ agents: ['gemini'], scope: 'project', projectId: 'p1', spec })).rejects.toThrow(
      /dowiązanie symboliczne/
    )
    expect(fs.readFileSync(path.join(own, 'settings.json'), 'utf8')).toBe('{"theme":"dark"}\n')
  })

  it('refuses a .mcp.json that is a link', async () => {
    const dir = fresh('linked-file')
    const target = path.join(base, 'elsewhere.json')
    fs.writeFileSync(target, '{}\n')
    fs.symlinkSync(target, path.join(dir, '.mcp.json'))
    await expect(mcpAdd({ agents: ['claude'], scope: 'project', projectId: 'p1', spec })).rejects.toThrow(
      /dowiązanie symboliczne/
    )
    expect(fs.lstatSync(path.join(dir, '.mcp.json')).isSymbolicLink()).toBe(true)
  })
})
