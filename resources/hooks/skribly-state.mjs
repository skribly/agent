/*
 * The hook command that Skribly Agent adds to Claude Code, Gemini CLI or Codex when the person turns on agent state from
 * hooks. Claude Code runs it on UserPromptSubmit, PostToolUse, Notification and Stop, Gemini CLI on BeforeAgent,
 * AfterTool, Notification and AfterAgent, Codex on UserPromptSubmit, PostToolUse, PermissionRequest, Stop and Interrupt,
 * each with the event name as the argument and the event as JSON on standard input. Only inside a pane of Skribly Agent (SKRIBLY_TERMINAL is set) it sends the pane id, the event
 * and, for a notification, whether it is the idle reminder, to the app's endpoint on 127.0.0.1 with the per-install
 * secret from endpoint.json next to this script. No prompt, tool input, folder or message text leaves this script. Any
 * error ends quietly with exit code 0 and no output, so Claude Code is never slowed down or disturbed.
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const EVENTS = new Set([
  'UserPromptSubmit',
  'PostToolUse',
  'Notification',
  'Stop',
  'BeforeAgent',
  'AfterTool',
  'AfterAgent',
  'PermissionRequest',
  'Interrupt'
])

function readInput() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('')
    let text = ''
    const done = () => resolve(text)
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (chunk) => {
      if (text.length < 65536) text += chunk
    })
    process.stdin.on('end', done)
    process.stdin.on('error', done)
    setTimeout(done, 1000).unref()
  })
}

function kindOf(event, text) {
  if (event !== 'Notification') return undefined
  try {
    const input = JSON.parse(text)
    const idle =
      input?.notification_type === 'idle_prompt' ||
      (typeof input?.message === 'string' && /waiting for your input/i.test(input.message))
    return idle ? 'idle' : 'attention'
  } catch {
    return 'attention'
  }
}

async function main() {
  const terminal = process.env.SKRIBLY_TERMINAL
  const event = process.argv[2]
  if (!terminal || !EVENTS.has(event)) return
  const text = await readInput()
  const endpoint = JSON.parse(fs.readFileSync(path.join(here, 'endpoint.json'), 'utf8'))
  if (!Number.isInteger(endpoint.port) || typeof endpoint.secret !== 'string') return
  const kind = kindOf(event, text)
  const body = JSON.stringify({ terminal, event, ...(kind ? { kind } : {}) })
  await new Promise((resolve) => {
    const req = http.request(
      {
        host: '127.0.0.1',
        port: endpoint.port,
        path: '/hook',
        method: 'POST',
        timeout: 1500,
        headers: {
          'content-type': 'application/json',
          'content-length': Buffer.byteLength(body),
          'x-skribly-hook': endpoint.secret
        }
      },
      (res) => {
        res.resume()
        res.on('end', resolve)
      }
    )
    req.on('timeout', () => req.destroy())
    req.on('error', resolve)
    req.on('close', resolve)
    req.end(body)
  })
}

main()
  .catch(() => undefined)
  .finally(() => process.exit(0))
