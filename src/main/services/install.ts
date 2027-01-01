/*
 * Plans and executes installation of tools required by coding agents.
 * It detects available commands, emits progress events, and reports installation results to the UI.
 * An id of the form update:<agent> runs that agent's own update command in the same kind of hidden terminal.
 * An id of the form acp:<agent> installs that agent of the ACP Registry with the package install command the registry
 * loader built from its validated package name (npm install -g or uv tool install), taken from the list the Settings
 * page was served without fetching the registry again; the renderer sends the id and the command its confirmation
 * showed, and the install is refused unless that command is the one the main process resolves.
 * When the command ends, PATH is read again, because the installer may have added a folder to it. An agent that still
 * cannot be found then counts as not installed, whatever the exit code says. After an install that worked, the end event
 * names the sign-in of the agent as the next step, unless the person is signed in already. Claude Code is installed with
 * its own installer when there is no npm, so it needs nothing else.
 */
import os from 'node:os'
import type { AgentId, InstallPlan, InstallStart } from '@shared/types'
import { updateCommandOf } from '@shared/cli-update'
import { emit } from '../bus'
import { refreshPath, which } from '../env'
import { acpListedAgent } from './acp/registry'
import { AGENT_LOGIN, olderLogin, signedIn } from './agent-login'
import { AGENTS, installCommandOf, resolveAgent } from './agents'
import { clearCliUpdateCache } from './cli-update'
import { guard } from './network'
import { createTerminal, outputMark, outputSince, quote, writeTerminal } from './pty'

type Prereq = NonNullable<InstallPlan['requires']>

const mac = process.platform === 'darwin'
const win = process.platform === 'win32'

interface Login {
  name: string
  command: string
  requires?: string
  stays?: boolean
}

const agentLogins = Object.fromEntries(
  AGENTS.flatMap((a) => {
    const login = AGENT_LOGIN[a.id]
    if (!login) return []
    return [
      [`login:${a.id}`, { name: `Logowanie: ${a.name}`, command: login.command, requires: a.id, stays: login.stays }]
    ]
  })
)

const LOGIN: Record<string, Login> = {
  ...agentLogins,
  'login:gh': {
    name: 'Logowanie do GitHuba (gh)',
    command: 'gh auth login --web --git-protocol https --hostname github.com',
    requires: 'gh'
  },
  'login:glab': { name: 'Logowanie do GitLaba (glab)', command: 'glab auth login', requires: 'glab' }
}

const CLAUDE_NATIVE = win ? 'irm https://claude.ai/install.ps1 | iex' : 'curl -fsSL https://claude.ai/install.sh | bash'

const BREW_INSTALL = '/bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"'

function needs(command: string): Prereq | undefined {
  if (/^npm\b|^npx\b/.test(command)) return 'node'
  if (/^python3?\b|^pip3?\b/.test(command)) return 'python'
  if (/^brew\b/.test(command)) return 'brew'
  return undefined
}

const present = (p: Prereq): boolean => {
  if (p === 'node') return Boolean(which('npm'))
  if (p === 'python') return Boolean(which('python3') || which('python'))
  return Boolean(which('brew'))
}

const loginOf = (id: string) => (Object.hasOwn(LOGIN, id) ? LOGIN[id] : undefined)

