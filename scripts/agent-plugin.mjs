#!/usr/bin/env node
/*
 * Writes the package @skribly/agent-plugin into packages/agent-plugin/dist/: the types and helpers a plugin of the
 * extension API is written against (.docs/adr/0002-plugin-api.md), compiled by tsc from the very files the app
 * uses (src/shared/plugin-api.ts, plugin-permissions.ts and plugin-sdk.ts), so the package and the app cannot
 * disagree. index.js and index.d.ts re-export all three. The package has no runtime of its own: definePlugin returns
 * what it is given, and the validation helpers are pure.
 *
 *   node scripts/agent-plugin.mjs           write the package
 *   node scripts/agent-plugin.mjs --check   exit 1 when the files on disk differ from what would be written
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import os from 'node:os'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
export const PACKAGE_DIR = 'packages/agent-plugin'
export const SOURCES = ['src/shared/plugin-api.ts', 'src/shared/plugin-permissions.ts', 'src/shared/plugin-sdk.ts']

const INDEX_JS = `export * from './plugin-api.js'\nexport * from './plugin-permissions.js'\nexport * from './plugin-sdk.js'\n`

export function buildPackage(base = root) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-plugin-'))
  try {
    const tsc = path.join(base, 'node_modules', '.bin', process.platform === 'win32' ? 'tsc.cmd' : 'tsc')
    const args = [
      ...SOURCES.map((file) => path.join(base, file)),
      '--ignoreConfig',
      '--declaration',
      '--target',
      'es2022',
      '--module',
      'esnext',
      '--moduleResolution',
      'bundler',
      '--strict',
      '--skipLibCheck',
      '--newLine',
      'lf',
      '--rootDir',
      path.join(base, 'src/shared'),
      '--outDir',
      tmp
    ]
    const result = spawnSync(tsc, args, { encoding: 'utf8', shell: process.platform === 'win32' })
    if (result.status !== 0) throw new Error(`tsc failed\n${result.stdout}${result.stderr}`)
    const out = new Map()
    for (const name of fs.readdirSync(tmp))
      out.set(
        name,
        fs.readFileSync(path.join(tmp, name), 'utf8').replace(/from '\.\/(plugin-[a-z-]+)'/g, "from './$1.js'")
      )
    out.set('index.js', INDEX_JS)
    out.set('index.d.ts', INDEX_JS)
    return new Map([...out].toSorted(([a], [b]) => a.localeCompare(b)))
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true })
  }
}

export function differences(base = root) {
  const dir = path.join(base, PACKAGE_DIR, 'dist')
  const want = buildPackage(base)
  const have = fs.existsSync(dir) ? fs.readdirSync(dir).toSorted() : []
  const problems = []
  for (const [name, text] of want)
    if (!fs.existsSync(path.join(dir, name)) || fs.readFileSync(path.join(dir, name), 'utf8') !== text)
      problems.push(`${name} is out of date`)
  for (const name of have) if (!want.has(name)) problems.push(`${name} is not part of the package`)
  return problems
}

function main() {
  const dir = path.join(root, PACKAGE_DIR, 'dist')
  if (process.argv.includes('--check')) {
    const problems = differences()
    if (problems.length) {
      process.stderr.write(`${PACKAGE_DIR} is out of date; run node scripts/agent-plugin.mjs\n${problems.join('\n')}\n`)
      process.exit(1)
    }
    return
  }
  fs.rmSync(dir, { recursive: true, force: true })
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, text] of buildPackage()) fs.writeFileSync(path.join(dir, name), text)
  process.stdout.write(`wrote ${PACKAGE_DIR}/dist\n`)
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) main()
