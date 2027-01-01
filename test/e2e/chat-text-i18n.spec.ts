/*
 * End-to-end check that the interface translation leaves chat messages alone, in the built app with the English
 * interface and a saved chat whose prompt, answer and tool line are Polish words that the dictionary knows
 * ("Zapisz", "Anuluj", "Usuń"). The messages stay exactly as written, while the menu of a message ("Cofnij do
 * tego miejsca") is still shown in English, so a message is neither changed on screen nor reported as a missing
 * interface text for the machine translator.
 * Run: npm run build, then npm run test:e2e -- chat-text-i18n
 */

import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

test.beforeAll(async () => {
  launched = await launchApp((dir) => {
    project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-chat-i18n-'))
    fs.writeFileSync(
      path.join(dir, 'projects.json'),
      JSON.stringify([
        { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-11-15T10:00:00Z', config: {} }
      ])
    )
    fs.writeFileSync(
      path.join(dir, 'chats.json'),
      JSON.stringify([
        {
          id: 'chat-i18n',
          agent: 'claude',
          cwd: project,
          projectId: 'p1',
          title: 'Claude Code 1',
          allowEdits: true,
          busy: false,
          dock: true,
          messages: [
            { role: 'user', text: 'Zapisz' },
            { role: 'tool', text: 'Usuń' },
            { role: 'agent', text: 'Anuluj' }
          ]
        }
      ])
    )
  })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('chat messages keep their own words while the buttons in them are translated', async () => {
  const { page } = launched
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  const user = page.locator('.dock .chat > .bubble.user').first()
  await expect(user).toBeVisible()
  await expect(user.getByRole('button', { name: 'Rewind to this message' })).toHaveCount(0)
  await user.getByRole('button', { name: 'More message actions' }).click()
  await expect(page.getByRole('button', { name: 'Rewind to this message' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Open a copy of this chat' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('.dock .chat > .tool-line').first()).toHaveText('▸ Usuń')
  const own = (selector: string) =>
    page
      .locator(selector)
      .first()
      .evaluate((el) =>
        [...el.childNodes]
          .filter((n) => n.nodeType === Node.TEXT_NODE)
          .map((n) => n.nodeValue)
          .join('')
          .trim()
      )
  await expect.poll(() => own('.dock .chat > .bubble.user')).toBe('Zapisz')
  await expect.poll(() => own('.dock .chat > .bubble.agent')).toBe('Anuluj')
})
