/*
 * Fixture-home tests for W3-A-T14 hook installers across Claude Code, Codex,
 * Gemini CLI, and Cursor: verifies idempotent install, byte-for-byte uninstall,
 * skipping uninstalled agents, and leaving malformed user files untouched.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { installClaudeHooks, uninstallClaudeHooks } from '../src/main/services/agent-hooks/install/claude'
import { installCodexHooks, uninstallCodexHooks } from '../src/main/services/agent-hooks/install/codex'
import { installCursorHooks, uninstallCursorHooks } from '../src/main/services/agent-hooks/install/cursor'
import { installGeminiHooks, uninstallGeminiHooks } from '../src/main/services/agent-hooks/install/gemini'

const tempDirs: string[] = []

function makeHome(): { home: string; backups: string } {
  const root = mkdtempSync(join(tmpdir(), 'skribly-agent-homes-'))
  tempDirs.push(root)
  const home = join(root, 'home')
  const backups = join(root, 'backups')
  mkdirSync(home, { recursive: true })
  return { home, backups }
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()
    if (dir) rmSync(dir, { recursive: true, force: true })
  }
})

describe('W3-A-T14 hook installers for Claude, Codex, Gemini, and Cursor', () => {
  const cases = [
    {
      name: 'Claude Code',
      dir: '.claude',
      file: 'settings.json',
      install: installClaudeHooks,
      uninstall: uninstallClaudeHooks
    },
    {
      name: 'Codex CLI',
      dir: '.codex',
      file: 'hooks.json',
      install: installCodexHooks,
      uninstall: uninstallCodexHooks
    },
    {
      name: 'Gemini CLI',
      dir: '.gemini',
      file: 'settings.json',
      install: installGeminiHooks,
      uninstall: uninstallGeminiHooks
    },
    { name: 'Cursor', dir: '.cursor', file: 'hooks.json', install: installCursorHooks, uninstall: uninstallCursorHooks }
  ]

  for (const agent of cases) {
    it(`${agent.name}: skips uninstalled, installs idempotently, restores byte-for-byte, and refuses malformed files`, () => {
      const { home, backups } = makeHome()
      const cmd = 'skribly hook-report'

      expect(agent.install(home, backups, cmd, true)).toMatchObject({ status: 'skipped', reason: 'not_installed' })

      const agentDir = join(home, agent.dir)
      const configPath = join(agentDir, agent.file)
      mkdirSync(agentDir, { recursive: true })
      const original = '{"theme":"dark","customFlag":true}\n'
      writeFileSync(configPath, original, 'utf8')

      expect(agent.install(home, backups, cmd, false)).toMatchObject({ status: 'skipped', reason: 'not_confirmed' })

      const first = agent.install(home, backups, cmd, true)
      expect(first.status).toBe('installed')
      const afterFirst = readFileSync(configPath, 'utf8')
      expect(afterFirst).toContain('skribly-agent-state-hook')
      expect(afterFirst).toContain('"customFlag": true')

      const second = agent.install(home, backups, cmd, true)
      expect(second.status).toBe('unchanged')
      expect(readFileSync(configPath, 'utf8')).toBe(afterFirst)

      const removed = agent.uninstall(home, backups, cmd)
      expect(removed.status).toBe('uninstalled')
      expect(readFileSync(configPath, 'utf8')).toBe(original)

      const malformed = '{ invalid json !!!'
      writeFileSync(configPath, malformed, 'utf8')
      expect(agent.install(home, backups, cmd, true)).toMatchObject({ status: 'warning', reason: 'malformed_config' })
      expect(readFileSync(configPath, 'utf8')).toBe(malformed)
    })
  }
})
