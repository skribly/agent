/*
 * End-to-end check of the review by a second agent in the built app, with a script in the place of Cursor and a seeded
 * git repository, so no account is needed. The menu of a chat opens the dialog, the reviewer gets the diff and no right
 * to edit, its remarks show with the place and the way they fail, one is left out, and Fix sends the rest to the chat.
 * Run: npm run build, then npm run test:e2e -- second-review
 */
import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { installCursor } from './fake-cursor'
import { composerMenu, launchApp } from './helpers'

const REMARKS = [
  { title: 'Empty list after midnight', file: 'stops.ts', line: 1, fails: 'At 00:05 no row is shown.' },
  { title: 'Second remark', fails: 'It fails too.' }
]

const AGENT = (calls: string) => `
const fs = require('node:fs')
const args = process.argv.slice(2)
if (args[0] === '-p') {
  fs.appendFileSync(${JSON.stringify(calls)}, JSON.stringify(args) + '\\n')
  const text = args.join(' ').includes('<diff>') ? ${JSON.stringify(JSON.stringify(REMARKS))} : 'Fixed it.'
  console.log(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'text', text }] } }))
  console.log(JSON.stringify({ type: 'result', session_id: 'talk-1' }))
} else console.log('2026.11.30')
`

test('a second agent reviews the changes and its remarks go back to the author', async () => {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-review-')))
  const log = path.join(temp, 'calls')
  const bin = path.join(temp, 'bin')
  const folder = path.join(temp, 'demo')
  fs.mkdirSync(bin)
  fs.mkdirSync(folder)
  installCursor(bin, AGENT(log))
  fs.writeFileSync(path.join(temp, 'no-shell'), '#!/bin/sh\nexit 1\n', { mode: 0o755 })
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: folder })
  git('init', '-q', '-b', 'main')
  fs.writeFileSync(path.join(folder, 'stops.ts'), 'one\n')
  git('add', '.')
  git('commit', '-qm', 'one')
  fs.writeFileSync(path.join(folder, 'stops.ts'), 'two\n')

  const { page, close } = await launchApp(
    (dir) => {
      fs.writeFileSync(
        path.join(dir, 'projects.json'),
        JSON.stringify([
          { id: 'p1', name: 'demo', path: folder, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
        ])
      )
      fs.writeFileSync(
        path.join(dir, 'chats.json'),
        JSON.stringify([
          {
            id: 'chat-main',
            agent: 'cursor',
            cwd: folder,
            projectId: 'p1',
            title: 'Stop times',
            permissionMode: 'auto',
            busy: false,
            messages: [
              { role: 'user', text: 'Fix the stop times' },
              { role: 'agent', text: 'Done.' }
            ],
            dock: true
          }
        ])
      )
    },
    {
      PATH: [bin, process.env.PATH ?? ''].join(path.delimiter),
      ...(process.platform === 'win32' ? {} : { SHELL: path.join(temp, 'no-shell'), HOME: temp })
    }
  )
  try {
    if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
    await (await composerMenu(page)).getByRole('menuitem', { name: 'Review by a second agent' }).click()
    const dialog = page.getByRole('dialog', { name: 'Review by a second agent' })
    await dialog.getByRole('button', { name: /Who reviews/ }).click()
    await page.getByRole('option', { name: 'Cursor' }).click()
    await dialog.getByRole('button', { name: 'Review the changes' }).click()
    await expect(dialog.getByText('Empty list after midnight')).toBeVisible()
    await expect(dialog.getByText('stops.ts:1')).toBeVisible()
    await expect(dialog.getByText('At 00:05 no row is shown.')).toBeVisible()

    const results = await new AxeBuilder({ page })
      .include('[role="dialog"]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .setLegacyMode()
      .analyze()
    expect(results.violations.map((v) => v.id)).toEqual([])

    await dialog.getByText('Second remark').click()
    await dialog.getByRole('button', { name: 'Fix', exact: true }).click()
    await expect(dialog).toHaveCount(0)
    await expect(page.locator('.dock').getByText('Fixed it.')).toBeVisible()

    const calls = fs.readFileSync(log, 'utf8').trim().split('\n')
    const [review, fix] = calls.map((line) => (JSON.parse(line) as string[]).join(' '))
    expect(review).toContain('+two')
    expect(review).toContain('Fix the stop times')
    expect(review).not.toContain('--force')
    expect(fix).toContain('Empty list after midnight (stops.ts:1)')
    expect(fix).not.toContain('Second remark')
  } finally {
    await close()
    fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 })
  }
})
