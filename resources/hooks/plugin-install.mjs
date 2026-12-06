/*
 * A package install of a plugin build, run by the app itself and never inside the plugin sandbox, which is always
 * offline (.docs/adr/0005-extension-runtime-and-review.md). It runs only when the person allowed installs for the
 * build and approved the command, and it never runs plugin code: checkInstall first refuses anything but npm and
 * anything that could fetch from elsewhere than the npm registry or run a script (a dependency, override or resolution
 * spec that is not a plain semver range, so no git, http(s), file, link, workspace, npm alias or tarball spec; a
 * `workspaces` field; a package manager config file; a lockfile entry that is linked or resolved outside the
 * registry; a package argument that is not a name with an optional plain range). runInstall then starts npm with
 * every option of the request dropped, the subcommand and the checked package names kept, `--registry` set to the npm
 * registry and `--ignore-scripts` last, in an allowlisted environment with `npm_config_ignore_scripts=true`, its own
 * empty user and global config and a fresh cache folder. Afterwards a link under node_modules that points outside the
 * plugin folder removes node_modules and fails the install. Time limit and process-group kill come from
 * plugin-sandbox.mjs. Plain JavaScript with Node built-ins only, used by the build's runner (plugin-sandbox-run.mjs).
 */
import fs from 'node:fs'
import path from 'node:path'
import { INSTALL_TIMEOUT_MS, makeRunFolder, resolveCommand, runPlan, sandboxEnv } from './plugin-sandbox.mjs'

export const REGISTRY = 'https://registry.npmjs.org/'
export const INSTALL_SUBCOMMANDS = ['install', 'i', 'ci', 'add']

const DEP_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']
const OVERRIDE_FIELDS = ['overrides', 'resolutions']
const CONFIG_FILES = ['.npmrc', '.yarnrc', '.yarnrc.yml', '.pnpmfile.cjs', 'bunfig.toml']
const LOCKFILES = ['package-lock.json', 'npm-shrinkwrap.json']
const NAME = /^(?:@[a-z0-9][a-z0-9._~-]*\/)?[a-z0-9][a-z0-9._~-]*$/
const PART = '(?:0|[1-9]\\d*|[xX*])'
const IDS = '[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*'
const COMPARATOR = new RegExp(`^(?:[<>]=?|=|\\^|~>?)?v?${PART}(?:\\.${PART}){0,2}(?:-${IDS})?(?:\\+${IDS})?$`)

export function isPlainRange(spec) {
  if (typeof spec !== 'string' || spec.length > 256) return false
  const text = spec.trim()
  if (text === '' || text === '*') return true
  return text.split('||').every((set) => {
    const part = set.trim()
    const hyphen = /^(\S+)\s+-\s+(\S+)$/.exec(part)
    const words = hyphen ? [hyphen[1], hyphen[2]] : part.split(/\s+/)
    return part !== '' && words.every((w) => COMPARATOR.test(w))
  })
}

export function parsePackageArg(arg) {
  const text = String(arg)
  const at = text.indexOf('@', text.startsWith('@') ? 1 : 0)
  const name = at === -1 ? text : text.slice(0, at)
  const range = at === -1 ? '' : text.slice(at + 1)
  return NAME.test(name) && isPlainRange(range) ? { name, range } : undefined
}

const readJson = (file) => {
  if (!fs.existsSync(file)) return { missing: true }
  try {
    return { value: JSON.parse(fs.readFileSync(file, 'utf8')) }
  } catch {
    return { broken: true }
  }
}

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value)

function checkOverrides(field, value, at, problems) {
  if (typeof value === 'string') {
    if (!isPlainRange(value)) problems.push(`${field} ${at}: "${value}" is not a plain version range from the registry`)
    return
  }
  if (!isObject(value)) {
    problems.push(`${field} ${at}: only version ranges are allowed`)
    return
  }
  for (const [key, inner] of Object.entries(value)) {
    if (key !== '.' && !parsePackageArg(key)) problems.push(`${field} ${at}${key}: not a package name`)
    checkOverrides(field, inner, `${at}${key} > `, problems)
  }
}

function checkLock(file, lock, problems) {
  const name = path.basename(file)
  const visit = (entries, where) => {
    if (!isObject(entries)) return
    for (const [key, entry] of Object.entries(entries)) {
      if (!isObject(entry) || (where === 'packages' && key === '')) continue
      if (where === 'packages' && !/^(?:node_modules\/|.*\/node_modules\/)/.test(key))
        problems.push(`${name} ${key}: a package outside node_modules is refused`)
      if (entry.link === true) problems.push(`${name} ${key}: a linked package is refused`)
      if (typeof entry.resolved === 'string' && !entry.resolved.startsWith(REGISTRY))
        problems.push(`${name} ${key}: resolved outside the npm registry (${entry.resolved})`)
      if (typeof entry.version === 'string' && /[:/]/.test(entry.version))
        problems.push(`${name} ${key}: version "${entry.version}" is not from the registry`)
      if (isObject(entry.dependencies) && where === 'dependencies') visit(entry.dependencies, 'dependencies')
    }
  }
  visit(lock.packages, 'packages')
  visit(lock.dependencies, 'dependencies')
}

