/*
 * The status-line command that Skribly Agent installs for Claude Code when the person asks for the subscription
 * limits in the title bar. Claude Code runs it after each answer and sends the session as JSON on standard input;
 * Claude Code reports the 5-hour and 7-day limits only there, as rate_limits. The script keeps just those numbers
 * (used percentage and reset time of each window) with the time they were seen, in claude.json next to itself; it
 * writes no prompt, folder, model or session id. When the person already had a status line, chain.json next to the
 * script holds that command: it runs with the same input through the shell, as Claude Code would run it, and its
 * output and exit code are passed on, so the person's own status line stays as it was. Any error ends quietly with
 * no output, so Claude Code is never disturbed.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const WINDOWS = ['five_hour', 'seven_day']

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function keep(text) {
  const input = JSON.parse(text)
  const limits = input && typeof input === 'object' ? input.rate_limits : undefined
  if (!limits || typeof limits !== 'object') return
  const out = {}
  for (const key of WINDOWS) {
    const used = num(limits[key]?.used_percentage)
    if (used === undefined) continue
    out[key] = { used_percentage: used, resets_at: num(limits[key]?.resets_at) }
  }
  if (!Object.keys(out).length) return
  const file = path.join(here, 'claude.json')
  const tmp = `${file}.${process.pid}.tmp`
  fs.writeFileSync(tmp, `${JSON.stringify({ at: Date.now(), rate_limits: out })}\n`, { mode: 0o600 })
  fs.renameSync(tmp, file)
}

function chained() {
  try {
    const value = JSON.parse(fs.readFileSync(path.join(here, 'chain.json'), 'utf8'))
    return typeof value?.command === 'string' && value.command.trim() ? value.command : undefined
  } catch {
    return undefined
  }
}

const chunks = []
const timer = setTimeout(() => process.exit(0), 8000)
process.stdin.on('data', (c) => chunks.push(c))
process.stdin.on('error', () => process.exit(0))
process.stdin.on('end', () => {
  const text = Buffer.concat(chunks).toString('utf8')
  try {
    keep(text)
  } catch {}
  const command = chained()
  if (!command) {
    clearTimeout(timer)
    return
  }
  try {
    const res = spawnSync(command, { shell: true, input: text, encoding: 'utf8', timeout: 7000 })
    if (res.stdout) process.stdout.write(res.stdout)
    clearTimeout(timer)
    process.exitCode = typeof res.status === 'number' ? res.status : 0
  } catch {
    clearTimeout(timer)
  }
})
