/*
 * End-to-end check of the steps of a pipeline that change files at the same time, with a stand-in for Claude Code that
 * runs without a window, so no model is called. Before the run the view names the steps and their stage; while they
 * work, a step that changes a file of the other one is marked, says so in its details and leads to the other step by
 * keyboard. From another view it is told in a message. Then the steps are put one after another, and that is saved.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots there. Run: npm run build, then npm run test:e2e -- pipeline-files
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, setTheme, settle, THEMES, type Launched } from './helpers'

let launched: Launched
let temp = ''

const AGENT = `#!/usr/bin/env node
const fs = require('node:fs')
const path = require('node:path')
if (!process.argv.includes('--output-format')) { console.log('9.9.9 (fake)'); process.exit(0) }
const say = (message) => console.log(JSON.stringify(message))
const id = 'call-' + process.pid
const file_path = path.join(process.cwd(), 'src/shared.ts')
say({ type: 'system', session_id: 'run-' + process.pid })
say({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'Edit', input: { file_path } }] } })
say({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content: 'ok' }] } })
const timer = setInterval(() => {
  if (!fs.existsSync(process.env.SKRIBLY_E2E_FINISH)) return
  clearInterval(timer)
  say({ type: 'result', result: 'Done' })
  process.exit(0)
}, 100)
`

const invoke = (page: Page, method: string, ...args: unknown[]): Promise<unknown> =>
  page.evaluate(
    ([name, rest]) =>
      (window as unknown as { skribly: { invoke: (m: string, ...a: unknown[]) => Promise<unknown> } }).skribly.invoke(
        name as string,
        ...(rest as unknown[])
      ),
    [method, args] as const
  )

const shot = async (name: string): Promise<void> => {
  const folder = process.env.SKRIBLY_E2E_SHOTS
  if (folder) await launched.page.screenshot({ path: path.join(folder, `${name}.png`) })
}

const problems = async (...parts: string[]): Promise<string[]> => {
  const axe = new AxeBuilder({ page: launched.page }).setLegacyMode()
  const result = await parts.reduce((builder, part) => builder.include(part), axe).analyze()
  return result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
}

const node = (role: string) => launched.page.locator('.react-flow__node').filter({ hasText: role })
const warning = () => launched.page.getByRole('group', { name: 'Another agent is changing the same files right now' })

const step = (id: string, role: string) => ({ id, agent: 'claude', role, stage: 1, allowEdits: true, prompt: 'Work' })

const seed = (data: string): void => {
  const repo = path.join(temp, 'repo')
  fs.mkdirSync(path.join(repo, 'src'), { recursive: true })
  const project = { id: 'p1', name: 'shop', path: repo, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
  const steps = [step('api', 'Backend'), step('web', 'Frontend')]
  fs.writeFileSync(path.join(data, 'projects.json'), JSON.stringify([project]))
  fs.writeFileSync(
    path.join(data, 'pipelines.json'),
    JSON.stringify([{ id: 'both', name: 'Both sides', description: 'Two agents at once', steps }])
  )
}

test.describe.configure({ mode: 'serial' })
test.skip(process.platform === 'win32', 'the stand-in agent is a script with a first line for sh')

test.beforeAll(async () => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-pipeline-'))
  const bin = path.join(temp, 'bin')
  fs.mkdirSync(bin)
  fs.writeFileSync(path.join(bin, 'claude'), AGENT, { mode: 0o755 })
  fs.writeFileSync(path.join(bin, 'plain-shell'), '#!/bin/sh\n[ "$1" = -ilc ] && exit 0\nexec /bin/sh\n', {
    mode: 0o755
  })
  launched = await launchApp(seed, {
    PATH: [bin, path.dirname(process.execPath), process.env.PATH ?? ''].join(path.delimiter),
    SHELL: path.join(bin, 'plain-shell'),
    CLAUDE_CONFIG_DIR: path.join(temp, 'claude'),
    SKRIBLY_E2E_FINISH: path.join(temp, 'finish')
  })
  await invoke(launched.page, 'agentsDetect', true)
  await launched.page.reload()
  await launched.page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  await settle(launched.page, 300)
  await goTo(launched.page, 'pipelines')
})

test.afterAll(async () => {
  await launched?.close()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
})

for (const theme of THEMES)
  test(`the steps are named before the run (${theme})`, async () => {
    await setTheme(launched.page, theme)
    await expect(launched.page.locator('.parallel-writers')).toContainText('Stage 1: Backend, Frontend')
    expect(await problems('.parallel-writers')).toEqual([])
    await shot(`pipeline-writers-${theme}`)
  })

test('a step that changes a file of the other one is told in another view and leads there', async () => {
  test.setTimeout(60_000)
  const { page } = launched
  await goTo(page, 'home')
  await page.addStyleTag({ content: '.toasts.toasts { display: flex !important; }' })
  await invoke(page, 'pipelineRun', { pipelineId: 'both', projectId: 'p1', goal: 'Add prices' })
  const message = page
    .getByRole('alertdialog')
    .filter({ hasText: 'Both sides): Another agent is changing the same files right now' })
  await expect(message).toHaveCount(1, { timeout: 30_000 })
  await message.getByRole('button', { name: 'Show', exact: true }).click()
  await expect(warning()).toContainText('src/shared.ts')
  await expect(node('Backend').locator('.session-warning-mark')).toHaveCount(1)
  await expect(node('Frontend').locator('.session-warning-mark')).toHaveCount(1)
})

for (const theme of THEMES)
  test(`the warning in a step passes axe (${theme})`, async () => {
    await setTheme(launched.page, theme)
    await expect(warning()).toBeVisible()
    expect(await problems('.session-warning', '.session-warning-mark')).toEqual([])
    await shot(`pipeline-files-${theme}`)
  })

test('it leads to the other step by keyboard and is put away for both', async () => {
  const { page } = launched
  await node('Backend').click()
  await expect(warning()).toContainText('Also changed by: Frontend (Both sides)')
  await warning().getByRole('button', { name: 'Show that pipeline step' }).press('Enter')
  await expect(warning()).toContainText('Also changed by: Backend (Both sides)')
  await expect(node('Frontend')).toBeFocused()
  await warning().getByRole('button', { name: 'Got it' }).press('Enter')
  await expect(page.locator('.session-warning-mark')).toHaveCount(0)
  fs.writeFileSync(path.join(temp, 'finish'), '')
  await expect
    .poll(async () => ((await invoke(page, 'pipelineRuns')) as { status: string }[])[0].status, { timeout: 30_000 })
    .toBe('done')
})

test('the steps are put one after another, and that is saved', async () => {
  const { page } = launched
  await page.getByRole('button', { name: 'Put them one after another' }).press('Enter')
  await expect(page.getByText('The steps that change files now work one after another.')).toBeFocused()
  await expect(page.locator('.parallel-writers')).toHaveCount(0)
  await expect
    .poll(async () => {
      const [saved] = (await invoke(page, 'pipelinesList')) as { steps: { id: string; stage: number }[] }[]
      return saved.steps.map((one) => `${one.id}${one.stage}`).join(' ')
    })
    .toBe('api1 web2')
})
