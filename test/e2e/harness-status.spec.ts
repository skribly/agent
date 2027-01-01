/*
 * End-to-end check of the agents' work in the status bar, with a stand-in for Claude Code and a session file of its
 * own folder, so no model is called and nothing of the person is read. Without consent to read the history the bar
 * shows no amount and the panel says why; the panel opens and closes by keyboard, gives the focus back and passes axe
 * in every theme. A chat counts while it works and leaves one finished turn. With consent the cost of today comes from
 * the session file without the use of yesterday, and the daily budget is named when it is near and when it is passed.
 * SKRIBLY_E2E_SHOTS=<folder> saves screenshots there. Run: npm run build, then npm run test:e2e -- harness-status
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fakeAgent, type FakeAgent } from './fake-agent'
import { launchApp, setTheme, THEMES, type Launched } from './helpers'

let launched: Launched
let agent: FakeAgent
let temp = ''

const DAY = 24 * 3_600_000

const usageLine = (id: string, at: number, input: number): string =>
  JSON.stringify({
    type: 'assistant',
    timestamp: new Date(at).toISOString(),
    sessionId: 'use',
    cwd: temp,
    message: { id, model: 'claude-opus-5-5', usage: { input_tokens: input, output_tokens: 0 } }
  })

const invoke = (page: Page, method: string, ...args: unknown[]): Promise<unknown> =>
  page.evaluate(
    ([name, rest]) =>
      (window as unknown as { skribly: { invoke: (m: string, ...a: unknown[]) => Promise<unknown> } }).skribly.invoke(
        name as string,
        ...(rest as unknown[])
      ),
    [method, args] as const
  )

const shot = async (page: Page, name: string): Promise<void> => {
  const folder = process.env.SKRIBLY_E2E_SHOTS
  if (folder) await page.screenshot({ path: path.join(folder, `${name}.png`) })
}

const bar = (page: Page) => page.locator('.statusbar .work-day-button')
const panel = (page: Page) => page.getByRole('dialog', { name: "Agents' work today" })
const fact = (page: Page, name: string) =>
  panel(page)
    .locator('dl > div')
    .filter({ has: page.getByText(name, { exact: true }) })
    .locator('dd')

async function setBudget(page: Page, daily: number): Promise<void> {
  const settings = (await invoke(page, 'settingsGet')) as { cost: { budgets: object } }
  const budgets = { ...settings.cost.budgets, total: { daily, monthly: 0 } }
  await invoke(page, 'settingsSet', { cost: { ...settings.cost, budgets } })
  await page.reload()
  await page.waitForSelector('.work-day-button')
}

test.skip(process.platform === 'win32', 'the stand-in agent is a shell script')

test.beforeAll(async () => {
  temp = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-harness-'))
  const history = path.join(temp, 'claude', 'projects', 'demo')
  fs.mkdirSync(history, { recursive: true })
  const now = Date.now()
  fs.writeFileSync(
    path.join(history, 'use.jsonl'),
    `${usageLine('old', now - 2 * DAY, 9_000_000)}\n${usageLine('new', now, 1_000_000)}\n`
  )
  agent = fakeAgent()
  launched = await launchApp(undefined, { ...agent.env, CLAUDE_CONFIG_DIR: path.join(temp, 'claude') })
})

test.afterAll(async () => {
  await launched?.close()
  agent?.remove()
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5 })
})

for (const theme of THEMES)
  test(`says why there is no amount, works by keyboard and passes axe (${theme})`, async () => {
    const { page } = launched
    await setTheme(page, theme)
    await expect(bar(page)).toHaveText(/^0 working · 0 waiting$/)
    await bar(page).focus()
    await page.keyboard.press('Enter')
    await expect(panel(page)).toContainText('appear once you allow reading')
    await expect(panel(page)).not.toContainText('$')
    const result = await new AxeBuilder({ page })
      .setLegacyMode()
      .include('.work-day-panel')
      .include('.statusbar')
      .analyze()
    expect(result.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)).toEqual([])
    await shot(page, `harness-${theme}`)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
    await expect(bar(page)).toBeFocused()
  })

test('counts a chat while it works and the turn it finished', async () => {
  const { page } = launched
  await agent.ready(page)
  const turn = invoke(page, 'chatSend', { chatId: 'c1', agent: 'claude', cwd: temp, text: 'Hi', allowEdits: false })
  await expect(bar(page)).toHaveText(/^1 working · 0 waiting$/)
  await expect.poll(() => agent.prompts().length).toBe(1)
  agent.finish('Done')
  await turn
  await expect(bar(page)).toHaveText(/^0 working · 0 waiting$/)
  await bar(page).click()
  await expect(fact(page, 'Sessions today')).toHaveText('1')
  await expect(fact(page, 'Finished turns')).toHaveText('1')
  await expect(fact(page, 'Ended with an error')).toHaveText('0')
  await page.keyboard.press('Escape')
})

test('shows the cost of today after consent and names a budget that is near or passed', async () => {
  const { page } = launched
  await invoke(page, 'settingsSet', { historyConsent: { claude: true, codex: false, copilot: false } })
  await expect(bar(page)).toHaveText(/\$4\.00 today$/)
  await setBudget(page, 5)
  await expect(bar(page)).toHaveText(/\$4\.00 today\s*Close to the daily budget$/)
  await setBudget(page, 2)
  await expect(bar(page)).toHaveText(/Daily budget exceeded$/)
  await bar(page).click()
  await expect(fact(page, 'Cost today (estimate)')).toHaveText('$4.00')
  await expect(panel(page).getByRole('meter', { name: 'Daily budget' })).toHaveAttribute(
    'aria-valuetext',
    '$4.00 / $2.00'
  )
  await shot(page, 'harness-budget')
  await page.keyboard.press('Escape')
})
