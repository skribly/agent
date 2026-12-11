/*
 * This service reads skills from the configured agent skills repository.
 * It reports available skills and installs them into projects for supported agents.
 * The install runs the repository's own agent-skills CLI in a worker thread of the running app (script-worker.ts), only
 * when the person asks for it, so it needs no Node.js install and no run-as-node. It is not offered through the headless
 * `--skribly-cli` mode: a script from the data folder must never be startable by the shipped binary on its own
 * (.docs/adr/0001-cli-without-run-as-node.md). Without that CLI the skill folders are copied.
 * The per-project panel (stacks, token cost, on or off, doctor problems, init, enable and disable) reads only what the CLI
 * and skills.json say, through skills-cli.ts; "Train for this project" opens a shell pane that runs `init` and an agent
 * pane that is handed the train-skills skill. The project profile (.skribly/project.json) is read and edited through
 * project-profile.ts and detected by the CLI's `project` command.
 */
import fs from 'node:fs'
import path from 'node:path'
import type {
  AgentId,
  ProjectSkillsState,
  SkillInfo,
  SkillsInitSummary,
  SkillsRepoState,
  SkillTarget,
  TerminalInfo
} from '@shared/types'
import { agentSkillsCli, skillsRepoDir } from './cli-shim'
import { runScriptWorker } from './script-worker'
import { run } from '../env'
import { git } from './git'
import { guard } from './network'
import { getProject } from './projects'
import { createTerminal, quote } from './pty'
import {
  detectProfile,
  initCommand,
  initProject,
  projectSkills,
  switchSkills,
  trainPrompt,
  type SkillsCli
} from './skills-cli'
import { linked, readProfileView, saveProfileEdit } from './project-profile'
import type { ProfileDetectResult, ProfileEdit, ProfileView } from '@shared/project-profile'
import { getSettings } from './settings'
import { eachSequential } from '../sequential'

export const repoDir = skillsRepoDir

const SHARED = (n: string) => `.agents/skills/${n}/SKILL.md`
const PROJECT_PATHS: Record<SkillTarget, Array<(name: string) => string>> = {
  claude: [(n) => `.claude/skills/${n}/SKILL.md`],
  codex: [SHARED],
  cursor: [SHARED, (n) => `.cursor/rules/${n}.mdc`],
  gemini: [SHARED, (n) => `.gemini/commands/${n}.toml`],
  opencode: [SHARED, (n) => `.opencode/commands/${n}.md`, (n) => `.opencode/command/${n}.md`],
  windsurf: [SHARED, (n) => `.windsurf/rules/${n}.md`, (n) => `.windsurf/workflows/${n}.md`],
  copilot: [SHARED, (n) => `.github/instructions/${n}.instructions.md`]
}

const installedFor = (projectPath: string, target: SkillTarget, name: string): boolean =>
  PROJECT_PATHS[target].some((p) => fs.existsSync(path.join(projectPath, p(name))))

