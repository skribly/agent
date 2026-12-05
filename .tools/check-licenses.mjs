/*
 * check-licenses.mjs: reads package-lock.json and the package.json of each installed package
 * and fails on any package whose licence is outside the allowlist of the licence
 * rule in .docs/plan/rules.md (MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC,
 * 0BSD, CC0-1.0, Unlicense, MPL-2.0, OFL-1.1, BlueOak-1.0.0). SPDX expressions are evaluated:
 * "A OR B" passes when one side is allowed, "A AND B" when both are. The old forms
 * of the licence field (an array, {"type"}, a "licenses" list) are read as a choice
 * between the named licences, and the old spelling Apache2 as Apache-2.0. Reviewed
 * exceptions go into .tools/licenses.json: {"allow":[{"name","version"?,"reason"}]};
 * a name may end in * to cover a family of packages (@img/sharp-libvips-*), but never
 * be * alone. The ecosystem's own packages need no entry: a package of the @skribly/ scope
 * whose lock entry is resolved from a tarball under the repository's own vendor/ folder
 * (file:vendor/<name>.tgz) passes; the same name from a registry or any other place does not.
 * Usage: node .tools/check-licenses.mjs [dir] [--prod] [--help]
 * Zero dependencies, Node 26.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ALLOWED = new Set([
  'mit',
  'apache-2.0',
  'bsd-2-clause',
  'bsd-3-clause',
  'isc',
  '0bsd',
  'cc0-1.0',
  'unlicense',
  'mpl-2.0',
  'ofl-1.1',
  'blueoak-1.0.0'
])
const ALIASES = new Map([['apache2', 'apache-2.0']])

const HELP = `check-licenses.mjs: fail on a dependency licence outside the allowlist.

Usage: node .tools/check-licenses.mjs [dir] [--prod]

  dir     the project folder (default: the current folder)
  --prod  check only packages the lock file does not mark as dev
  --help  print this text

Allowlist: MIT, Apache-2.0, BSD-2-Clause, BSD-3-Clause, ISC, 0BSD, CC0-1.0, Unlicense,
MPL-2.0, OFL-1.1, BlueOak-1.0.0 (rules.md, licence rule). The old forms of the licence field
(an array, {"type": ...}, a "licenses" list) count as a choice between the named licences;
Apache2 counts as Apache-2.0. A package of the @skribly/ scope installed from a tarball
under vendor/ (the ecosystem's own, UNLICENSED on purpose) passes; from a registry it does not. Reviewed exceptions: .tools/licenses.json; a name there may
end in * to cover a family of packages (@img/sharp-libvips-*); * alone is refused.
Exit code 0 when all packages pass, 1 when one does not, 2 on a usage error.
`

const out = (text) => process.stdout.write(`${text}\n`)
const err = (text) => process.stderr.write(`${text}\n`)

function tokenize(expression) {
  return expression.match(/\(|\)|[^\s()]+/g) ?? []
}

function evaluate(expression) {
  const tokens = tokenize(expression)
  let at = 0
  const parseAtom = () => {
    const token = tokens[at]
    if (token === undefined) return false
    at += 1
    if (token === '(') {
      const value = parseOr()
      if (tokens[at] === ')') at += 1
      return value
    }
    let id = token.toLowerCase()
    if (id.endsWith('+')) id = id.slice(0, -1)
    if (tokens[at]?.toUpperCase() === 'WITH') at += 2
    return ALLOWED.has(ALIASES.get(id) ?? id)
  }
  const parseAnd = () => {
    let value = parseAtom()
    while (tokens[at]?.toUpperCase() === 'AND') {
      at += 1
      const right = parseAtom()
      value = value && right
    }
    return value
  }
  function parseOr() {
    let value = parseAnd()
    while (tokens[at]?.toUpperCase() === 'OR') {
      at += 1
      const right = parseAnd()
      value = value || right
    }
    return value
  }
  const result = parseOr()
  return result && at >= tokens.length
}

function namesOf(list) {
  return list
    .map((entry) => (typeof entry === 'string' ? entry : entry?.type))
    .filter((name) => typeof name === 'string' && name.trim() !== '')
    .map((name) => name.trim())
}

function licenseOf(manifest) {
  if (!manifest) return ''
  const { license, licenses } = manifest
  if (typeof license === 'string') return license.trim()
  if (Array.isArray(license)) {
    const found = namesOf(license)
    if (found.length > 0) return found.join(' OR ')
  }
  if (license && typeof license.type === 'string') return license.type.trim()
  if (Array.isArray(licenses)) {
    const found = namesOf(licenses)
    if (found.length > 0) return found.join(' OR ')
  }
  return ''
}

const VENDOR_TARBALL = /^(?:file:)?(?:\.\/)?vendor\/[^/\\]+\.(?:tgz|tar\.gz)$/

function isOwnVendored(name, resolved) {
  return name.startsWith('@skribly/') && typeof resolved === 'string' && VENDOR_TARBALL.test(resolved)
}

function matchesException(entry, name, version) {
  const family = entry.name.endsWith('*')
  const named = family ? name.startsWith(entry.name.slice(0, -1)) : entry.name === name
  return named && (entry.version === undefined || entry.version === version)
}

function badException(entry) {
  const name = entry?.name
  if (typeof name !== 'string' || name === '') return 'an exception needs a name'
  if (name.replace(/\*$/, '') === '') return `the exception name '${name}' would cover every package`
  if (name.slice(0, -1).includes('*')) return `the exception name '${name}' may use * only at its end`
  return ''
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function installedPackages(modules) {
  const found = []
  if (!existsSync(modules)) return found
  for (const entry of readdirSync(modules, { withFileTypes: true })) {
    if (!entry.isDirectory() && !entry.isSymbolicLink()) continue
    if (entry.name.startsWith('.')) continue
    if (entry.name.startsWith('@')) {
      for (const scoped of readdirSync(join(modules, entry.name), { withFileTypes: true })) {
        found.push({ name: `${entry.name}/${scoped.name}`, dir: join(modules, entry.name, scoped.name), dev: false })
      }
    } else found.push({ name: entry.name, dir: join(modules, entry.name), dev: false })
  }
  return found
}

function collect(dir) {
  const lock = readJson(join(dir, 'package-lock.json'))
  const packages = []
  if (lock?.packages) {
    for (const [key, entry] of Object.entries(lock.packages)) {
      if (key === '' || entry.link) continue
      const at = key.lastIndexOf('node_modules/')
      if (at === -1) continue
      packages.push({
        name: entry.name ?? key.slice(at + 'node_modules/'.length),
        dir: join(dir, key),
        lockLicense: typeof entry.license === 'string' ? entry.license : '',
        version: entry.version ?? '',
        resolved: entry.resolved ?? '',
        dev: entry.dev === true
      })
    }
  } else {
    for (const found of installedPackages(join(dir, 'node_modules')))
      packages.push({ ...found, lockLicense: '', version: '' })
  }
  return packages
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  const prod = argv.includes('--prod')
  const unknown = argv.find((arg) => arg.startsWith('--') && arg !== '--prod')
  if (unknown) {
    err(`check-licenses: unknown option ${unknown}`)
    return 2
  }
  const dir = resolve(argv.find((arg) => !arg.startsWith('--')) ?? '.')
  if (!existsSync(join(dir, 'package-lock.json')) && !existsSync(join(dir, 'node_modules'))) {
    err(`check-licenses: no package-lock.json and no node_modules in ${dir}`)
    return 2
  }
  const exceptions = readJson(join(dir, '.tools', 'licenses.json'))?.allow ?? []
  for (const entry of exceptions) {
    const problem = badException(entry)
    if (problem) {
      err(`check-licenses: .tools/licenses.json: ${problem}`)
      return 2
    }
  }
  const counts = new Map()
  const failures = []
  let checked = 0
  for (const pkg of collect(dir)) {
    if (prod && pkg.dev) continue
    const manifest = readJson(join(pkg.dir, 'package.json'))
    const license = licenseOf(manifest) || pkg.lockLicense
    const version = manifest?.version ?? pkg.version
    checked += 1
    counts.set(license || 'UNKNOWN', (counts.get(license || 'UNKNOWN') ?? 0) + 1)
    if (license && evaluate(license)) continue
    if (isOwnVendored(pkg.name, pkg.resolved)) continue
    const excepted = exceptions.some((entry) => matchesException(entry, pkg.name, version))
    if (excepted) continue
    failures.push(`${pkg.name}@${version}: ${license || 'no licence field'}`)
  }
  const summary = [...counts.entries()]
    .toSorted((a, b) => b[1] - a[1])
    .map(([name, count]) => `${name} ${count}`)
    .join(', ')
  out(`check-licenses: ${checked} packages, ${counts.size} distinct licences (${summary})`)
  for (const line of failures.toSorted()) out(`not allowed: ${line}`)
  if (failures.length > 0) {
    out(`check-licenses: ${failures.length} outside the allowlist; list them for the owner, do not remove them blindly`)
    return 1
  }
  return 0
}

process.exit(main(process.argv.slice(2)))
