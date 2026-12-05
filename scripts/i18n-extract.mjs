#!/usr/bin/env node
/*
 * Lists the Polish interface strings found in the sources that have no entry in en.json.
 *
 *   node scripts/i18n-extract.mjs          missing entries, most used first
 *   node scripts/i18n-extract.mjs --all    every string found
 *   node scripts/i18n-extract.mjs --stats  counts only
 *   node scripts/i18n-extract.mjs --unused en.json keys that no source file uses
 *
 * The scanning itself lives in scripts/lib/i18n-scan.mjs and is shared with test/i18n-coverage.test.ts.
 */
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { missingFrom, readDictionary, scanMain, scanRenderer, unusedKeys } from './lib/i18n-scan.mjs'

const out = (text) => process.stdout.write(`${text}\n`)
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const args = new Set(process.argv.slice(2))
const dict = readDictionary(root)
const renderer = scanRenderer(root)
const main = scanMain(root)
const found = new Map([...renderer.found, ...main.found])

const all = [...found.entries()].toSorted((a, b) => b[1].count - a[1].count)
const missingKeys = new Set(missingFrom(found, dict))
const missing = all.filter(([k]) => missingKeys.has(k))
if (args.has('--unused')) {
  out(JSON.stringify(unusedKeys(root, dict), null, 2))
} else if (args.has('--stats')) {
  out(
    JSON.stringify(
      {
        files: renderer.files + main.files,
        strings: all.length,
        inDictionary: all.length - missing.length,
        missing: missing.length,
        unused: unusedKeys(root, dict).length
      },
      null,
      2
    )
  )
} else {
  const list = args.has('--all') ? all : missing
  out(
    JSON.stringify(
      list.map(([k]) => k),
      null,
      2
    )
  )
}
