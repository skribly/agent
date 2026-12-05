/*
 * A fake agent-skills CLI for the tests of the Skills view: it answers the commands the Agent calls with fixed JSON shaped
 * like the real CLI's output (`project list --json`, `doctor --json`, `init --json`, `project enable|disable`).
 * Its only state is the fixture workspace itself: `.skribly/agent-skills.json` holds the switches and
 * `.agents/skills/<name>/SKILL.md` marks a skill as installed, so the unit tests and the end-to-end spec see the same
 * files the real CLI writes. It never reads the home folder and never touches the network.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(repo, 'skills.json'), 'utf8'))
const argv = process.argv.slice(2)
const flag = (name) => {
  const i = argv.indexOf(name)
  return i === -1 ? undefined : argv[i + 1]
}
const words = argv.filter((a, i) => !a.startsWith('--') && !(i > 0 && argv[i - 1] === '--project'))
const root = path.resolve(flag('--project') || process.cwd())
const settingsFile = path.join(root, '.skribly', 'agent-skills.json')

const readSettings = () => {
  try {
    const s = JSON.parse(fs.readFileSync(settingsFile, 'utf8'))
    return { enabled: s.enabled || [], disabled: s.disabled || [] }
  } catch {
    return { enabled: [], disabled: [] }
  }
}
const writeSettings = (s) => {
  fs.mkdirSync(path.dirname(settingsFile), { recursive: true })
  fs.writeFileSync(settingsFile, `${JSON.stringify({ enabled: s.enabled, disabled: s.disabled }, null, 2)}\n`)
}
const tags = fs.existsSync(path.join(root, 'package.json')) ? ['node'] : []
const fits = (s) => !s.stacks.length || s.stacks.some((t) => tags.includes(t))
const skillDir = (name) => path.join(root, '.agents', 'skills', name)
const installed = (name) => fs.existsSync(path.join(skillDir(name), 'SKILL.md'))
const installSkill = (name) => {
  fs.mkdirSync(skillDir(name), { recursive: true })
  fs.copyFileSync(path.join(repo, 'skills', name, 'SKILL.md'), path.join(skillDir(name), 'SKILL.md'))
}
const out = (data) => process.stdout.write(`${typeof data === 'string' ? data : JSON.stringify(data, null, 2)}\n`)

function list() {
  const s = readSettings()
  return {
    root,
    tags,
    rows: manifest.skills.map((k) => ({
      name: k.name,
      stacks: k.stacks,
      fits: fits(k),
      installed: installed(k.name),
      state: s.disabled.includes(k.name)
        ? 'disabled'
        : s.enabled.includes(k.name)
          ? 'enabled'
          : fits(k)
            ? 'fits'
            : 'left out'
    }))
  }
}

function main() {
  const [command, sub] = words
  if (command === 'project' && sub === 'list') return (out(list()), 0)
  if (command === 'doctor') {
    const issues = fs.existsSync(settingsFile)
      ? []
      : [{ problem: 'no skill is installed for this project', fix: 'run agent-skills init --project .' }]
    out({ project: root, problems: issues.map((i) => `${i.problem}. Fix: ${i.fix}`), issues })
    return issues.length ? 1 : 0
  }
  if (command === 'init') {
    const s = readSettings()
    const chosen = manifest.skills.filter(
      (k) => (fits(k) || s.enabled.includes(k.name)) && !s.disabled.includes(k.name)
    )
    for (const k of chosen) installSkill(k.name)
    writeSettings(s)
    out({
      root,
      dryRun: false,
      tags,
      targets: ['claude', 'codex'],
      skills: chosen.map((k) => k.name),
      leftOut: manifest.skills
        .filter((k) => !chosen.includes(k))
        .map((k) => ({ name: k.name, why: `needs ${k.stacks[0]}` })),
      changed: chosen.length
    })
    return 0
  }
  if (command === 'project' && (sub === 'enable' || sub === 'disable')) {
    const names = (words[2] || '').split(',').filter(Boolean)
    const unknown = names.filter((n) => !manifest.skills.some((k) => k.name === n))
    if (!names.length || unknown.length) {
      process.stderr.write(`unknown skill: ${unknown.join(', ') || '(none)'}\n`)
      return 2
    }
    const s = readSettings()
    for (const n of names) {
      if (sub === 'disable') {
        fs.rmSync(skillDir(n), { recursive: true, force: true })
        s.disabled = [...new Set([...s.disabled, n])]
        s.enabled = s.enabled.filter((x) => x !== n)
      } else {
        installSkill(n)
        s.disabled = s.disabled.filter((x) => x !== n)
        if (!fits(manifest.skills.find((k) => k.name === n))) s.enabled = [...new Set([...s.enabled, n])]
      }
    }
    writeSettings(s)
    out([`updated .skribly/agent-skills.json`, `${names.join(', ')} ${sub}d for ${root}`].join('\n'))
    return 0
  }
  process.stderr.write(`unknown command "${argv.join(' ')}"\n`)
  return 2
}

process.exit(main())
