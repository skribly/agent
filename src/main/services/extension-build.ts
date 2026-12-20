/*
 * Builds a plugin from a wish (.docs/adr/0005-extension-runtime-and-review.md): writes the brief into the plugin's folder
 * from the versioned template, commits it into the app's plugin repository, and starts one of the person's coding agents
 * as a pane in that folder with the brief as its first prompt, under a guard: Claude Code gets a settings file of the
 * build whose pre-tool hook (resources/hooks/extension-guard.mjs) allows edits only inside the folder and only the
 * plugin's tests and reading commands (asking the person before it runs the plugin's code, and then running it through
 * the OS sandbox runner of resources/hooks/plugin-sandbox-run.mjs; the rules file names the sandbox found when the
 * build started, which the pane shows), project settings switched off (`--setting-sources user`, so a settings file
 * the agent might plant in the folder is never read) and a fixed session id, so its cost is read from its own session
 * file; Codex runs in its workspace-write sandbox with approvals on request, no network and no AGENTS.md read from
 * the folder. Package installs and the web tools are refused for every build. The
 * settings and the rules file live outside the plugin folder, so the agent cannot edit its own guard. One build runs at a
 * time. A one-second clock stops the pane when the time limit is spent and, when the cost can be read (the history
 * consent), when the budget is spent; the cost is read every 15 seconds. Each finished turn of the agent (its pane leaves
 * the working state) commits the folder as a step when it changed; the agent's exit, the person's stop or a limit ends
 * the build with a last commit, and the renderer then opens the review page. Nothing is enabled here. Every effect comes
 * in through the dependencies, so the tests run it on a temporary folder with a fake terminal and a fake clock.
 */
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { writeFresh } from './task-files'
import path from 'node:path'
import {
  BRIEF_FILE,
  buildPrompt,
  checkRequest,
  clampLimits,
  PERMISSION_RULES,
  renderBrief,
  tick,
  type BuildRequest,
  type BuildState,
  type StopReason
} from '@shared/extension-build'
import type { AgentId, SandboxInfo, TerminalStatus } from '@shared/types'
import { PLUGIN_API_VERSION } from '@shared/plugin-api'
import { apiChangesText, DEFAULT_API_RANGE } from '@shared/plugin-compat'

export type TerminalEvent = { type: 'status'; id: string; status: TerminalStatus } | { type: 'exit'; id: string }

export interface BuildDeps {
  base: string
  stateDir: string
  template: () => string
  docs: { sdk: string; guide: string; knowledge: string; hook: string }
  taken: () => string[]
  startTerminal: (opts: {
    id: string
    agent: AgentId
    cwd: string
    prompt: string
    args: string[]
    title: string
  }) => Promise<void>
  killTerminal: (id: string) => void
  onTerminal: (listener: (event: TerminalEvent) => void) => () => void
  commit: (folder: string, message: string) => Promise<string | undefined>
  readCost: (state: BuildState) => Promise<number | undefined>
  costKnown: (agent: AgentId) => boolean
  nodeAvailable: () => boolean
  sandbox: () => SandboxInfo
  publish: (state: BuildState) => void
  now?: () => number
  every?: (fn: () => void, ms: number) => () => void
  platform?: NodeJS.Platform
}

export const COST_EVERY_MS = 15_000

const STOP_MESSAGE: Record<StopReason, string> = {
  finished: 'build finished',
  stopped: 'build stopped by the person',
  time: 'build stopped: time limit',
  budget: 'build stopped: budget spent',
  failed: 'build failed'
}

const firstLine = (text: string): string => text.trim().split('\n')[0].slice(0, 72)

const slash = (p: string, platform: NodeJS.Platform): string => (platform === 'win32' ? p.replace(/\\/g, '/') : p)

export function claudeSettings(hookCommand: string): Record<string, unknown> {
  return {
    permissions: { defaultMode: 'default', deny: ['WebFetch', 'WebSearch'] },
    hooks: { PreToolUse: [{ matcher: '*', hooks: [{ type: 'command', command: hookCommand, timeout: 15 }] }] }
  }
}

export function codexArgs(): string[] {
  return [
    '--sandbox',
    'workspace-write',
    '--ask-for-approval',
    'on-request',
    '-c',
    'sandbox_workspace_write.network_access=false',
    '-c',
    'project_doc_max_bytes=0'
  ]
}

