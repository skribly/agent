/*
 * Updates the CLIs of installed agents by itself when Settings → Agents → "Aktualizuj CLI agentów automatycznie"
 * (autoUpdateAgents, off by default) is on.
 *
 * It takes the list of newer versions from cli-update.ts (asked from the npm registry at most every six hours) and runs
 * the same command the update button shows, as a background process without a shell. An agent is left for later while
 * one of its sessions is open or one of its runs works, so its program never changes under it. An agent other than Claude
 * Code, which has its own `claude update`, is updated only when npm itself lists the package as installed globally;
 * otherwise a copy from another source would get a second one beside it. A version that did not install is not tried
 * again until the next start. The check runs every half an hour, only while a window is visible.
 */
import { BrowserWindow } from 'electron'
import { npmPackageOf, type AgentCliUpdate } from '@shared/cli-update'
import { appHasOpenWindow } from '@shared/pr-watch'
import type { AgentId } from '@shared/types'
import { emit } from '../bus'
import { run, which } from '../env'
import { eachSequential } from '../sequential'
import { agentSpec, detectAgents } from './agents'
import { agentCliUpdates, clearCliUpdateCache } from './cli-update'
import { headlessRuns } from './headless'
import { guard, isNetworkSwitchOn } from './network'
import { listTerminals } from './pty'
import { getSettings, onSettingsChange } from './settings'

const FIRST_MS = 90_000
const CHECK_MS = 30 * 60_000
const UPDATE_LIMIT_MS = 10 * 60_000

const failed = new Map<AgentId, string>()
let working = false

const inUse = (id: AgentId): boolean =>
  headlessRuns(id) > 0 || listTerminals().some((t) => t.status !== 'exited' && (t.agent === id || t.kind === id))

async function npmOwns(npm: string, pkg: string): Promise<boolean> {
  const r = await run(npm, ['ls', '-g', '--depth=0', '--json', pkg], { timeout: 60_000 })
  try {
    const listed = JSON.parse(r.stdout) as { dependencies?: Record<string, unknown> }
    return Boolean(listed.dependencies && Object.hasOwn(listed.dependencies, pkg))
  } catch {
    return false
  }
}

async function updateOne(id: AgentId, update: AgentCliUpdate): Promise<void> {
  const [program = '', ...args] = update.command.split(/\s+/)
  const file = which(program)
  if (!file || inUse(id)) return
  if (program === 'npm') {
    const pkg = npmPackageOf(update.command)
    if (!pkg || !(await npmOwns(file, pkg)) || inUse(id)) return
  }
  guard('tool-install')
  const r = await run(file, args, { timeout: UPDATE_LIMIT_MS })
  clearCliUpdateCache()
  const now = (await detectAgents(true)).find((a) => a.id === id)?.version
  const ok = r.code === 0 && Boolean(now) && now !== update.current
  if (!ok) failed.set(id, update.latest)
  emit('agent-cli:updated', { id, name: agentSpec(id).name, ok, version: now ?? update.latest })
}

export async function updateAgentClis(): Promise<void> {
  if (working || !getSettings().autoUpdateAgents || isNetworkSwitchOn()) return
  working = true
  try {
    const updates = Object.entries(await agentCliUpdates()) as Array<[AgentId, AgentCliUpdate]>
    await eachSequential(updates, async ([id, update]) => {
      if (getSettings().autoUpdateAgents && failed.get(id) !== update.latest) await updateOne(id, update)
    })
  } catch {
    return
  } finally {
    working = false
  }
}

const windowsOpen = (): boolean =>
  appHasOpenWindow(
    BrowserWindow.getAllWindows().map((w) => ({
      destroyed: w.isDestroyed(),
      visible: !w.isDestroyed() && w.isVisible(),
      minimized: !w.isDestroyed() && w.isMinimized()
    }))
  )

const check = (): void => {
  if (windowsOpen()) void updateAgentClis()
}

export function watchAgentClis(): () => void {
  let on = getSettings().autoUpdateAgents
  const first = setTimeout(check, FIRST_MS)
  const timer = setInterval(check, CHECK_MS)
  const off = onSettingsChange((s) => {
    if (s.autoUpdateAgents && !on) check()
    on = s.autoUpdateAgents
  })
  return () => {
    clearTimeout(first)
    clearInterval(timer)
    off()
  }
}
