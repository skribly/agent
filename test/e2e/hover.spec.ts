/*
 * Moves a real mouse over the Agents view with a long session name, in a wide and in a small window: the preview of a
 * session waits for a pause and never lies over the list, no tooltip covers a button next to the one it names, no button
 * runs out of its pane or moves away under the pointer, and selected text stands out. A consent that is given offers
 * only to withdraw it. Playwright's click() scrolls and waits by itself, so it does not notice any of these.
 */
import { expect, test, type Locator, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { goTo, launchApp, QUIET_SETTINGS, type Launched } from './helpers'

const LONG = 'Rebuild the cart and the payments of the shop with a very long name of the session'
const PAUSE = 950

let launched: Launched
let folder = ''

const chat = (id: string, title: string) => ({
  id,
  agent: 'claude',
  cwd: folder,
  projectId: 'p1',
  title,
  allowEdits: true,
  busy: false,
  messages: [
    { role: 'user', text: 'Work on it' },
    { role: 'agent', text: `Changed src/${'a-folder-with-a-long-name/'.repeat(6)}index.ts and nothing else.` }
  ]
})

test.beforeAll(async () => {
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-hover-')))
  launched = await launchApp((dir) => {
    fs.writeFileSync(
      path.join(dir, 'projects.json'),
      JSON.stringify([
        { id: 'p1', name: LONG, path: folder, color: '#2563eb', addedAt: '2026-12-01T10:00:00Z', config: {} }
      ])
    )
    fs.writeFileSync(path.join(dir, 'chats.json'), JSON.stringify([chat('a', LONG), chat('b', 'Short')]))
  })
  await launched.page.evaluate(
    ({ cwd, title }) => window.skribly?.invoke('termCreate', { kind: 'shell', cwd, projectId: 'p1', title }),
    { cwd: folder, title: LONG }
  )
  await goTo(launched.page, 'agents')
  await expect(shell(launched.page)).toBeVisible()
  await launched.page.evaluate((text) => navigator.clipboard.writeText(text), '')
})

test.afterAll(async () => {
  await launched.close()
  fs.rmSync(folder, { recursive: true, force: true })
})

const shell = (page: Page) => page.locator('.ws-side .ag-row:not([data-session="a"], [data-session="b"])').first()

const row = (page: Page, id: string) => page.locator(`.ag-row[data-session="${id}"]`)

const box = async (of: Locator) => {
  const found = await of.boundingBox()
  if (!found) throw new Error('not on the screen')
  return found
}

const over = async (page: Page, of: Locator): Promise<void> => {
  const { x, y, width, height } = await box(of)
  await page.mouse.move(x + width / 2, y + height / 2, { steps: 5 })
}

const buttonsOf = async (scope: Locator): Promise<Locator[]> => {
  const all = await scope.getByRole('button').all()
  const seen = await Promise.all(all.map((button) => button.isVisible()))
  return all.filter((_, i) => seen[i])
}

const reached = (button: Locator): Promise<string> =>
  button.evaluate((el) => {
    const { left, top, width, height } = el.getBoundingClientRect()
    const at = document.elementFromPoint(left + width / 2, top + height / 2)
    return at && (el.contains(at) || at.contains(el))
      ? ''
      : `${el.getAttribute('aria-label') ?? el.textContent} is under ${at?.className ?? 'the edge of the window'}`
  })

async function covered(page: Page, scope: Locator): Promise<string[]> {
  const buttons = await buttonsOf(scope)
  const faults = new Set<string>()
  for (const button of buttons) {
    await over(page, button)
    await page.waitForTimeout(PAUSE)
    for (const fault of await Promise.all(buttons.map(reached))) if (fault) faults.add(fault)
  }
  return [...faults]
}

async function openBoth(page: Page): Promise<void> {
  for (const id of ['a', 'b']) {
    await row(page, id).click({ position: { x: 40, y: 8 } })
    await expect(page.locator(`.agent-pane[data-chat="${id}"], [data-chat="${id}"]`).first()).toBeVisible()
  }
}

test('the preview of a session waits for a pause and stays beside the list', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 1480, height: 920 })
  const list = await box(page.locator('.ws-side'))
  const line = await box(shell(page))
  const peek = page.locator('.session-peek')

  for (let x = line.x + 20; x < line.x + 90; x += 15) {
    await page.mouse.move(x, line.y + line.height / 2)
    await page.waitForTimeout(150)
    expect(await peek.count()).toBe(0)
  }

  await expect(peek).toBeVisible()
  const shown = await box(peek)
  expect(shown.x).toBeGreaterThanOrEqual(list.x + list.width)
  expect(shown.x + shown.width).toBeLessThanOrEqual(1480)
  expect(await peek.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(0)

  for (const button of await buttonsOf(shell(page))) {
    await over(page, button)
    await page.waitForTimeout(PAUSE)
    expect(await peek.count()).toBe(0)
    expect(await reached(button)).toBe('')
  }
})

test('the icons of a row stay in place when the pointer comes', async () => {
  const { page } = launched
  await page.mouse.move(700, 5)
  await page.waitForTimeout(200)
  const before = await buttonsOf(row(page, 'a'))
  const places = await Promise.all(before.map(box))
  await over(page, row(page, 'a'))
  await page.waitForTimeout(200)
  expect(await Promise.all(before.map(box))).toEqual(places)
})

for (const [width, height] of [
  [1480, 920],
  [940, 640]
] as const)
  test(`every button of a chat can be reached at ${width} by ${height}`, async () => {
    test.setTimeout(120_000)
    const { page } = launched
    await page.setViewportSize({ width, height })
    await openBoth(page)
    const pane = page.locator('.agent-pane').first()
    expect(await covered(page, pane.locator('.agent-head'))).toEqual([])
    expect(await covered(page, pane.locator('.composer-box'))).toEqual([])
  })

test('selected text has the accent behind it', async () => {
  const { page } = launched
  const [selected, accent] = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'))
    probe.style.background = 'var(--sk-accent)'
    const wanted = getComputedStyle(probe).backgroundColor
    probe.remove()
    return [getComputedStyle(document.body, '::selection').backgroundColor, wanted]
  })
  expect(selected).toBe(accent)
})

test('a given consent offers only to withdraw it', async () => {
  const { page } = launched
  await page.setViewportSize({ width: 1480, height: 920 })
  await page.evaluate((historyConsent) => window.skribly?.invoke('settingsSet', { historyConsent }), {
    ...QUIET_SETTINGS.historyConsent,
    claude: true
  })
  await page.reload()
  await goTo(page, 'settings')
  await page.locator('[aria-labelledby^="sec-privacy-label"]').click()
  await page.getByRole('tab', { name: 'Files', exact: true }).click()
  const claude = page.locator('li.card', { hasText: 'Claude Code' }).filter({ has: page.getByRole('button') })
  await expect(claude.getByRole('button')).toHaveText(['Withdraw consent'])
  await claude.getByRole('button').click()
  await expect(claude).toContainText('Consent refused')
  await expect(claude.getByRole('button')).toHaveText(['Allow'])
})
