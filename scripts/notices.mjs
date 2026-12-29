#!/usr/bin/env node
/*
 * Writes THIRD_PARTY_NOTICES.md: the licence of every package Skribly Agent ships, with each licence text.
 *
 *   node scripts/notices.mjs           write THIRD_PARTY_NOTICES.md in the repository root
 *   node scripts/notices.mjs --check   exit 1 when the file on disk differs from what would be written
 *
 * Two groups. Shipped packages are the runtime dependencies that electron-builder copies into the app, read from
 * `npm ls --omit=dev --all --json`. Built-in packages are the ones the source in src/ and resources/ imports (not
 * `import type`, nor a line inside a template string such as the demo files of mock.ts) and the build bundles into
 * out/, with everything they depend on (type packages left out), resolved through package-lock.json.
 * The licence comes from each package's package.json (the lock file when the package is not installed) and the text
 * from its LICENSE, LICENCE or COPYING file, followed by the package's own list of third-party notices when it has one
 * and by the licences of the fonts it brings: its fonts/OFL-*.txt files, or the notice written inside the fonts when it
 * has no such file (FONT_NOTICES). A package built for one system only (an `os` or `cpu` field in the lock
 * file, such as the prebuilt node-pty binaries) is always described from the lock file with the text of the package
 * that lists it as optional, so the file is the same on every machine. Identical texts are printed once, under the
 * list of packages that carry them. The build runs this script first, electron-builder ships the file in the app's
 * resources and Settings → About and authors shows it.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { isEntry } from './lib/is-entry.mjs'

export const NOTICES_FILE = 'THIRD_PARTY_NOTICES.md'
const SOURCE_DIRS = ['src', 'resources']
const SOURCE_EXT = /\.(?:[cm]?[jt]sx?|css)$/
const NOT_SHIPPED = new Set(['electron', 'vite', 'vitest'])
const LICENCE_FILE = /^(?:licen[cs]e|copying)(?:[.-].*)?$/i
const OTHERS_FILE = /^third[-_]?party[-_]?notices?(?:\..*)?$/i

const FONT_LICENCE_FILE = /^OFL-.*\.txt$/
const FONT_NOTICES = {
  katex: `Fonts (KaTeX_*)

Copyright (c) 2009-2010, Design Science, Inc. (<www.mathjax.org>)
Copyright (c) 2014-2018 Khan Academy (<www.khanacademy.org>),
with Reserved Font Names KaTeX_AMS, KaTeX_Caligraphic, KaTeX_Fraktur, KaTeX_Main, KaTeX_Math, KaTeX_SansSerif,
KaTeX_Script, KaTeX_Size1, KaTeX_Size2, KaTeX_Size3, KaTeX_Size4, KaTeX_Typewriter.

This Font Software is licensed under the SIL Open Font License, Version 1.1. The licence is printed in full with the
fonts of @skribly/ui in this file, and is also available with a FAQ at: http://scripts.sil.org/OFL`
}

const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'))

export function runtimeNames(root) {
  const text = execFileSync('npm', ['ls', '--omit=dev', '--all', '--json'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'ignore'],
    shell: process.platform === 'win32'
  })
  const names = new Set()
  const walk = (deps) => {
    for (const [name, node] of Object.entries(deps ?? {})) {
      if (names.has(name) && !node.dependencies) continue
      names.add(name)
      walk(node.dependencies)
    }
  }
  walk(JSON.parse(text).dependencies)
  return [...names].toSorted()
}

const packageName = (spec) => {
  const parts = spec.split('/')
  return spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
}

const isBare = (spec) => !/^(?:\.|\/|node:|@\/|@shared\/|virtual:|data:|https?:)/.test(spec) && spec !== '@shared'

const SPEC_LINE_END = /[\n\r\u2028\u2029]/

const withoutQuery = (spec) => {
  const first = spec.indexOf('?')
  if (first < 0) return spec
  let end = spec.length
  while (end > first && !SPEC_LINE_END.test(spec[end - 1])) end -= 1
  if (end <= first) return spec.slice(0, first)
  const start = spec.indexOf('?', end)
  return start < 0 ? spec : spec.slice(0, start)
}

export function importedNames(root) {
  const names = new Set()
  const visit = (dir) => {
    if (!fs.existsSync(dir)) return
    for (const entry of fs.readdirSync(dir, { withFileTypes: true }).toSorted((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        if (entry.name !== 'node_modules') visit(full)
        continue
      }
      if (!SOURCE_EXT.test(entry.name)) continue
      let typeOnly = false
      let inTemplate = false
      for (const line of fs.readFileSync(full, 'utf8').split('\n')) {
        const ticks = (line.replaceAll('\\`', '').match(/`/g) ?? []).length
        const skip = inTemplate
        if (ticks % 2 === 1) inTemplate = !inTemplate
        if (skip) continue
        const opens = /^\s*(?:import|export)\s+type\s*\{[^}]*$/.test(line)
        if (opens) {
          typeOnly = true
          continue
        }
        const specs = []
        const from = /^\s*(?:(?:import|export)\b.*?|\})\s*from\s+['"]([^'"]+)['"]/.exec(line)
        if (from && !(typeOnly || /^\s*(?:import|export)\s+type\b/.test(line))) specs.push(from[1])
        if (from || /^\s*\}/.test(line)) typeOnly = false
        const bare = /^\s*import\s+['"]([^'"]+)['"]/.exec(line) ?? /^\s*@import\s+['"]([^'"]+)['"]/.exec(line)
        if (bare) specs.push(bare[1])
        for (const m of line.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) specs.push(m[1])
        for (const spec of specs) {
          const clean = withoutQuery(spec)
          if (isBare(clean)) names.add(packageName(clean))
        }
      }
    }
  }
  for (const dir of SOURCE_DIRS) visit(path.join(root, dir))
  return [...names].filter((n) => !NOT_SHIPPED.has(n) && !n.startsWith('@types/')).toSorted()
}

function lockIndex(root) {
  const lock = readJson(path.join(root, 'package-lock.json'))
  return lock.packages ?? {}
}

const resolveKey = (packages, from, name) => {
  let base = from
  for (;;) {
    const key = base ? `${base}/node_modules/${name}` : `node_modules/${name}`
    if (packages[key]) return key
    if (!base) return undefined
    const cut = base.lastIndexOf('/node_modules/')
    base = cut === -1 ? '' : base.slice(0, cut)
  }
}

const keyOf = (packages, name) => resolveKey(packages, '', name)

export function bundledKeys(root, roots) {
  const packages = lockIndex(root)
  const seen = new Set()
  const stack = roots.map((n) => keyOf(packages, n)).filter(Boolean)
  while (stack.length) {
    const key = stack.pop()
    if (seen.has(key)) continue
    seen.add(key)
    const entry = packages[key]
    for (const dep of Object.keys(entry.dependencies ?? {})) {
      if (dep.startsWith('@types/')) continue
      const child = resolveKey(packages, key, dep)
      if (child) stack.push(child)
    }
  }
  return [...seen]
}

const nameOfKey = (key) => key.slice(key.lastIndexOf('node_modules/') + 'node_modules/'.length)

const licenceOf = (value) => {
  if (!value) return 'UNKNOWN'
  if (typeof value === 'string') return value
  if (Array.isArray(value)) return value.map(licenceOf).join(' OR ')
  return value.type ?? 'UNKNOWN'
}

function fontLicences(dir) {
  const fonts = path.join(dir, 'fonts')
  const files = fs.existsSync(fonts) ? fs.readdirSync(fonts).filter((n) => FONT_LICENCE_FILE.test(n)) : []
  const texts = files
    .toSorted()
    .map((n) => fs.readFileSync(path.join(fonts, n), 'utf8').replaceAll('\r\n', '\n').trim())
  return [...texts, FONT_NOTICES[path.basename(dir)]]
}

function licenceText(dir) {
  if (!fs.existsSync(dir)) return undefined
  const textOf = (pattern) => {
    const file = fs
      .readdirSync(dir)
      .filter((n) => pattern.test(n) && fs.statSync(path.join(dir, n)).isFile())
      .toSorted((a, b) => a.length - b.length || a.localeCompare(b))[0]
    return file ? fs.readFileSync(path.join(dir, file), 'utf8').replaceAll('\r\n', '\n').trim() : undefined
  }
  return [textOf(LICENCE_FILE), textOf(OTHERS_FILE), ...fontLicences(dir)].filter(Boolean).join('\n\n') || undefined
}

function describe(root, packages, key) {
  const entry = packages[key]
  const name = nameOfKey(key)
  const platformOnly = Boolean(entry.os || entry.cpu)
  const dir = path.join(root, key)
  const own =
    !platformOnly && fs.existsSync(path.join(dir, 'package.json'))
      ? readJson(path.join(dir, 'package.json'))
      : undefined
  const licence = licenceOf(own?.license ?? own?.licenses ?? entry.license)
  let text = own ? licenceText(dir) : undefined
  let textFrom
  if (!own) {
    const parent = Object.keys(packages)
      .filter((k) => k && packages[k].optionalDependencies?.[name])
      .toSorted()[0]
    if (parent) {
      text = licenceText(path.join(root, parent))
      textFrom = nameOfKey(parent)
    }
  }
  return { name, version: own?.version ?? entry.version, licence, text, textFrom }
}

const byName = (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version)

export function collect(root) {
  const packages = lockIndex(root)
  const runtime = runtimeNames(root)
  const shippedKeys = runtime.map((n) => keyOf(packages, n)).filter(Boolean)
  const shipped = new Set(shippedKeys)
  const built = bundledKeys(root, importedNames(root)).filter((k) => !shipped.has(k))
  return {
    shipped: shippedKeys.map((k) => describe(root, packages, k)).toSorted(byName),
    built: built.map((k) => describe(root, packages, k)).toSorted(byName)
  }
}

const table = (rows) => [
  '| Package | Version | Licence |',
  '| --- | --- | --- |',
  ...rows.map((r) => `| \`${r.name}\` | ${r.version} | ${r.licence} |`)
]

export function render({ shipped, built }) {
  const groups = new Map()
  for (const p of [...shipped, ...built]) {
    const text = p.text ?? `No licence file in the package. Licence field: ${p.licence}.`
    const label = p.textFrom ? `${p.name}@${p.version} (text of ${p.textFrom})` : `${p.name}@${p.version}`
    const group = groups.get(text) ?? { licences: new Set(), labels: [] }
    group.licences.add(p.licence)
    group.labels.push(label)
    groups.set(text, group)
  }
  const texts = [...groups.entries()]
    .map(([text, g]) => ({ text, licences: [...g.licences].toSorted(), labels: [...new Set(g.labels)].toSorted() }))
    .toSorted((a, b) => a.licences.join().localeCompare(b.licences.join()) || a.labels[0].localeCompare(b.labels[0]))
  const lines = [
    '# Third-party notices',
    '',
    'Skribly Agent is released under the MIT licence (`LICENSE`). It ships the packages below; each one keeps its own',
    'licence, printed at the end of this file. Electron and Chromium bring their own licence files next to the app',
    '(`LICENSE.electron.txt` and `LICENSES.chromium.html`).',
    '',
    'Written by `node scripts/notices.mjs` on every build; do not edit by hand.',
    '',
    `## Shipped packages (${shipped.length})`,
    '',
    'The runtime dependencies that the installer copies into the app (`npm ls --omit=dev --all`).',
    '',
    ...table(shipped),
    '',
    `## Packages built into the app code (${built.length})`,
    '',
    'The packages the source imports and the build bundles into the app code, with what they depend on.',
    '',
    ...table(built),
    '',
    '## Licence texts',
    ''
  ]
  for (const t of texts) {
    lines.push(`### ${t.licences.join(', ')}`, '', ...t.labels.map((l) => `- ${l}`), '', '````text', t.text, '````', '')
  }
  return `${lines.join('\n').trimEnd()}\n`
}

function main(argv) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const file = path.join(root, NOTICES_FILE)
  const text = render(collect(root))
  if (argv.includes('--check')) {
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : ''
    if (current !== text) {
      process.stderr.write(`notices: ${NOTICES_FILE} is out of date, run node scripts/notices.mjs\n`)
      process.exitCode = 1
    }
    return
  }
  fs.writeFileSync(file, text)
  process.stdout.write(`notices: ${NOTICES_FILE} written\n`)
}

if (isEntry(import.meta.url)) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`notices: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
