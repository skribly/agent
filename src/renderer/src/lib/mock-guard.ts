/*
 * Demo data of the agent guard section in Settings: Claude Code is guarded with the groups read, edit and git, Codex and
 * OpenCode are not, and a preview shows the entries that the real shared module would write for the chosen groups.
 */

import type { Api } from '@shared/types'
import {
  GUARD_AGENTS,
  GUARD_AGENT_NAMES,
  GUARD_PRESETS_BY_AGENT,
  GUARD_UNSUPPORTED,
  codexRules,
  desiredEntries,
  describeEntry,
  planMerge,
  type AgentGuardDraft,
  type AgentGuardPreview,
  type AgentGuardSettings,
  type AgentGuardState,
  type GuardPreset
} from '@shared/agent-guard'

type GuardApi = Pick<Api, 'agentGuardState' | 'agentGuardPreview' | 'agentGuardApply' | 'agentGuardRemove'>

const wait = () => new Promise<void>((r) => setTimeout(r, 80))
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v))

export function createGuardMockApi(home: string, save: (settings: AgentGuardSettings) => void): GuardApi {
  const files = {
    claude: `${home}/.claude/settings.json`,
    codex: `${home}/.codex/rules/skribly.rules`,
    opencode: `${home}/.config/opencode/opencode.json`
  }
  const hookFile = `${home}/.skribly/agent-guard/hooks/skribly-guard.mjs`
  const state: AgentGuardState = {
    enabled: true,
    nodeAvailable: true,
    unsupported: GUARD_UNSUPPORTED,
    agents: GUARD_AGENTS.map((id) => ({
      id,
      name: GUARD_AGENT_NAMES[id],
      file: files[id],
      fileExists: id === 'claude',
      agentFound: id !== 'opencode',
      experimental: id === 'codex',
      installed: id === 'claude',
      groups: id === 'claude' ? (['read', 'edit', 'git'] as GuardPreset[]) : [],
      entries: id === 'claude' ? 168 : 0,
      hook: id === 'claude' ? 'installed' : 'unsupported',
      presets: GUARD_PRESETS_BY_AGENT[id]
    }))
  }
  const preview = (draft: AgentGuardDraft): AgentGuardPreview => ({
    nodeAvailable: true,
    notes: [],
    files: state.agents
      .filter((a) => draft.agents.includes(a.id))
      .map((current) => {
        const id = current.id
        const entries =
          id === 'codex'
            ? codexRules(draft.groups[id])
                .split('\n')
                .filter((l) => l.startsWith('prefix_rule'))
                .map((l) => l.replace(/^prefix_rule\(pattern = /, '').replace(/, justification.*$/, ''))
            : planMerge({}, [], desiredEntries(id, draft.groups[id], `node "${hookFile}"`)).add.map(describeEntry)
        return {
          agent: id,
          name: current.name,
          file: current.file,
          exists: current.fileExists,
          backup: current.fileExists && !current.installed,
          deleteFile: false,
          add: current.installed ? [] : entries,
          remove: [],
          skipped: [],
          extraFiles: id === 'claude' ? [hookFile] : []
        }
      })
  })
  const refresh = (agents: AgentGuardSettings['agents'], groups: AgentGuardSettings['groups']) => {
    for (const a of state.agents) {
      a.installed = agents.includes(a.id)
      a.groups = a.installed ? groups[a.id] : []
      a.entries = a.installed ? 150 + a.groups.length * 9 : 0
      a.fileExists = a.fileExists || a.installed
      if (a.id === 'claude') a.hook = a.installed ? 'installed' : 'none'
    }
    state.enabled = agents.length > 0
    save({ enabled: state.enabled, agents, groups })
  }
  return {
    async agentGuardState() {
      await wait()
      return clone(state)
    },
    async agentGuardPreview(draft) {
      await wait()
      return preview(draft)
    },
    async agentGuardApply(draft) {
      await wait()
      refresh(draft.agents, draft.groups)
      return clone(state)
    },
    async agentGuardRemove(agents) {
      await wait()
      const keep = state.agents.filter((a) => a.installed && agents && !agents.includes(a.id)).map((a) => a.id)
      refresh(keep, { claude: [], codex: [], opencode: [] })
      return clone(state)
    }
  }
}
