/*
 * Configures the Playwright end-to-end checks of the renderer (npm run test:e2e).
 * The tests start the built Electron app (out/main/index.js, so run npm run build first) with _electron.launch, so no
 * browser is downloaded. One worker, because every test owns a whole window, and a generous timeout for a loaded machine.
 */

import { defineConfig } from '@playwright/test'

export default defineConfig({
  testDir: 'test/e2e',
  testMatch: '**/*.spec.ts',
  workers: 1,
  fullyParallel: false,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  retries: 0
})
