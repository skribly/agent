/*
 * End-to-end check of a project that holds another Git repository: the file tree shows its real files and opens one, and
 * its row in the changes has the name of the folder, offers no removal and leads to that folder in the tree.
 * Run: npm run build, then npm run test:e2e -- nested-repo
 */

import { expect, test } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''

test.beforeAll(async () => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-nested-'))
  const inner = path.join(project, 'Classifier')
  fs.mkdirSync(inner)
  for (const cwd of [project, inner]) execFileSync('git', ['init', '-q'], { cwd })
  fs.writeFileSync(path.join(inner, 'model.py'), 'print("model")\n')
  launched = await launchApp((dir) =>
    fs.writeFileSync(
      path.join(dir, 'projects.json'),
      JSON.stringify([
        { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
      ])
    )
  )
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

test('a repository inside the project shows its name and its files', async () => {
  const { page } = launched
  await goTo(page, 'code')
  const row = page.locator('.git-file')
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('Classifier/')
  await expect(row.getByRole('button', { name: 'Delete new file' })).toHaveCount(0)
  await row.locator('.git-file-open').click()
  const file = page.getByRole('treeitem', { name: 'model.py' })
  await expect(file).toBeVisible()
  await expect(page.getByRole('treeitem')).toHaveCount(2)
  await file.click()
  await expect(page.locator('.monaco-editor').first()).toContainText('print')
})
