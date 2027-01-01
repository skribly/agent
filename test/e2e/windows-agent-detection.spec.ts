/*
 * End-to-end check, on Windows only, that the running app finds an agent installed after its start. The app starts with
 * a short PATH and an empty folder for local programs. A launcher then appears in the folder the Cursor installer uses,
 * and a forced detection must find it and must also add the folders of the PATH that Windows keeps in the registry.
 * Run: npm run build, then npm run test:e2e -- windows-agent-detection
 */

import { expect, test, type Page } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp } from './helpers'

interface Found {
  id: string
  installed: boolean
  path?: string
}

const cursor = async (page: Page): Promise<Found | undefined> => {
  const agents = await page.evaluate(() =>
    (window as unknown as { skribly: { invoke: (method: string, force: boolean) => Promise<Found[]> } }).skribly.invoke(
      'agentsDetect',
      true
    )
  )
  return agents.find((agent) => agent.id === 'cursor')
}

test('an agent installed while the app runs is found without a restart', async () => {
  test.skip(process.platform !== 'win32', 'The registry PATH exists on Windows only.')
  const local = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-local-'))
  const system = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32')
  const start = [system, path.join(system, 'WindowsPowerShell', 'v1.0')].join(';')
  const { app, page, close } = await launchApp(undefined, { PATH: start, Path: start, LOCALAPPDATA: local })
  try {
    expect(await cursor(page)).toMatchObject({ installed: false })
    const launcher = path.join(local, 'cursor-agent', 'cursor-agent.cmd')
    fs.mkdirSync(path.dirname(launcher))
    fs.writeFileSync(launcher, '@echo 2026.12.29\r\n')
    const found = await cursor(page)
    expect(found).toMatchObject({ installed: true, version: '2026.12.29' })
    expect(found?.path?.toLowerCase()).toBe(launcher.toLowerCase())
    const now = await app.evaluate(() => process.env.PATH ?? '')
    expect(now.toLowerCase()).toContain('\\git\\cmd')
  } finally {
    await close()
    fs.rmSync(local, { recursive: true, force: true, maxRetries: 5 })
  }
})