export function createBuildService(deps: BuildDeps) {
  const now = deps.now ?? Date.now
  const platform = deps.platform ?? process.platform
  const every =
    deps.every ??
    ((fn: () => void, ms: number) => {
      const timer = setInterval(fn, ms)
      return () => clearInterval(timer)
    })
  let state: BuildState | undefined
  let stopClock: (() => void) | undefined
  let unsubscribe: (() => void) | undefined
  let lastStatus: TerminalStatus | undefined
  let lastCostAt = 0
  let queue: Promise<unknown> = Promise.resolve()

  const folderOf = (name: string): string => path.join(deps.base, name)
  const publish = (): void => {
    if (state) deps.publish({ ...state })
  }
  const serial = <T>(fn: () => Promise<T>): Promise<T> => {
    const next = queue.then(fn, fn)
    queue = next.catch(() => undefined)
    return next
  }

  const commitStep = (message: string): Promise<void> =>
    serial(async () => {
      if (!state) return
      try {
        const sha = await deps.commit(folderOf(state.name), message)
        if (sha && state) {
          state.steps++
          publish()
        }
      } catch (error) {
        if (state) state.error = error instanceof Error ? error.message : String(error)
        publish()
      }
    })

  const finish = async (reason: StopReason): Promise<void> => {
    if (!state || state.phase !== 'running') return
    state.phase = reason
    state.endedAt = now()
    stopClock?.()
    stopClock = undefined
    unsubscribe?.()
    unsubscribe = undefined
    if (reason !== 'finished') deps.killTerminal(state.terminal)
    publish()
    await commitStep(`${STOP_MESSAGE[reason]}: ${firstLine(state.wish)}`)
  }

  const onTick = async (): Promise<void> => {
    if (!state || state.phase !== 'running') return
    const at = now()
    if (state.costKnown && at - lastCostAt >= COST_EVERY_MS) {
      lastCostAt = at
      const cost = await deps.readCost(state).catch(() => undefined)
      if (cost !== undefined && state.phase === 'running') {
        state.cost = cost
        publish()
      }
    }
    const verdict = tick(state, now())
    if (verdict.stop) await finish(verdict.stop)
  }

  const onEvent = (event: TerminalEvent): void => {
    if (!state || state.phase !== 'running' || event.id !== state.terminal) return
    if (event.type === 'exit') {
      void finish('finished')
      return
    }
    const was = lastStatus
    lastStatus = event.status
    if (was === 'working' && event.status !== 'working' && event.status !== 'starting')
      void commitStep(`step ${state.steps + 1}: ${firstLine(state.wish)}`)
  }

  const guardArgs = (input: BuildRequest, id: string, folder: string, sandbox: SandboxInfo): string[] => {
    if (input.agent === 'codex') return codexArgs()
    if (!deps.nodeAvailable())
      throw new Error(
        'Strażnik budowania Claude Code potrzebuje programu node w PATH. Zainstaluj Node i spróbuj ponownie.'
      )
    const dir = path.join(deps.stateDir, input.name)
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 })
    const rules = path.join(dir, 'guard.json')
    const settings = path.join(dir, 'claude-settings.json')
    writeFresh(rules, JSON.stringify({ folder, sandbox }, null, 2))
    for (const p of [rules, deps.docs.hook])
      if (p.includes('"'))
        throw new Error('Ścieżka folderu danych zawiera cudzysłów, więc strażnika nie da się uruchomić.')
    const hook = `node "${slash(deps.docs.hook, platform)}" "${slash(rules, platform)}"`
    writeFresh(settings, JSON.stringify(claudeSettings(hook), null, 2))
    return ['--session-id', id, '--settings', settings, '--setting-sources', 'user', '--permission-mode', 'default']
  }

  return {
    current: (): BuildState | undefined => (state ? { ...state } : undefined),

    async start(raw: BuildRequest): Promise<BuildState> {
      if (state?.phase === 'running')
        throw new Error('Już trwa budowanie wtyczki. Zatrzymaj je, zanim zaczniesz następne.')
      if (!raw || typeof raw !== 'object' || typeof raw.wish !== 'string') throw new Error('Opisz, czego potrzebujesz.')
      if (typeof raw.name !== 'string')
        throw new Error('Nazwa: od 2 do 50 małych liter, cyfr lub myślników, zaczyna się literą.')
      const limits = clampLimits(raw.minutes, raw.budget)
      const input: BuildRequest = { ...raw, wish: raw.wish.trim(), change: Boolean(raw.change), ...limits }
      const problem = checkRequest(input, deps.taken())
      if (problem) throw new Error(problem)
      const folder = folderOf(input.name)
      const session = randomUUID()
      const sandbox = input.agent === 'claude' ? deps.sandbox() : undefined
      const args = guardArgs(input, session, folder, sandbox ?? { kind: 'none' })
      fs.mkdirSync(folder, { recursive: true })
      const brief = renderBrief(deps.template(), {
        wish: input.wish,
        name: input.name,
        folder,
        change: Boolean(input.change),
        sdk: deps.docs.sdk,
        guide: deps.docs.guide,
        knowledge: deps.docs.knowledge,
        permissions: PERMISSION_RULES.map((line) => `  - ${line}`).join('\n'),
        api: PLUGIN_API_VERSION,
        apiRange: DEFAULT_API_RANGE,
        apiChanges: apiChangesText()
      })
      writeFresh(path.join(folder, BRIEF_FILE), brief)
      await deps.commit(folder, `${input.change ? 'change wish' : 'wish'}: ${firstLine(input.wish)}`)
      const terminal = randomUUID()
      state = {
        id: session,
        name: input.name,
        wish: input.wish,
        agent: input.agent,
        change: Boolean(input.change),
        terminal,
        startedAt: now(),
        minutes: input.minutes,
        budget: input.budget,
        costKnown: deps.costKnown(input.agent),
        phase: 'running',
        steps: 0,
        ...(sandbox ? { sandbox } : {})
      }
      lastStatus = undefined
      lastCostAt = now()
      unsubscribe = deps.onTerminal(onEvent)
      try {
        await deps.startTerminal({
          id: terminal,
          agent: input.agent,
          cwd: folder,
          prompt: buildPrompt(),
          args,
          title: input.name
        })
      } catch (error) {
        state.error = error instanceof Error ? error.message : String(error)
        await finish('failed')
        throw error
      }
      stopClock = every(() => void onTick(), 1000)
      publish()
      return { ...state }
    },

    async stop(): Promise<BuildState | undefined> {
      await finish('stopped')
      await queue
      return state ? { ...state } : undefined
    },

    tick: onTick,

    dismiss(): void {
      if (state?.phase !== 'running') state = undefined
    }
  }
}

export type BuildService = ReturnType<typeof createBuildService>