export function checkInstall({ folder, program, args }) {
  const problems = []
  const tool = path.basename(String(program)).replace(/\.(?:exe|cmd)$/i, '')
  if (tool !== 'npm') problems.push(`only npm installs are run (not ${tool})`)
  const sub = args.find((w) => !String(w).startsWith('-'))
  if (!INSTALL_SUBCOMMANDS.includes(sub ?? '')) problems.push(`"${sub ?? ''}" is not an install`)
  const packages = args.filter((w) => !String(w).startsWith('-')).slice(1)
  for (const arg of packages)
    if (!parsePackageArg(arg)) problems.push(`"${arg}" is not a package name with a plain version range`)
  for (const file of CONFIG_FILES)
    if (fs.existsSync(path.join(folder, file))) problems.push(`${file}: package manager configuration is refused`)
  const pkg = readJson(path.join(folder, 'package.json'))
  if (pkg.broken) problems.push('package.json could not be read')
  const manifest = isObject(pkg.value) ? pkg.value : {}
  for (const field of DEP_FIELDS) {
    const deps = manifest[field]
    if (deps === undefined) continue
    if (!isObject(deps)) {
      problems.push(`${field}: not a list of packages`)
      continue
    }
    for (const [name, spec] of Object.entries(deps)) {
      if (!NAME.test(name)) problems.push(`${field} ${name}: not a package name`)
      if (!isPlainRange(spec))
        problems.push(`${field} ${name}: "${spec}" is not a plain version range from the registry`)
    }
  }
  for (const field of OVERRIDE_FIELDS)
    if (manifest[field] !== undefined) checkOverrides(field, manifest[field], '', problems)
  if (isObject(manifest.pnpm) && manifest.pnpm.overrides !== undefined)
    checkOverrides('pnpm.overrides', manifest.pnpm.overrides, '', problems)
  if (manifest.workspaces !== undefined) problems.push('workspaces are refused')
  for (const file of LOCKFILES) {
    const lock = readJson(path.join(folder, file))
    if (lock.broken) problems.push(`${file} could not be read`)
    else if (isObject(lock.value)) checkLock(file, lock.value, problems)
  }
  return problems
}

export function installArgs(args, registry = REGISTRY) {
  const words = args.filter((w) => !String(w).startsWith('-'))
  return [...words, `--registry=${registry}`, '--ignore-scripts']
}

export function installEnv({ temp, nodeDir, platform = process.platform, source = process.env, registry = REGISTRY }) {
  return {
    ...sandboxEnv({ temp, nodeDir, platform, source }),
    npm_config_ignore_scripts: 'true',
    npm_config_registry: registry,
    npm_config_globalconfig: path.join(temp, 'global-npmrc'),
    npm_config_userconfig: path.join(temp, 'npmrc')
  }
}

export function linksOutside(folder) {
  const root = fs.realpathSync.native(folder)
  const found = []
  const queue = [path.join(folder, 'node_modules')]
  while (queue.length) {
    const dir = queue.pop()
    let entries = []
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const entry of entries) {
      const at = path.join(dir, entry.name)
      if (entry.isSymbolicLink()) {
        let target = ''
        try {
          target = fs.realpathSync.native(at)
        } catch {
          target = path.resolve(dir, fs.readlinkSync(at))
        }
        if (target !== root && !target.startsWith(root + path.sep)) found.push(path.relative(folder, at))
      } else if (entry.isDirectory()) queue.push(at)
    }
  }
  return found
}

export async function runInstall({
  folder,
  program,
  args,
  env = process.env,
  platform = process.platform,
  node,
  registry = REGISTRY,
  timeoutMs = INSTALL_TIMEOUT_MS,
  stdio = 'pipe',
  onChild
}) {
  const problems = checkInstall({ folder, program, args })
  if (problems.length)
    return { code: 126, stdout: '', stderr: `the install is refused:\n- ${problems.join('\n- ')}`, timedOut: false }
  const temp = makeRunFolder()
  try {
    fs.writeFileSync(path.join(temp, 'npmrc'), '')
    fs.writeFileSync(path.join(temp, 'global-npmrc'), '')
    const command = resolveCommand('npm', installArgs(args, registry), { node, platform, env })
    const plan = {
      file: command.argv[0],
      args: command.argv.slice(1),
      env: installEnv({ temp, nodeDir: path.dirname(command.node), platform, source: env, registry }),
      cwd: folder
    }
    const result = await runPlan(plan, { timeoutMs, stdio, platform, onChild })
    const outside = linksOutside(folder)
    if (outside.length) {
      fs.rmSync(path.join(folder, 'node_modules'), { recursive: true, force: true })
      return {
        ...result,
        code: 1,
        stderr: `${result.stderr}\nnode_modules was removed: links point outside the plugin folder (${outside.join(', ')})`
      }
    }
    return result
  } catch (error) {
    return { code: 126, stdout: '', stderr: error instanceof Error ? error.message : String(error), timedOut: false }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}
