/*
 * End-to-end check, on macOS and Linux, of a chat with Antigravity CLI in the agent panel of the built app. The agent is
 * a shell script that writes down its arguments and answers with the lines of its JSON stream, so no account is
 * needed. The chat shows the tool and the answer, says that a step without a consent was skipped, and sends the
 * second message into the same conversation.
 * Run: npm run build, then npm run test:e2e -- antigravity-chat
 */

import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp } from './helpers'

const AGY = `#!/bin/sh
[ "$1" = --version ] && echo 1.4.0 && exit 0
[ "$1" = models ] && exit 0
echo "$*" >> "$(dirname "$0")/calls"
echo '{"event":"init","conversation_id":"talk-1","init":{"model":"stand-in"}}'
echo '{"event":"step_update","step_update":{"state":"DONE","step_type":"tool","tool_name":"run_command","tool_info":{"parameters":{"CommandLine":"npm test"},"error":{"type":"PERMISSION_DENIED"}}}}'
echo '{"event":"step_update","step_update":{"state":"ACTIVE","step_type":"agent_response","text_delta":"All "}}'
echo '{"event":"step_update","step_update":{"state":"DONE","step_type":"agent_response","text_delta":"done."}}'
echo '{"event":"result","result":{"conversation_id":"talk-1","status":"SUCCESS","response":"All done."}}'
`

test('a chat with Antigravity shows its work and remembers the conversation', async () => {
  test.skip(process.platform === 'win32', 'The stand-in agent is a shell script.')
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-antigravity-')))
  const calls = () =>
    fs.existsSync(path.join(temp, 'calls')) ? fs.readFileSync(path.join(temp, 'calls'), 'utf8').trim().split('\n') : []
  fs.writeFileSync(path.join(temp, 'agy'), AGY, { mode: 0o755 })
  fs.writeFileSync(path.join(temp, 'no-shell'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const project = { id: 'p1', name: 'demo', path: temp, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
  const chat = {
    id: 'chat-agy',
    agent: 'antigravity',
    cwd: temp,
    projectId: 'p1',
    title: 'Antigravity',
    allowEdits: true,
    busy: false,
    messages: [],
    dock: true
  }
  const { page, close } = await launchApp(
    (dir) => {
      fs.writeFileSync(path.join(dir, 'projects.json'), JSON.stringify([project]))
      fs.writeFileSync(path.join(dir, 'chats.json'), JSON.stringify([chat]))
    },
    {
      PATH: [temp, process.env.PATH ?? ''].join(path.delimiter),
      SHELL: path.join(temp, 'no-shell'),
      HOME: temp
    }
  )
  const dock = page.locator('.dock')
  const composer = dock.locator('.composer-box textarea')
  const send = async (text: string) => {
    await composer.fill(text)
    await composer.press('Enter')
  }
  try {
    if (!(await dock.isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
    await composer.waitFor({ state: 'visible' })
    await send('run the tests')
    await expect(dock.getByText('run_command: npm test')).toBeVisible()
    await expect(dock.getByText('Antigravity skipped a step that needs your consent')).toHaveCount(1)
    await expect(dock.locator('.bubble.agent').last()).toContainText('All done.')

    await send('and again')
    await expect
      .poll(calls)
      .toEqual([
        '-p run the tests --output-format stream-json --mode accept-edits',
        '-p and again --output-format stream-json --mode accept-edits --conversation talk-1'
      ])
    await expect(dock.locator('.bubble.agent')).toContainText(['All done.', 'All done.'])
  } finally {
    await close()
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
  }
})
