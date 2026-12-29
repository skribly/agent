#!/usr/bin/env node
/*
 * Smoke test of a packaged Skribly Agent, run by the release workflow on each system after electron-builder.
 *
 *   node scripts/release-smoke.mjs [path to the app binary]
 *
 * Without a path it takes the unpacked app of this machine's system and architecture from release/. It runs two
 * checks and exits 1 when either fails or hangs:
 *   1. `<app> --self-test-secrets` writes, reads and deletes a throwaway secret in the system keychain and exits 0.
 *   2. A `skribly` shim of the form the app installs (`<app> --skribly-cli "$@"`) answers `skribly mcp`
 *      with an MCP `initialize` and a `tools/list` that lists at least one tool, over stdin and stdout.
 * On Linux the app gets `--password-store=gnome-libsecret`; the workflow starts it under xvfb with an unlocked
 * gnome-keyring.
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const isWin = process.platform === 'win32'
const extra = process.platform === 'linux' ? ['--password-store=gnome-libsecret'] : []

function defaultBinary() {
  const release = path.join(ROOT, 'release')
  if (process.platform === 'darwin') {
    const dir = process.arch === 'arm64' ? 'mac-arm64' : 'mac'
    return path.join(release, dir, 'Skribly Agent.app', 'Contents', 'MacOS', 'Skribly Agent')
  }
  if (isWin) {
    const dir = process.arch === 'arm64' ? 'win-arm64-unpacked' : 'win-unpacked'
    return path.join(release, dir, 'Skribly Agent.exe')
  }
  return path.join(release, 'linux-unpacked', 'skribly-agent')
}

function killTree(child) {
  if (child.pid === undefined) return
  if (isWin) {
    if (child.exitCode === null) spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  } else
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {}
}

function run(command, args, { input, shell = false, timeout, until }) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      shell,
      detached: !isWin,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true
    })
    let stdout = ''
    let stderr = ''
    let done = false
    const finish = (result) => {
      if (done) return
      done = true
      clearTimeout(timer)
      killTree(child)
      for (const stream of [child.stdin, child.stdout, child.stderr]) stream.destroy()
      resolve({ ...result, stdout, stderr })
    }
    const timer = setTimeout(() => finish({ code: null, timedOut: true }), timeout)
    child.stdout.on('data', (chunk) => {
      stdout += chunk
      if (until?.(stdout)) finish({ code: 0, matched: true })
    })
    child.stderr.on('data', (chunk) => (stderr += chunk))
    child.on('error', (error) => finish({ code: null, error }))
    child.on('exit', (code) => finish({ code }))
    if (input) child.stdin.write(input)
    else child.stdin.end()
  })
}

const noDisplay = process.platform === 'linux' ? '--ozone-platform=headless ' : ''

function writeShim(binary) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-smoke-'))
  const file = path.join(dir, isWin ? 'skribly.cmd' : 'skribly')
  const content = isWin
    ? `@echo off\r\n"${binary}" --skribly-cli %*\r\n`
    : `#!/bin/sh\nexec '${binary.replace(/'/g, `'\\''`)}' ${noDisplay}--skribly-cli "$@"\n`
  fs.writeFileSync(file, content, { mode: 0o755 })
  return { dir, file }
}

function toolCount(stdout) {
  for (const line of stdout.split('\n')) {
    try {
      const msg = JSON.parse(line)
      if (msg.id === 2 && Array.isArray(msg.result?.tools)) return msg.result.tools.length
    } catch {}
  }
  return 0
}

async function main() {
  const binary = path.resolve(process.argv[2] || defaultBinary())
  if (!fs.existsSync(binary)) throw new Error(`no app binary at ${binary}`)
  const failures = []

  const secrets = await run(binary, ['--self-test-secrets', ...extra], { timeout: 120_000 })
  if (secrets.code === 0) process.stdout.write('ok   --self-test-secrets\n')
  else
    failures.push(
      `--self-test-secrets: ${secrets.timedOut ? 'no exit within 120 s' : `exit ${secrets.code}`} ${secrets.error?.message ?? ''}\n${secrets.stderr.trim()}`
    )

  const shim = writeShim(binary)
  const requests =
    [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'release-smoke', version: '1' } }
      },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' }
    ]
      .map((m) => JSON.stringify(m))
      .join('\n') + '\n'
  const mcp = await run(isWin ? `"${shim.file}"` : shim.file, ['mcp'], {
    input: requests,
    shell: isWin,
    timeout: 60_000,
    until: (out) => toolCount(out) > 0
  })
  fs.rmSync(shim.dir, { recursive: true, force: true })
  const tools = toolCount(mcp.stdout)
  if (tools > 0) process.stdout.write(`ok   skribly mcp through the shim: ${tools} tools\n`)
  else
    failures.push(
      `skribly mcp through the shim: ${mcp.timedOut ? 'no tools/list answer within 60 s' : `exit ${mcp.code}`} ${mcp.error?.message ?? ''}\n${mcp.stderr.trim()}`
    )

  if (failures.length) throw new Error(failures.join('\n'))
}

main().then(
  () => process.exit(0),
  (error) => {
    process.stderr.write(`release-smoke: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exit(1)
  }
)