export function installPlan(id: string): InstallPlan {
  if (typeof id !== 'string') throw new Error('Nieznane narzędzie.')
  const login = loginOf(id)
  if (login)
    return { id, name: login.name, command: login.command, interactive: true, ...(login.stays ? { stays: true } : {}) }
  if (id.startsWith('update:')) {
    const agent = AGENTS.find((a) => a.id === (id.slice(7) as AgentId))
    if (!agent) throw new Error(`Nie wiem, jak zaktualizować „${id.slice(7)}”.`)
    const command = updateCommandOf(agent.install, agent.command)
    return {
      id,
      name: `Aktualizacja ${agent.name}`,
      command,
      requires: needs(command),
      interactive: false,
      url: agent.docs
    }
  }
  const agent = AGENTS.find((a) => a.id === (id as AgentId))
  if (agent) {
    let command = installCommandOf(agent)
    if (agent.id === 'claude' && !present('node')) command = CLAUDE_NATIVE
    else if (win && /\|\s*(ba)?sh\b/.test(command)) return { id, name: agent.name, url: agent.docs, interactive: false }
    if (win) command = command.replace(/^(.+?) && (.+)$/, '$1; if ($?) { $2 }')
    if (/^python\b/.test(command) && !which('python') && which('python3'))
      command = command.replace(/^python\b/, 'python3')
    return { id, name: agent.name, command, requires: needs(command), interactive: false, url: agent.docs }
  }
  switch (id) {
    case 'node':
      if (mac)
        return {
          id,
          name: 'Node.js',
          command: 'brew install node',
          requires: 'brew',
          interactive: false,
          url: 'https://nodejs.org/en/download'
        }
      if (win)
        return {
          id,
          name: 'Node.js',
          command: 'winget install -e --id OpenJS.NodeJS.LTS --accept-source-agreements --accept-package-agreements',
          interactive: false,
          url: 'https://nodejs.org/en/download'
        }
      return { id, name: 'Node.js', url: 'https://nodejs.org/en/download/package-manager', interactive: false }
    case 'python':
      if (mac)
        return {
          id,
          name: 'Python',
          command: 'brew install python',
          requires: 'brew',
          interactive: false,
          url: 'https://www.python.org/downloads/'
        }
      if (win)
        return {
          id,
          name: 'Python',
          command: 'winget install -e --id Python.Python.3.12 --accept-source-agreements --accept-package-agreements',
          interactive: false
        }
      return { id, name: 'Python', url: 'https://www.python.org/downloads/', interactive: false }
    case 'brew':
      return mac
        ? { id, name: 'Homebrew', command: BREW_INSTALL, interactive: true, url: 'https://brew.sh' }
        : { id, name: 'Homebrew', url: 'https://brew.sh', interactive: false }
    case 'gh':
      if (mac)
        return {
          id,
          name: 'GitHub CLI',
          command: 'brew install gh',
          requires: 'brew',
          interactive: false,
          url: 'https://cli.github.com'
        }
      if (win)
        return {
          id,
          name: 'GitHub CLI',
          command: 'winget install -e --id GitHub.cli --accept-source-agreements --accept-package-agreements',
          interactive: false,
          url: 'https://cli.github.com'
        }
      return {
        id,
        name: 'GitHub CLI',
        url: 'https://github.com/cli/cli/blob/trunk/docs/install_linux.md',
        interactive: false
      }
    case 'glab':
      if (mac)
        return {
          id,
          name: 'GitLab CLI',
          command: 'brew install glab',
          requires: 'brew',
          interactive: false,
          url: 'https://gitlab.com/gitlab-org/cli'
        }
      if (win)
        return {
          id,
          name: 'GitLab CLI',
          command: 'winget install -e --id GLab.GLab --accept-source-agreements --accept-package-agreements',
          interactive: false,
          url: 'https://gitlab.com/gitlab-org/cli'
        }
      return { id, name: 'GitLab CLI', url: 'https://gitlab.com/gitlab-org/cli#installation', interactive: false }
    case 'docker':
      if (mac)
        return {
          id,
          name: 'Docker Desktop',
          command: 'brew install --cask docker',
          requires: 'brew',
          interactive: true,
          url: 'https://www.docker.com/products/docker-desktop/'
        }
      if (win)
        return {
          id,
          name: 'Docker Desktop',
          command: 'winget install -e --id Docker.DockerDesktop --accept-source-agreements --accept-package-agreements',
          interactive: true,
          url: 'https://www.docker.com/products/docker-desktop/'
        }
      return { id, name: 'Docker', url: 'https://docs.docker.com/engine/install/', interactive: false }
    case 'git':
      if (mac)
        return {
          id,
          name: 'Git',
          command: 'xcode-select --install',
          interactive: true,
          url: 'https://git-scm.com/downloads'
        }
      if (win)
        return {
          id,
          name: 'Git',
          command: 'winget install -e --id Git.Git --accept-source-agreements --accept-package-agreements',
          interactive: false
        }
      return { id, name: 'Git', url: 'https://git-scm.com/download/linux', interactive: false }
  }
  throw new Error(`Nie wiem, jak zainstalować „${id}”.`)
}

