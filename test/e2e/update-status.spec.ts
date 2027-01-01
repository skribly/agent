/*
 * End-to-end check of the word about a new version at the end of the status bar: a downloaded version, a version whose
 * download failed and a failed check each have their own button or label, and a failed check opens Settings → Updates.
 * The states are sent from the main process, as the updater sends them, so no network is used.
 * Run: npm run build, then npm run test:e2e -- update-status
 */
import { expect, test } from '@playwright/test'
import { launchApp, type Launched } from './helpers'

let launched: Launched
test.beforeAll(async () => {
  launched = await launchApp()
})
test.afterAll(async () => launched.close())

const say = (state: Record<string, string>): Promise<void> =>
  launched.app.evaluate(({ BrowserWindow }, next) => {
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('skribly:event', 'update:state', next)
  }, state)

test('the status bar names a new version and a failed check', async () => {
  const { page } = launched
  const bar = page.locator('.statusbar')
  await say({ status: 'ready', version: '9.9.9' })
  await expect(bar).toContainText('9.9.9')
  await say({ status: 'manual', version: '9.9.9', releaseUrl: 'https://github.com/skribly/agent/releases/tag/v9.9.9' })
  await expect(bar.getByRole('button', { name: 'New version available' })).toBeVisible()
  await say({ status: 'error', message: 'net::ERR_INTERNET_DISCONNECTED' })
  await bar.getByRole('button', { name: 'Updates not checked' }).click()
  await expect(page.getByText('net::ERR_INTERNET_DISCONNECTED')).toBeVisible()
})
