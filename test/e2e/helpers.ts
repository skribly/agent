/*
 * Helpers of the end-to-end checks: start the built app on an isolated data folder, switch the theme and open a view.
 * The data folder (SKRIBLY_DATA_DIR) is a fresh temporary one, seeded with English text and a finished guide so no
 * dialog covers the view; the person's own profile is never read. Its settings (QUIET_SETTINGS) refuse reading the
 * agents' history files and turn off the system notifications, and the app starts with the end-to-end switch
 * (QUIET_ENV): the window shows without taking the focus and no native question or notification pops up over the
 * person's work (SKRIBLY_E2E_QUIET=0 in the environment turns the switch off). quitApp closes the app and waits for the
 * end of its process, because Playwright's close() returns as soon as the debugger connection is gone and a process left
 * behind then blocks the end of the whole run. An app that has not ended after 30 seconds is reported with the list of
 * its processes and its process group is ended, so one stuck quit does not fail a spec whose checks passed. Views are opened through the kit's sidebar by the
 * href of the link (/<view id>) and the id of its section (SECTION_OF, the sections of src/renderer/src/nav.ts), because
 * the labels change with the interface language: the rail's section button and the link in its panel from 900 px up,
 * the menu button, the section row and the link in the drawer below it.
 * A spec that gives the app another USERPROFILE gets the AppData folders in it, because Electron does not start on
 * Windows without them.
 * View names of the checks map to the nearest real views: workspaces is worktrees, usage is resources, extensions is claude.
 * clickSwitch clicks the visible label of a kit switch: its input is clipped to one pixel and positioned against a far
 * ancestor, so a forced click on the input lands on whatever element sits at that point, often another switch.
 */

import { _electron as electron, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test'
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const root = path.resolve(import.meta.dirname, '..', '..')

const QUIT_WAIT_MS = 30_000

const within = async (ended: Promise<void>, ms: number): Promise<boolean> => {
  let timer: NodeJS.Timeout | undefined
  const late = new Promise<boolean>((resolve) => (timer = setTimeout(() => resolve(false), ms)))
  const done = await Promise.race([ended.then(() => true), late])
  clearTimeout(timer)
  return done
}

const processList = (): string => {
  if (process.platform === 'win32') return ''
  const list = spawnSync('ps', ['-eo', 'pid,ppid,pgid,stat,etime,args'], { encoding: 'utf8' }).stdout ?? ''
  return list
    .split('\n')
    .filter((line, i) => i === 0 || /electron|skribly|defunct/i.test(line))
    .map((line) => line.slice(0, 220))
    .join('\n')
}

export async function quitApp(app: ElectronApplication): Promise<void> {
  const child = app.process()
  const ended = new Promise<void>((resolve) => child.once('close', () => resolve()))
  void app.close().catch(() => undefined)
  if (await within(ended, QUIT_WAIT_MS)) return
  const state = child.exitCode ?? child.signalCode ?? 'still running'
  process.stderr.write(
    `The app (pid ${child.pid}) did not end in ${QUIT_WAIT_MS / 1000} s: ${state}\n${processList()}\n`
  )
  if (child.pid === undefined) return
  if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
  else {
    try {
      process.kill(-child.pid, 'SIGKILL')
    } catch {}
  }
  for (const stream of child.stdio) stream?.destroy()
  await within(ended, 5000)
}

export const clickSwitch = (toggle: Locator): Promise<void> => toggle.locator('xpath=ancestor::label[1]').click()

export const QUIET_SETTINGS = { historyConsent: { claude: false, codex: false, copilot: false }, notifications: false }

export const QUIET_ENV = { SKRIBLY_E2E_QUIET: process.env.SKRIBLY_E2E_QUIET ?? '1' }

export const THEMES = ['light', 'dark', 'contrast', 'system'] as const
export type Theme = (typeof THEMES)[number]

export const VIEWS = {
  home: 'home',
  workspaces: 'worktrees',
  code: 'code',
  pipelines: 'pipelines',
  usage: 'resources',
  work: 'work',
  extensions: 'claude',
  settings: 'settings',
  extend: 'extend'
} as const
export type ViewName = keyof typeof VIEWS

export const SECTION_OF: Record<string, string> = {
  home: 'home',
  agents: 'content',
  plan: 'content',
  documents: 'content',
  browser: 'content',
  tasks: 'content',
  worktrees: 'content',
  code: 'content',
  pipelines: 'content',
  skills: 'content',
  resources: 'insights',
  work: 'insights',
  audits: 'insights',
  docker: 'insights',
  claude: 'settings',
  extend: 'settings',
  themes: 'settings',
  help: 'settings',
  settings: 'settings'
}

export interface Launched {
  app: ElectronApplication
  page: Page
  close: () => Promise<void>
}

export async function launchApp(
  seed?: (dir: string) => void,
  env: Record<string, string> = {},
  entry = path.join(root, 'out/main/index.js')
): Promise<Launched> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-e2e-'))
  fs.writeFileSync(
    path.join(dir, 'settings.json'),
    JSON.stringify({ language: 'en', tourDone: true, theme: 'light', ...QUIET_SETTINGS })
  )
  seed?.(dir)
  if (process.platform === 'win32' && env.USERPROFILE)
    for (const name of ['Roaming', 'Local'])
      fs.mkdirSync(path.join(env.USERPROFILE, 'AppData', name), { recursive: true })
  const app = await electron.launch({
    args: [entry, `--user-data-dir=${dir}`],
    cwd: root,
    env: { ...process.env, ...QUIET_ENV, SKRIBLY_DATA_DIR: dir, ELECTRON_ENABLE_LOGGING: '', ...env }
  })
  const page = await app.firstWindow()
  await page.setViewportSize({ width: 1480, height: 920 }).catch(() => undefined)
  await page.waitForSelector('[data-rail="bar"]', { state: 'attached' })
  await settle(page)
  return {
    app,
    page,
    close: async () => {
      await quitApp(app)
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
    }
  }
}