const MARK = '__SKRIBLY_INSTALL_'
const MARK_RE = /__SKRIBLY_INSTALL_(\d+)__/

export const ACP_INSTALL_PREFIX = 'acp:'

export function acpInstallPlan(id: string, confirmed?: string): InstallPlan {
  const agentId = id.slice(ACP_INSTALL_PREFIX.length)
  const agent = acpListedAgent(agentId)
  if (!agent?.installCommand) throw new Error(`Nie wiem, jak zainstalować „${agentId}”.`)
  const command = agent.installCommand
  if (confirmed !== command)
    throw new Error(`Polecenie instalacji „${agent.name}” różni się od potwierdzonego. Otwórz listę ponownie.`)
  return {
    id,
    name: agent.name,
    command,
    ...(command.startsWith('npm ') ? { requires: 'node' as const } : {}),
    interactive: false,
    ...(agent.repository ? { url: agent.repository } : {})
  }
}

const byPath = (command: string, agent: (typeof AGENTS)[number]): string => {
  const program = quote(resolveAgent(agent.id) ?? agent.command)
  return `${win ? '& ' : ''}${program}${command.slice(agent.command.length)}`
}

export async function currentPlan(id: string): Promise<InstallPlan> {
  const plan = installPlan(id)
  const agent = id.startsWith('login:') && AGENTS.find((a) => `login:${a.id}` === id)
  const older = agent && (await olderLogin(agent.id))
  return older ? { ...plan, command: older, stays: true } : plan
}

export async function installTool(id: string, confirmed?: string): Promise<InstallStart> {
  if (typeof id !== 'string') throw new Error('Nieznane narzędzie.')
  const plan = id.startsWith(ACP_INSTALL_PREFIX) ? acpInstallPlan(id, confirmed) : await currentPlan(id)
  if (!plan.command) return { kind: 'url', plan }
  guard('tool-install')
  if (plan.requires && !present(plan.requires)) return { kind: 'needs', plan, prerequisite: plan.requires }
  const login = loginOf(id)
  const needed = login?.requires
  const agent = AGENTS.find((a) => a.id === needed)
  if (needed && !(agent ? resolveAgent(agent.id) : which(needed))) return { kind: 'needs', plan, prerequisite: needed }
  const command = agent && !which(agent.command) ? byPath(plan.command, agent) : plan.command
  const term = await createTerminal({ kind: 'shell', cwd: os.homedir(), title: plan.name, hidden: true })
  const tail = win ? `; echo "${MARK}$([int](-not $?))__"` : `; echo "${MARK}$?__"`
  setTimeout(() => {
    try {
      writeTerminal(term.id, `${command}${tail}\r`)
    } catch {}
  }, 600)
  watch(id, term.id, plan.stays)
  return { kind: 'terminal', plan, terminalId: term.id }
}

async function finish(id: string, terminalId: string, code: number, stays?: boolean): Promise<void> {
  await refreshPath().catch(() => undefined)
  if (id.startsWith('update:') && code === 0) clearCliUpdateCache()
  const agent = AGENTS.find((a) => a.id === id)
  const missing = code === 0 && agent !== undefined && !resolveAgent(agent.id)
  const ok = (code === 0 || stays === true) && !missing
  const next = ok && agent && loginOf(`login:${id}`) && !(await signedIn(agent.id)) ? `login:${id}` : undefined
  emit('install:done', { id, terminalId, ok, code, ...(missing ? { missing } : {}), ...(next ? { next } : {}) })
}

function watch(id: string, terminalId: string, stays?: boolean): void {
  let mark = 0
  let carry = ''
  const started = Date.now()
  const timer = setInterval(() => {
    let text = ''
    try {
      text = carry + outputSince(terminalId, mark)
      mark = outputMark(terminalId)
    } catch {
      clearInterval(timer)
      emit('install:done', { id, terminalId, ok: false, code: -1 })
      return
    }
    const m = MARK_RE.exec(text)
    if (m) {
      clearInterval(timer)
      void finish(id, terminalId, Number(m[1]), stays)
      return
    }
    carry = text.slice(-64)
    if (Date.now() - started > 60 * 60_000) clearInterval(timer)
  }, 800)
}
