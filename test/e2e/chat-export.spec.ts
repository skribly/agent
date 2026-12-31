/*
 * End-to-end check of saving a conversation as Markdown, in the agent panel of the built app on a seeded chat, so no
 * agent needs to be installed. The system's save dialog is answered by the test: a cancelled dialog writes nothing, and
 * an answered one gets a file with the messages and the answers, without tool steps, and with the key in them masked.
 * Run: npm run build, then npm run test:e2e -- chat-export
 */

import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

const KEY = ['ghp', 'a1B2'.repeat(9)].join('_')
let launched: Launched
let project = ''

const seed = (dir: string): void => {
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  const chat = {
    id: 'chat-export',
    agent: 'claude',
    cwd: project,
    projectId: 'p1',
    title: 'Stop times',
    allowEdits: true,
    busy: false,
    messages: [
      { role: 'user', text: `Why is the total wrong? The key is ${KEY}` },
      { role: 'tool', text: 'Read src/total.ts' },
      { role: 'agent', text: 'The rounding happens **twice**.' }
    ],
    dock: true
  }
  fs.writeFileSync(path.join(dir, 'chats.json'), JSON.stringify([chat]))
}

const answerDialog = (filePath: string) =>
  launched.app.evaluate(({ dialog }, target) => {
    const asked: string[] = []
    Object.assign(globalThis, { askedToSave: asked })
    dialog.showSaveDialog = async (...args: unknown[]) => {
      asked.push((args.at(-1) as { defaultPath: string }).defaultPath)
      return { canceled: !target, filePath: target }
    }
  }, filePath)

const asked = () => launched.app.evaluate(() => (globalThis as unknown as { askedToSave: string[] }).askedToSave)

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-export-'))
  launched = await launchApp(seed)
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('a conversation is saved where the dialog says, with its key masked', async () => {
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  const dock = page.locator('.dock')
  await expect(dock.getByText('The rounding happens')).toBeVisible()
  const save = dock.getByRole('button', { name: 'Save the conversation as Markdown' })

  await answerDialog('')
  await save.click()
  await expect.poll(asked).toEqual(['Stop times.md'])
  expect(fs.readdirSync(project)).toEqual([])

  const file = path.join(project, 'saved.md')
  await answerDialog(file)
  await save.click()
  await expect.poll(() => fs.existsSync(file) && fs.readFileSync(file, 'utf8')).toContain('# Stop times')
  const text = fs.readFileSync(file, 'utf8')
  expect(text).toContain('- Project: demo')
  expect(text).toContain('## You\n\nWhy is the total wrong? The key is ghp_')
  expect(text).toContain('## Agent\n\nThe rounding happens **twice**.')
  expect(text).not.toContain(KEY)
  expect(text).not.toContain('src/total.ts')
  if (process.platform !== 'win32') expect(fs.statSync(file).mode & 0o777).toBe(0o600)
})