function frontmatter(text: string): Record<string, string> {
  const m = /^---\n([\s\S]*?)\n---/.exec(text.replace(/\r\n/g, '\n'))
  const out: Record<string, string> = {}
  if (!m) return out
  for (const line of m[1].split('\n')) {
    const kv = /^(\w[\w-]*):\s*(.*)$/.exec(line)
    if (kv) out[kv[1]] = kv[2].replace(/^["']|["']$/g, '')
  }
  return out
}

interface ManifestSkill {
  name: string
  title?: string
  description?: string
  category?: string
  targets?: SkillInfo['targets']
  tags?: string[]
  path?: string
}

function readSkills(dir: string): SkillInfo[] {
  const manifestFile = path.join(dir, 'skills.json')
  if (fs.existsSync(manifestFile)) {
    try {
      const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8')) as { skills?: ManifestSkill[] }
      return (manifest.skills || []).map((s) => ({
        name: s.name,
        title: s.title || s.name,
        description: s.description || '',
        category: s.category || 'workflow',
        targets: s.targets || ['claude', 'codex', 'cursor'],
        tags: s.tags || [],
        path: s.path || `skills/${s.name}`,
        body: readBody(dir, s.path || `skills/${s.name}`),
        installed: {}
      }))
    } catch {}
  }
  const skillsDir = path.join(dir, 'skills')
  if (!fs.existsSync(skillsDir)) return []
  return fs
    .readdirSync(skillsDir)
    .filter((n) => fs.existsSync(path.join(skillsDir, n, 'SKILL.md')))
    .map((name) => {
      const fm = frontmatter(fs.readFileSync(path.join(skillsDir, name, 'SKILL.md'), 'utf8'))
      return {
        name,
        title: fm.name || name,
        description: fm.description || '',
        category: 'workflow',
        targets: ['claude', 'codex', 'cursor'] as SkillTarget[],
        tags: [],
        path: `skills/${name}`,
        body: readBody(dir, `skills/${name}`),
        installed: {}
      }
    })
}

function readBody(dir: string, rel: string): string | undefined {
  try {
    return fs
      .readFileSync(path.join(dir, rel, 'SKILL.md'), 'utf8')
      .replace(/^---[\s\S]*?---\n/, '')
      .slice(0, 6000)
  } catch {
    return undefined
  }
}

export async function skillsState(): Promise<SkillsRepoState> {
  const dir = repoDir()
  const url = getSettings().skillsRepoUrl
  if (!fs.existsSync(path.join(dir, '.git'))) return { path: dir, url, present: false, skills: [] }
  const commit = (await git(dir, ['log', '-1', '--format=%h %cI']).catch(() => '')).trim().split(' ')
  return { path: dir, url, present: true, commit: commit[0], updated: commit[1], skills: readSkills(dir) }
}

export async function skillsSync(): Promise<SkillsRepoState> {
  const dir = repoDir()
  const url = getSettings().skillsRepoUrl
  try {
    guard('skills-sync')
    if (fs.existsSync(path.join(dir, '.git'))) await git(dir, ['pull', '--ff-only'])
    else {
      const r = await run('git', ['clone', '--depth', '50', url, dir], { timeout: 120_000 })
      if (r.code !== 0) throw new Error(r.stderr.trim())
    }
  } catch (error) {
    const state = await skillsState()
    return { ...state, error: (error as Error).message }
  }
  return skillsState()
}

export async function skillsInstalled(projectId: string): Promise<SkillsRepoState> {
  const project = getProject(projectId)
  const state = await skillsState()
  for (const skill of state.skills) {
    for (const target of Object.keys(PROJECT_PATHS) as SkillTarget[]) {
      skill.installed[target] = installedFor(project.path, target, skill.name)
    }
  }
  return state
}

function copyFallback(projectPath: string, skill: SkillInfo, target: SkillTarget): string {
  const source = path.join(repoDir(), skill.path)
  const dest = path.join(projectPath, target === 'claude' ? PROJECT_PATHS.claude[0](skill.name) : SHARED(skill.name))
  fs.mkdirSync(path.dirname(dest), { recursive: true })
  fs.cpSync(source, path.dirname(dest), { recursive: true })
  return dest
}

export async function skillsInstall(opts: {
  projectId: string
  skills: string[]
  targets: SkillTarget[]
}): Promise<string[]> {
  const project = getProject(opts.projectId)
  const state = await skillsState()
  if (!state.present) throw new Error('Najpierw pobierz repozytorium skilli (przycisk „Synchronizuj”).')
  const log: string[] = []
  const cli = agentSkillsCli()
  if (cli) {
    await eachSequential(opts.targets, async (target) => {
      const args = [
        'install',
        '--target',
        target,
        '--scope',
        'project',
        '--project',
        project.path,
        '--skills',
        opts.skills.join(','),
        '--copy'
      ]
      const r = await runScriptWorker(cli, args, 60_000)
      log.push(
        `${target}: ${(r.code === 0 ? r.stdout : r.stderr).trim().split('\n').slice(-3).join(' · ') || 'gotowe'}`
      )
    })
    const after = await skillsInstalled(project.id)
    for (const skill of after.skills.filter((s) => opts.skills.includes(s.name))) {
      for (const target of opts.targets)
        if (!skill.installed[target]) log.push(`${target}/${skill.name}: ${copyFallback(project.path, skill, target)}`)
    }
  } else {
    for (const skill of state.skills.filter((s) => opts.skills.includes(s.name))) {
      for (const target of opts.targets)
        log.push(`${target}/${skill.name} → ${path.relative(project.path, copyFallback(project.path, skill, target))}`)
    }
  }
  return log
}

export async function skillsAdapt(opts: {
  projectId: string
  agent: AgentId
  skills: string[]
}): Promise<TerminalInfo> {
  const project = getProject(opts.projectId)
  const prompt = [
    `Dopasuj skille ${opts.skills.join(', ')} zainstalowane w tym projekcie (.claude/skills, .agents/skills, .cursor/rules) do jego konwencji.`,
    'Przeczytaj tylko to, co potrzebne: package.json/composer.json/pyproject, README, ostatnie 30 commitów (git log --oneline), konfigurację lintera i testów.',
    'Uzupełnij w skillach części zależne od projektu: polecenia sprawdzeń, gałąź bazową, wzór gałęzi i commita, adres dev. Ogólnych procedur nie zmieniaj.',
    'Zapisz też .tasks/workflow.md z tymi konwencjami. Na końcu wypisz listę zmian w punktach. Bez commita.'
  ].join(' ')
  return createTerminal({
    kind: opts.agent,
    cwd: project.path,
    projectId: project.id,
    title: `Dopasowanie skilli · ${opts.agent}`,
    prompt
  })
}

const skillsCli = (): SkillsCli => ({ cli: agentSkillsCli(), repo: repoDir() })

export async function skillsProject(projectId: string): Promise<ProjectSkillsState> {
  const project = getProject(projectId)
  try {
    return await projectSkills(skillsCli(), project.path)
  } catch (error) {
    return { root: project.path, tags: [], skills: [], issues: [], cli: false, error: (error as Error).message }
  }
}

export function skillsProfile(projectId: string): ProfileView {
  return readProfileView(getProject(projectId).path)
}

export function skillsProfileSave(projectId: string, edit: ProfileEdit): ProfileView {
  return saveProfileEdit(getProject(projectId).path, edit)
}

export async function skillsProfileDetect(projectId: string): Promise<ProfileDetectResult> {
  const root = getProject(projectId).path
  if (linked(root)) return { view: readProfileView(root), written: false, changed: [], kept: [], skipped: 0 }
  const result = await detectProfile(skillsCli(), root)
  return { ...result, view: readProfileView(root) }
}

export async function skillsInit(projectId: string): Promise<SkillsInitSummary> {
  return initProject(skillsCli(), getProject(projectId).path)
}

export async function skillsSwitch(opts: {
  projectId: string
  action: 'enable' | 'disable'
  skills: string[]
}): Promise<string[]> {
  return switchSkills(skillsCli(), getProject(opts.projectId).path, opts.action, opts.skills)
}

export async function skillsTrain(opts: { projectId: string; agent: AgentId }): Promise<TerminalInfo> {
  const project = getProject(opts.projectId)
  const cli = agentSkillsCli()
  if (!cli) throw new Error('W repozytorium skilli brakuje polecenia agent-skills. Zsynchronizuj repozytorium.')
  await createTerminal({
    kind: 'shell',
    cwd: project.path,
    projectId: project.id,
    title: 'agent-skills init',
    command: initCommand(cli, project.path).map(quote).join(' ')
  })
  return createTerminal({
    kind: opts.agent,
    cwd: project.path,
    projectId: project.id,
    title: `train-skills · ${opts.agent}`,
    prompt: trainPrompt(cli)
  })
}
