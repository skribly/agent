/*
 * A stand-in for the claude command, for the specs that need a chat with a running answer (macOS and Linux only: it is
 * a shell script). It is put first in the PATH of the app, and the app gets a shell that prints nothing, because at its
 * start it would otherwise take the PATH of the person's login shell, where the real claude may come first; ready()
 * stops the spec when the app would still run another claude. A message (-p) starts an answer that stays open until
 * the spec calls finish with its text; prompts() gives the arguments of every message so far, in order.
 */

import type { Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface FakeAgent {
  env: Record<string, string>
  ready: (page: Page) => Promise<void>
  prompts: () => string[]
  finish: (text: string) => void
  remove: () => void
}

const SCRIPT = `#!/bin/sh
dir=$(dirname "$0")
message=
for arg; do [ "$arg" = "-p" ] && message=1; done
[ -z "$message" ] && { echo "9.9.9 (fake)"; exit 0; }
number=1
while ! mkdir "$dir/prompt-$number" 2>/dev/null; do number=$((number + 1)); done
printf '%s\\n' "$@" > "$dir/prompt-$number/part" && mv "$dir/prompt-$number/part" "$dir/prompt-$number/args"
echo '{"type":"system","subtype":"init","session_id":"fake-session","model":"fake"}'
while [ ! -f "$dir/answer" ]; do sleep 0.1; done
cat "$dir/answer"
rm "$dir/answer"
echo '{"type":"result","session_id":"fake-session"}'
`

export function fakeAgent(): FakeAgent {
  const dir = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-fake-agent-'))
  const command = path.join(dir, 'claude')
  const shell = path.join(dir, 'silent-shell')
  fs.writeFileSync(command, SCRIPT, { mode: 0o755 })
  fs.writeFileSync(shell, '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  const args = (number: number): string[] => {
    const file = path.join(dir, `prompt-${number}`, 'args')
    return fs.existsSync(file) ? [fs.readFileSync(file, 'utf8'), ...args(number + 1)] : []
  }
  return {
    env: { PATH: [dir, process.env.PATH ?? ''].join(path.delimiter), SHELL: shell },
    ready: async (page) => {
      const agents = await page.evaluate(() =>
        (
          window as unknown as {
            skribly: { invoke: (method: string, force: boolean) => Promise<{ id: string; path?: string }[]> }
          }
        ).skribly.invoke('agentsDetect', true)
      )
      const found = agents.find((agent) => agent.id === 'claude')?.path
      if (found !== command) throw new Error(`The app would run ${found} instead of the stand-in agent.`)
    },
    prompts: () => args(1),
    finish: (text) => {
      const line = JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } })
      fs.writeFileSync(path.join(dir, 'part'), `${line}\n`)
      fs.renameSync(path.join(dir, 'part'), path.join(dir, 'answer'))
    },
    remove: () => fs.rmSync(dir, { recursive: true, force: true })
  }
}
