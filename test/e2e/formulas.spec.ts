/*
 * End-to-end check of LaTeX formulas in the built app: an agent's answer, a Markdown preview in the Code view and the
 * Documents view draw them with the fonts of the app under its Content-Security-Policy and ask the network for nothing;
 * prices, code and invalid LaTeX stay text; a copied answer holds the LaTeX source; the find bar passes over a drawing;
 * a formula with private text shows its covered source while the screen is shared; axe finds nothing in the light and
 * the dark theme.
 * Run: npm run build, then npm run test:e2e -- formulas
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { eachSequential } from '../../src/main/sequential'
import { launchApp, type Launched } from './helpers'

let launched: Launched
let project = ''
const asked: string[] = []
const refused: string[] = []

const ANSWER = [
  'The roots are',
  '',
  '$$',
  'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}',
  '$$',
  '',
  'when \\(a \\neq 0\\), for $5 or $10. Run `echo $a$`.',
  'Broken: $\\frac{1}$ end. Owner: $\\text{jan@example.com}$.',
  '',
  '\\[',
  'a_1 + a_2 + a_3 + a_4 + a_5 + a_6 + a_7 + a_8 + a_9 = \\begin{pmatrix} 1 & 2 & 3 & 4 & 5 & 6 & 7 & 8 & 9 & 10 & 11 & 12 & 13 & 14 \\\\ 1 & 2 & 3 & 4 & 5 & 6 & 7 & 8 & 9 & 10 & 11 & 12 & 13 & 14 \\end{pmatrix}',
  '\\]'
].join('\n')

const seed = (dir: string): void => {
  project = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-formulas-'))
  fs.writeFileSync(path.join(project, 'README.md'), '# Sum\n\nLet $n_1$ be *it*:\n\n$$\n\\sum_{i=1}^{n} i\n$$\n')
  execFileSync('git', ['init', '-q'], { cwd: project })
  fs.writeFileSync(
    path.join(dir, 'projects.json'),
    JSON.stringify([
      { id: 'p1', name: 'demo', path: project, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
    ])
  )
  fs.writeFileSync(
    path.join(dir, 'chats.json'),
    JSON.stringify([
      {
        id: 'chat-formulas',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Formulas',
        allowEdits: false,
        busy: false,
        dock: true,
        messages: [
          { role: 'user', text: 'Explain $x$' },
          { role: 'agent', text: ANSWER }
        ]
      },
      {
        id: 'chat-pane',
        agent: 'claude',
        cwd: project,
        projectId: 'p1',
        title: 'Pane',
        allowEdits: false,
        busy: false,
        messages: [
          { role: 'user', text: 'Explain' },
          { role: 'agent', text: ANSWER }
        ]
      }
    ])
  )
}

test.beforeAll(async () => {
  launched = await launchApp(seed)
  const { page } = launched
  page.on('request', (request) => asked.push(request.url()))
  page.on('console', (line) => {
    if (/Content.Security.Policy|Refused/i.test(line.text())) refused.push(line.text())
  })
  if (!(await page.locator('.dock').isVisible())) await page.getByRole('button', { name: 'Agent panel' }).click()
  await answer(page).waitFor({ state: 'visible' })
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(project, { recursive: true, force: true })
})

const answer = (page: Page) => page.locator('.dock .bubble.agent')

test('an answer shows its formulas and keeps prices, code and invalid LaTeX as text', async () => {
  const { page } = launched
  await expect(answer(page).locator('.formula .katex')).toHaveCount(4)
  await expect(answer(page).locator('.formula-block mfrac')).toHaveCount(1)
  await expect(answer(page)).toContainText('for $5 or $10. Run `echo $a$`.')
  await expect(answer(page)).toContainText('Broken: $\\frac{1}$ end. Owner:')
  await expect(page.locator('.dock .bubble.user .formula')).toHaveCount(0)
  const loaded = await page.evaluate(async () => {
    await document.fonts.ready
    return [...document.fonts].filter((f) => f.family.includes('KaTeX') && f.status === 'loaded').length
  })
  expect(loaded).toBeGreaterThan(1)
  const box = await answer(page).boundingBox()
  const wide = await answer(page).locator('.formula-block').last().boundingBox()
  expect((wide?.x ?? 0) + (wide?.width ?? 0)).toBeLessThanOrEqual((box?.x ?? 0) + (box?.width ?? 0))
})

test('a wide formula can be reached and scrolled with the keyboard, a short one is no stop', async () => {
  const { page } = launched
  const wide = answer(page).getByRole('group', { name: 'Mathematical formula' })
  await expect(wide).toHaveCount(1)
  await wide.focus()
  await page.keyboard.press('ArrowRight')
  await expect.poll(() => wide.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
})

test('a selected answer gives the source of its formulas', async () => {
  const { page } = launched
  await page.keyboard.press('ControlOrMeta+2')
  const bubbleInPane = page.locator('.view .bubble.agent')
  await expect(bubbleInPane.locator('.formula .katex')).toHaveCount(4)
  const selected = await bubbleInPane.evaluate((bubble) => {
    const range = document.createRange()
    range.selectNodeContents(bubble)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    const text = String(selection)
    selection?.removeAllRanges()
    return text
  })
  expect(selected).toContain('$$\nx = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$')
  expect(selected).toContain('when \\(a \\neq 0\\), for')
  expect(selected.match(/4ac/g)).toHaveLength(1)
})

test('the find bar counts the text of the answer and not its drawings', async () => {
  const { page } = launched
  await page.locator('.dock .composer-box > textarea').click()
  await page.keyboard.press('ControlOrMeta+f')
  const field = page.locator('.dock').getByRole('textbox', { name: 'Find in this conversation' })
  await field.fill('frac')
  await expect(page.locator('.dock').getByText('1 of 1')).toBeVisible()
  await page.keyboard.press('Escape')
})

test('a formula with private text shows its covered source while the screen is shared', async () => {
  const { page } = launched
  const formula = answer(page).locator('.formula', { hasText: 'jan@example.com' })
  const source = formula.locator('.formula-source')
  await page.keyboard.press('ControlOrMeta+k')
  await page.locator('.palette input').fill('Ukryj dane prywatne')
  await page.getByRole('menuitem', { name: 'Hide private data while the screen is shared' }).click()
  await expect(formula).toHaveAttribute('data-private-formula')
  const covered = await page.evaluate(() =>
    [...(CSS.highlights.get('private') ?? [])].map((range) => range.startContainer.textContent)
  )
  expect(covered).toContain('$\\text{jan@example.com}$')
  expect((await source.boundingBox())?.width).toBeGreaterThan(50)
  await expect(answer(page).locator('.formula[data-private-formula]')).toHaveCount(1)
  await page.getByRole('button', { name: 'Private data hidden' }).click()
  await expect(formula).not.toHaveAttribute('data-private-formula')
  expect((await source.boundingBox())?.width ?? 0).toBeLessThan(2)
})

test('a Markdown preview shows its formulas', async () => {
  const { page } = launched
  await page.keyboard.press('ControlOrMeta+4')
  await page
    .getByRole('treeitem', { name: 'README.md' })
    .or(page.getByText('README.md', { exact: true }))
    .first()
    .click()
  const preview = page.locator('.md-preview')
  await expect(preview.locator('.formula .katex')).toHaveCount(2)
  await expect(preview.locator('.formula-block munderover')).toHaveCount(1)
  await expect(preview.locator('em')).toHaveText('it')
})

test('the Documents view shows its formulas', async () => {
  const { page } = launched
  await page.keyboard.press('ControlOrMeta+k')
  await page.locator('.palette input').fill('Dokumenty')
  await page.locator('.palette').getByRole('menuitem', { name: 'Documents' }).first().click()
  const view = page.locator('.view')
  await expect(view.locator('.formula .katex')).toHaveCount(2)
  await expect(view.locator('.formula-block munderover')).toHaveCount(1)
  await page.keyboard.press('ControlOrMeta+4')
  await expect(page.locator('.md-preview .formula .katex')).toHaveCount(2)
})

test('formulas pass axe in the light and the dark theme, and nothing is fetched or refused', async () => {
  const { page } = launched
  await eachSequential(['light', 'dark'], async (theme) => {
    await page.evaluate((name) => (document.documentElement.dataset.theme = name), theme)
    const found = await new AxeBuilder({ page })
      .include('.dock .bubble.agent')
      .include('.md-preview')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
      .setLegacyMode()
      .analyze()
    expect(found.violations.map((v) => `${theme} ${v.id}: ${v.nodes.map((n) => n.html).join(' ')}`)).toEqual([])
  })
  expect(asked.filter((url) => /^(?:https?|wss?):/.test(url))).toEqual([])
  expect(refused).toEqual([])
})
