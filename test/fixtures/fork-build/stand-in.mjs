#!/usr/bin/env node
/*
 * A stand-in for the install and build steps of the fork path in the end-to-end check (test/e2e/extend-fork.spec.ts),
 * named by SKRIBLY_E2E_FORK_BUILD, which only an unpackaged app reads. A real fork runs `npm ci` and `npm run build` in
 * its worktree, minutes of downloads and compiling; this script gives the worktree the same result from the checkout
 * under test: `install` links the worktree's node_modules to the checkout's (a junction on Windows), so the worktree's
 * own Electron is the one already installed, and `build` copies the checkout's built app (out/) into the worktree.
 * Run: node stand-in.mjs install|build <worktree>
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const checkout = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')
const [step, worktree] = process.argv.slice(2)
if (!worktree || !fs.existsSync(worktree)) {
  process.stderr.write('usage: stand-in.mjs install|build <worktree>\n')
  process.exit(2)
}
if (step === 'install') {
  const link = path.join(worktree, 'node_modules')
  fs.rmSync(link, { recursive: true, force: true })
  fs.symlinkSync(path.join(checkout, 'node_modules'), link, process.platform === 'win32' ? 'junction' : 'dir')
  process.stdout.write(`linked ${link}\n`)
} else if (step === 'build') {
  const from = path.join(checkout, 'out')
  if (!fs.existsSync(path.join(from, 'main', 'index.js'))) {
    process.stderr.write('the checkout has no built app: run npm run build first\n')
    process.exit(1)
  }
  fs.cpSync(from, path.join(worktree, 'out'), { recursive: true })
  process.stdout.write(`copied ${from}\n`)
} else {
  process.stderr.write(`unknown step ${step}\n`)
  process.exit(2)
}
