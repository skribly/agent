/*
 * Configures Vitest aliases, test discovery, and the Node test environment.
 * This configuration is used by the repository test suite. A test may take up to 30 seconds: tests that build a git
 * repository or start a process failed the default of 5 seconds on a loaded machine although their assertions held.
 * `electron` is a stand-in here, so no unit test loads the npm package, which downloads the binary when it is missing.
 */

import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'
export default defineConfig({
  resolve: {
    alias: [
      { find: '@shared', replacement: resolve('src/shared') },
      { find: '@', replacement: resolve('src/renderer/src') },
      { find: /^electron$/, replacement: resolve('test/helpers/electron-stub.ts') }
    ]
  },
  test: { include: ['test/**/*.test.ts', 'test/**/*.test.mjs'], environment: 'node', testTimeout: 30_000 }
})
