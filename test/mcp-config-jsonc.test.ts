/*
 * Tests for safe JSONC editing and pre-write backups in src/main/services/integrations.ts
 * (W3-A-T19): verifies commented JSONC configs keep user comments and unrelated keys, unparsable
 * files throw a clear error without being overwritten, and existing files are backed up to the
 * app data folder under backups/mcp/ before any write.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ userData: '' }))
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
vi.mock('../src/main/services/projects', () => ({
  getProject: vi.fn<(...args: unknown[]) => unknown>(),
  listProjects: () => []
}))

import { editJsoncConfig, parseJsoncConfig } from '../src/main/services/integrations'

const tmpDirs: string[] = []

function makeTmp(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-t19-jsonc-'))
  tmpDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tmpDirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
})

describe('safe JSONC editing and backups for MCP configs (W3-A-T19)', () => {
  it('preserves comments and unrelated user keys and writes a pre-edit backup', () => {
    const dir = makeTmp()
    state.userData = path.join(dir, 'userdata')
    const configPath = path.join(dir, 'settings.json')
    const original = `{\n  // User comment that must stay\n  "theme": "dark",\n  "mcpServers": {\n    "existing": { "command": "node", "args": ["a.js"] }\n  }\n}\n`
    fs.writeFileSync(configPath, original)

    editJsoncConfig(configPath, 'gemini', ['mcpServers', 'skribly'], {
      command: 'skribly',
      args: ['mcp'],
      trust: false
    })

    const updated = fs.readFileSync(configPath, 'utf8')
    expect(updated).toContain('// User comment that must stay')
    expect(updated).toContain('"theme": "dark"')
    expect(updated).toContain('"existing"')
    expect(updated).toContain('"skribly"')

    const backupDir = path.join(state.userData, 'backups', 'mcp')
    const backups = fs.readdirSync(backupDir)
    expect(backups).toHaveLength(1)
    expect(fs.readFileSync(path.join(backupDir, backups[0] ?? ''), 'utf8')).toBe(original)

    editJsoncConfig(configPath, 'gemini', ['mcpServers', 'skribly'], undefined)
    const afterRemove = fs.readFileSync(configPath, 'utf8')
    expect(afterRemove).toContain('// User comment that must stay')
    expect(afterRemove).toContain('"existing"')
    expect(afterRemove).not.toContain('"skribly"')
  })

  it('refuses an unparsable JSON/JSONC file with a clear error and never overwrites it', () => {
    const dir = makeTmp()
    state.userData = path.join(dir, 'userdata')
    const brokenPath = path.join(dir, 'broken.json')
    const brokenContent = '{ "mcpServers": { "broken": [1, 2, '
    fs.writeFileSync(brokenPath, brokenContent)

    expect(() => parseJsoncConfig(brokenPath)).toThrow(/błędy składni JSON\/JSONC/u)
    expect(() =>
      editJsoncConfig(brokenPath, 'claude', ['mcpServers', 'skribly'], { command: 'skribly', args: ['mcp'] })
    ).toThrow(/błędy składni JSON\/JSONC/u)
    expect(fs.readFileSync(brokenPath, 'utf8')).toBe(brokenContent)
  })
})
