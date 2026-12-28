/*
 * Configures the Vite build for the Electron main, preload, and renderer processes.
 * It defines plugins, module aliases, and entry points used when packaging the application.
 */

import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: { minify: true, sourcemap: false, rollupOptions: { input: { index: resolve('src/main/index.ts') } } }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    resolve: { alias: { '@shared': resolve('src/shared') } },
    build: {
      minify: true,
      sourcemap: false,
      rollupOptions: {
        input: {
          index: resolve('src/preload/index.ts'),
          plugin: resolve('src/preload/plugin.ts'),
          'plugin-host': resolve('src/plugin-host/page.ts')
        },
        output: { format: 'cjs', entryFileNames: '[name].cjs' }
      }
    }
  },
  renderer: {
    root: resolve('src/renderer'),
    resolve: { alias: { '@shared': resolve('src/shared'), '@': resolve('src/renderer/src') } },
    plugins: [react(), tailwindcss()],
    build: { minify: true, sourcemap: false, rollupOptions: { input: { index: resolve('src/renderer/index.html') } } },
    worker: { format: 'es', rollupOptions: { output: { minify: true, comments: false, codeSplitting: false } } }
  }
})
