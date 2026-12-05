/*
 * Configures Vitest aliases, test discovery, and the Node test environment.
 * This configuration is used by the repository test suite. A test may take up to 30 seconds: tests that build a git
 * repository or start a process failed the default of 5 seconds on a loaded machine although their assertions held.
 */

import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
export default defineConfig({
  resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') } },
  test: { include: ['test/**/*.test.ts', 'test/**/*.test.mjs'], environment: 'node', testTimeout: 30_000 }
})
