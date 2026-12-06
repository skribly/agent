/*
 * The one build service of the running app (src/main/services/extension-build.ts) with its Electron parts: plugins are
 * built in `extensions/` of the data folder, the guard files of a build live in `extension-builds/<name>/`, the brief
 * template, the guard hook, the SDK types and the plugin guide ship as extra resources of the installed app (the
 * repository's own files in a development build), a name counts as taken once its folder has a manifest (a build stopped before writing one can start again under the
 * same name, its history goes on), the pane is a terminal of pty.ts, the steps commit into the app's
 * plugin repository, and the cost of a Claude Code build is the usage of its own session id priced like the usage board,
 * read only with the person's history consent for Claude Code, and the sandbox of the approved code runs is the one the
 * app found on this machine (pluginSandbox of app.ts). The agent is typed into the pane by its full path, found
 * the way the main process finds programs; a development build (the end-to-end checks) may name a stand-in agent in
 * SKRIBLY_E2E_AGENT_PROGRAM, which an installed app ignores. Every change of the build goes to the renderer as the
 * event `ext:build`.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { rowCost } from '@shared/cost'
import { emit } from '../bus'
import { dataDir } from '../store'
import { currentPrices } from '../services/cost'
import { createBuildService, type TerminalEvent } from '../services/extension-build'
import { getHistoryConsent } from '../services/history-consent'
import { nodeOnPath } from '../services/agent-guard'
import { createTerminal, killTerminal, terminalEvents } from '../services/pty'
import { agentSpec, resolveAgent } from '../services/agents'
import { which } from '../env'
import { usageSessionDetails } from '../services/usage'
import type { TerminalInfo } from '@shared/types'
import { extensionsDir, pluginGit, plugins, pluginSandbox } from './app'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')

const resource = (packaged: string, dev: string): string =>
  app.isPackaged ? path.join(process.resourcesPath, packaged) : path.join(repoRoot, dev)

export const build = createBuildService({
  base: extensionsDir(),
  stateDir: path.join(dataDir(), 'extension-builds'),
  template: () => fs.readFileSync(resource('extension-brief.md', 'resources/extension-brief.md'), 'utf8'),
  docs: {
    sdk: resource('agent-plugin/dist', 'packages/agent-plugin/dist'),
    guide: resource('agent-plugin/plugins.md', '.docs/how-to/plugins.md'),
    knowledge: resource(
      'cli/knowledge/extend-skribly-agent/SKILL.md',
      'resources/cli/knowledge/extend-skribly-agent/SKILL.md'
    ),
    hook: resource('hooks/extension-guard.mjs', 'resources/hooks/extension-guard.mjs')
  },
  taken: () => {
    try {
      return fs
        .readdirSync(extensionsDir(), { withFileTypes: true })
        .filter((e) => e.isDirectory() && fs.existsSync(path.join(extensionsDir(), e.name, 'skribly-plugin.json')))
        .map((e) => e.name)
    } catch {
      return []
    }
  },
  startTerminal: async ({ id, agent, cwd, prompt, args, title }) => {
    const program =
      (!app.isPackaged && process.env.SKRIBLY_E2E_AGENT_PROGRAM) ||
      which(agentSpec(agent).command) ||
      resolveAgent(agent)
    await createTerminal({ id, kind: agent, cwd, prompt, title }, { args, exitAfter: true, program })
  },
  killTerminal: (id) => killTerminal(id),
  onTerminal: (listener) => {
    const status = (info: TerminalInfo) => listener({ type: 'status', id: info.id, status: info.status })
    const exit = (event: { id: string }) => listener({ type: 'exit', id: event.id } satisfies TerminalEvent)
    terminalEvents.on('status', status)
    terminalEvents.on('exit', exit)
    return () => {
      terminalEvents.off('status', status)
      terminalEvents.off('exit', exit)
    }
  },
  commit: (folder, message) => pluginGit.commitChanges(folder, message),
  costKnown: (agent) => agent === 'claude' && getHistoryConsent().claude === true,
  readCost: async (state) => {
    const details = await usageSessionDetails({ codexRoots: [], copilotRoots: [], days: 2 })
    const detail = details.get(`claude\u0000${state.id}`)
    if (!detail) return 0
    const table = currentPrices()
    return Object.entries(detail.models).reduce(
      (sum, [model, counts]) => sum + rowCost(counts, 'claude', model, table).total,
      0
    )
  },
  nodeAvailable: () => nodeOnPath(process.env),
  sandbox: () => pluginSandbox(),
  publish: (state) => {
    emit('ext:build', state)
    if (state.phase !== 'running') void plugins.list().catch(() => undefined)
  }
})