export async function composerMenu(page: Page, box: Locator = page.locator('.dock .composer-box')): Promise<Locator> {
  const menu = page.getByRole('menu', { name: 'More actions' })
  if (!(await menu.isVisible())) await box.getByRole('button', { name: 'More actions' }).click()
  await expect(menu).toBeVisible()
  return menu
}

export async function settle(page: Page, ms = 700): Promise<void> {
  await page.waitForLoadState('domcontentloaded')
  await page.mouse.move(1479, 919)
  await page.addStyleTag({
    content:
      '*, *::before, *::after { transition: none !important; animation: none !important; } .toasts { display: none !important; }'
  })
  await page.waitForTimeout(ms)
}

export async function setTheme(page: Page, value: Theme): Promise<void> {
  const current = (): Promise<string> =>
    page.evaluate(
      async () =>
        (
          (await (window as unknown as { skribly: { invoke: (m: string) => Promise<unknown> } }).skribly.invoke(
            'settingsGet'
          )) as { theme: string }
        ).theme
    )
  const cycle = async (left: number): Promise<void> => {
    if (left === 0 || (await current()) === value) return
    await page.locator('.status-pill').first().click()
    await page.waitForTimeout(200)
    await cycle(left - 1)
  }
  await cycle(4)
  const resolved =
    value === 'system'
      ? await page.evaluate(() => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'))
      : value
  await page.waitForFunction((want) => document.documentElement.dataset.theme === want, resolved)
  await settle(page, 300)
}

const live = async (target: Locator): Promise<boolean> =>
  (await target.count()) > 0 && !(await target.first().evaluate((el) => Boolean(el.closest('[inert]'))))

export async function goTo(page: Page, id: string): Promise<void> {
  const section = SECTION_OF[id as keyof typeof SECTION_OF]
  const plain = section === 'home'
  if (!section) throw new Error(`Unknown view: ${id} (known: ${Object.keys(SECTION_OF).join(', ')})`)
  const toggle = page.locator('.nav-toggle')
  if (await toggle.isVisible()) {
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    const drawer = page.locator('[data-rail="drawer"]')
    await drawer.waitFor({ state: 'visible' })
    const link = drawer.locator(`a[href="/${id}"]`)
    if (plain || !(await live(link))) {
      const row = drawer.locator(`[data-drawer-item="${section}"]`)
      if (!(await live(row))) await drawer.locator('[data-rail="back"]').last().click()
      await row.click()
    }
    if (!plain) await link.first().click()
    await drawer.waitFor({ state: 'detached' })
  } else {
    const item = page.locator(`[data-rail-item="${section}"]`)
    const link = page.locator(`[data-rail="panel"] a[href="/${id}"]`)
    await item.click()
    if (!plain && !(await link.isVisible({ timeout: 1500 }).catch(() => false))) {
      await link.waitFor({ state: 'visible', timeout: 1500 }).catch(() => item.click())
    }
    if (!plain) await link.click()
  }
  await page.locator(`[data-rail-item="${section}"][data-current]`).waitFor({ state: 'attached' })
}

export async function openView(page: Page, name: ViewName, wait = 1200): Promise<void> {
  await goTo(page, VIEWS[name])
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.waitForTimeout(wait)
}

export async function openViewById(
  page: Page,
  id: 'plan' | 'tasks' | 'pipelines' | 'skills' | 'help' | 'themes',
  wait = 1200
): Promise<void> {
  await goTo(page, id)
  await page.waitForLoadState('networkidle').catch(() => undefined)
  await page.waitForTimeout(wait)
}

export async function openViewQuick(page: Page, name: ViewName, wait = 320): Promise<void> {
  await goTo(page, VIEWS[name])
  await page.keyboard.press('Escape')
  await page.waitForTimeout(wait)
}
