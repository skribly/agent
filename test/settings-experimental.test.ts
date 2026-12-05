/*
 * Tests of the experimental switches (src/shared/settings-experimental.ts): all are off by default and
 * after any odd value; with codexGuard off the guard hides the Codex card unless Codex rules are still installed and
 * drops Codex from every draft the main process previews or applies; with wslPanes off a project's WSL setting
 * neither shows (unless it is already on) nor changes how panes start; with sessionMcp off a pane gets no MCP flags;
 * every switch is listed in
 * .docs/reference/settings.md and named in CHANGELOG.md.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  DEFAULT_EXPERIMENTAL,
  EXPERIMENTAL_FEATURES,
  guardAgentsShown,
  guardDraftAllowed,
  normalizeExperimental,
  wslAllowed,
  wslSettingShown
} from '../src/shared/settings-experimental'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const OFF = DEFAULT_EXPERIMENTAL
const ON = { codexGuard: true, wslPanes: true, sessionMcp: true }

describe('experimental switches', () => {
  it('are off by default and for anything but true', () => {
    expect(OFF).toEqual({ codexGuard: false, wslPanes: false, sessionMcp: false })
    for (const value of [undefined, null, 'yes', { codexGuard: 'true', wslPanes: 1, sessionMcp: 'on' }])
      expect(normalizeExperimental(value)).toEqual(OFF)
    expect(normalizeExperimental({ codexGuard: true, other: true })).toEqual({
      codexGuard: true,
      wslPanes: false,
      sessionMcp: false
    })
    expect(EXPERIMENTAL_FEATURES.map((f) => f.id).toSorted()).toEqual(Object.keys(OFF).toSorted())
  })

  it('hide the Codex guard until it is switched on, but keep rules already written removable', () => {
    const agents = [
      { id: 'claude' as const, installed: false },
      { id: 'codex' as const, installed: false },
      { id: 'opencode' as const, installed: true }
    ]
    expect(guardAgentsShown(agents, OFF).map((a) => a.id)).toEqual(['claude', 'opencode'])
    expect(guardAgentsShown(agents, ON).map((a) => a.id)).toEqual(['claude', 'codex', 'opencode'])
    const installed = [agents[0], { id: 'codex' as const, installed: true }, agents[2]]
    expect(guardAgentsShown(installed, OFF).map((a) => a.id)).toContain('codex')

    const draft = {
      agents: ['claude', 'codex'] as Array<'claude' | 'codex'>,
      groups: { claude: [], codex: ['read' as const], opencode: [] }
    }
    expect(guardDraftAllowed(draft, OFF).agents).toEqual(['claude'])
    expect(guardDraftAllowed(draft, ON).agents).toEqual(['claude', 'codex'])
  })

  it('start panes in WSL only when the switch and the project setting are both on', () => {
    expect(wslAllowed(OFF, { enabled: true, distro: 'Ubuntu' })).toBe(false)
    expect(wslAllowed(ON, { enabled: true })).toBe(true)
    expect(wslAllowed(ON, { enabled: false })).toBe(false)
    expect(wslAllowed(ON, undefined)).toBe(false)
    expect(wslSettingShown(OFF, undefined)).toBe(false)
    expect(wslSettingShown(OFF, { enabled: true })).toBe(true)
    expect(wslSettingShown(ON, undefined)).toBe(true)
    expect(read('src/main/services/pty.ts')).toContain('wslAllowed(getSettings().experimental, setting)')
    expect(read('src/main/ipc.ts')).toMatch(/guardDraftAllowed\(input, getSettings\(\)\.experimental\)/)
  })

  it('hand the Skribly MCP server to a pane only when sessionMcp is on', () => {
    expect(read('src/main/services/pty.ts')).toContain(
      'const mcpFlags = getSettings().experimental.sessionMcp ? sessionMcpArgs(builtin) : []'
    )
  })

  it('are listed in the settings reference and named in the changelog', () => {
    const doc = read('.docs/reference/settings.md')
    const changelog = read('CHANGELOG.md')
    for (const f of EXPERIMENTAL_FEATURES) {
      expect(f.setting).toBe(`experimental.${f.id}`)
      expect(doc).toContain(`\`${f.setting}\``)
      expect(changelog).toContain(`\`${f.setting}\``)
    }
  })
})
