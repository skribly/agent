/*
 * Technology detection for the Extensions tab: reads the manifest files at the root of a project (package.json,
 * composer.json, pyproject.toml, requirements.txt, go.mod, Cargo.toml, Gemfile, pom.xml, build.gradle, *.csproj)
 * and a few marker files, and returns the technologies found with the entry that proved each one. It only reads,
 * never runs a package manager, and has no Electron import, so it is tested on fixture projects.
 */
import fs from 'node:fs'
import path from 'node:path'
import type { Technology } from '@shared/additions'
import { technologyName } from '@shared/additions'

const read = (root: string, name: string): string | undefined => {
  try {
    const file = path.join(root, name)
    if (!fs.statSync(file).isFile()) return undefined
    return fs.readFileSync(file, 'utf8').slice(0, 512 * 1024)
  } catch {
    return undefined
  }
}

const json = (text: string | undefined): Record<string, unknown> => {
  try {
    const value = JSON.parse(text ?? '')
    return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  } catch {
    return {}
  }
}

const keys = (value: unknown): string[] => (value && typeof value === 'object' ? Object.keys(value) : [])

const NODE: Array<[string, RegExp]> = [
  ['typescript', /^typescript$/],
  ['react', /^react$/],
  ['next', /^next$/],
  ['vue', /^vue$/],
  ['nuxt', /^nuxt3?$/],
  ['svelte', /^svelte$/],
  ['angular', /^@angular\/core$/],
  ['express', /^express$/],
  ['nest', /^@nestjs\/core$/],
  ['vite', /^vite$/],
  ['electron', /^electron$/],
  ['tailwind', /^tailwindcss$/]
]

const COMPOSER: Array<[string, RegExp]> = [
  ['laravel', /^laravel\/framework$/],
  ['symfony', /^symfony\/(?:framework-bundle|symfony)$/],
  ['wordpress', /^(?:johnpbloch\/wordpress|roots\/wordpress)/]
]

const PYTHON: Array<[string, RegExp]> = [
  ['django', /^django$/i],
  ['flask', /^flask$/i],
  ['fastapi', /^fastapi$/i],
  ['pytest', /^pytest$/i]
]

export function pythonPackages(pyproject: string | undefined, requirements: string | undefined): string[] {
  const names = new Set<string>()
  const add = (spec: string) => {
    const m = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/.exec(spec)
    if (m) names.add(m[1].toLowerCase())
  }
  for (const line of (requirements ?? '').split(/\r?\n/)) if (!/^\s*(#|-)/.test(line)) add(line)
  const text = pyproject ?? ''
  for (const m of text.matchAll(/^\s*(?:dependencies|optional-dependencies\.\w+|[\w-]+)\s*=\s*\[([^\]]*)\]/gm)) {
    for (const s of m[1].matchAll(/["']([^"']+)["']/g)) add(s[1])
  }
  let inPoetry = false
  for (const line of text.split(/\r?\n/)) {
    const header = /^\s*\[([^\]]+)\]\s*$/.exec(line)
    if (header) {
      inPoetry =
        /^tool\.poetry\.(?:group\.[\w-]+\.)?(?:dev-)?dependencies$/.test(header[1]) ||
        header[1] === 'tool.poetry.dev-dependencies'
      continue
    }
    const kv = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)\s*=/.exec(line)
    if (inPoetry && kv) names.add(kv[1].toLowerCase())
  }
  return [...names]
}

export function detectTechnologies(root: string): Technology[] {
  const found = new Map<string, string>()
  const add = (id: string, evidence: string) => {
    if (!found.has(id)) found.set(id, evidence)
  }
  const exists = (name: string) => {
    try {
      return fs.existsSync(path.join(root, name))
    } catch {
      return false
    }
  }

  const pkg = read(root, 'package.json')
  if (pkg !== undefined) {
    add('node', 'package.json')
    const data = json(pkg)
    const deps = new Set([
      ...keys(data.dependencies),
      ...keys(data.devDependencies),
      ...keys(data.peerDependencies),
      ...keys(data.optionalDependencies)
    ])
    for (const [id, re] of NODE) {
      const hit = [...deps].find((d) => re.test(d))
      if (hit) add(id, `package.json: ${hit}`)
    }
  }
  if (exists('tsconfig.json')) add('typescript', 'tsconfig.json')

  const composer = read(root, 'composer.json')
  if (composer !== undefined) {
    add('php', 'composer.json')
    const data = json(composer)
    const deps = [...keys(data.require), ...keys(data['require-dev'])]
    for (const [id, re] of COMPOSER) {
      const hit = deps.find((d) => re.test(d))
      if (hit) add(id, `composer.json: ${hit}`)
    }
  }
  if (exists('wp-config.php') || exists('wp-content'))
    add('wordpress', exists('wp-config.php') ? 'wp-config.php' : 'wp-content')
  if (exists('artisan') && exists('bootstrap')) add('laravel', 'artisan')

  const pyproject = read(root, 'pyproject.toml')
  const requirements = read(root, 'requirements.txt')
  if (pyproject !== undefined || requirements !== undefined || exists('setup.py') || exists('Pipfile')) {
    const source =
      pyproject !== undefined
        ? 'pyproject.toml'
        : requirements !== undefined
          ? 'requirements.txt'
          : exists('setup.py')
            ? 'setup.py'
            : 'Pipfile'
    add('python', source)
    for (const [file, names] of [
      ['pyproject.toml', pythonPackages(pyproject, undefined)],
      ['requirements.txt', pythonPackages(undefined, requirements)]
    ] as const) {
      for (const [id, re] of PYTHON) {
        const hit = names.find((n) => re.test(n))
        if (hit) add(id, `${file}: ${hit}`)
      }
    }
  }
  if (exists('manage.py')) add('django', 'manage.py')

  if (exists('go.mod')) add('go', 'go.mod')
  if (exists('Cargo.toml')) add('rust', 'Cargo.toml')

  const gemfile = read(root, 'Gemfile')
  if (gemfile !== undefined) {
    add('ruby', 'Gemfile')
    if (/^\s*gem\s+["']rails["']/m.test(gemfile)) add('rails', 'Gemfile: rails')
  }

  const pom = read(root, 'pom.xml')
  const gradle = read(root, 'build.gradle') ?? read(root, 'build.gradle.kts')
  if (pom !== undefined || gradle !== undefined) {
    add('java', pom !== undefined ? 'pom.xml' : 'build.gradle')
    if (/spring-boot/.test(`${pom ?? ''}${gradle ?? ''}`))
      add('spring', pom !== undefined && /spring-boot/.test(pom) ? 'pom.xml: spring-boot' : 'build.gradle: spring-boot')
  }

  try {
    const proj = fs.readdirSync(root).find((f) => /\.(csproj|fsproj|sln)$/i.test(f))
    if (proj) add('dotnet', proj)
  } catch {}
  if (exists('Dockerfile') || exists('docker-compose.yml') || exists('docker-compose.yaml') || exists('compose.yaml')) {
    add('docker', exists('Dockerfile') ? 'Dockerfile' : 'docker-compose.yml')
  }

  return [...found].map(([id, evidence]) => ({ id, name: technologyName(id), evidence }))
}
