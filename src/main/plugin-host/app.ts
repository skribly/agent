/*
 * The one plugin service of the running app (src/main/services/plugins.ts) with its Electron parts: plugins live in
 * `extensions/` of the data folder and run in the hidden windows of runtime.ts; a plugin's https request goes through
 * netFetch with the id `plugins` of the privacy sheet, so the switch "no network calls by the app" stops it, and it
 * never follows a redirect; a declared program is found on the PATH and run through run() of env.ts with an argument
 * list, no shell and the broker's time limit; a removed plugin goes to the system trash, so a removal can be undone
 * there. The view and settings pages of an enabled plugin open in the page view of page-view.ts, in the plugin's own
 * locked session (showPage); the app's own session never serves the plugin scheme. The plugin sessions ask the
 * service on every request whether the plugin is still enabled and unchanged (setPluginGate), and every path of the
 * service that turns a plugin off closes its page. Before the service reads anything, the app's own extension files
 * are moved forward to this version's formats (extension-migrate.ts), with a backup and without touching a plugin.
 */
import { shell } from 'electron'
import path from 'node:path'
import { run, which } from '../env'
import { dataDir } from '../store'
import { netFetch } from '../services/network'
import { createPluginGit, pluginSandbox } from '../services/plugin-git'
import { createPluginService } from '../services/plugins'
import { migrateExtensionData } from '../services/extension-migrate'
import { pageOf } from '../services/plugin-discovery'
import type { BrokerRun } from './broker'
import { getSettings } from '../services/settings'
import { setPluginGate, startPluginWindow } from './runtime'
import { closePluginPage, showPluginPage } from './page-view'
import type { PageRect } from './serve'
import type { PluginPageKind } from '@shared/extension-plugins'

export const extensionsDir = (): string => path.join(dataDir(), 'extensions')

export { pluginSandbox }

const runProgram: BrokerRun = async (program, args, options) => {
  const file = which(program)
  if (!file) return { code: 127, stdout: '', stderr: `${program} was not found on the PATH` }
  return run(file, args, { cwd: options.cwd, timeout: options.timeoutMs, env: options.env })
}

export const migration = migrateExtensionData({
  extensions: extensionsDir(),
  repos: path.join(dataDir(), 'plugin-repos')
})

export const pluginGit = createPluginGit(runProgram, path.join(dataDir(), 'plugin-repos'))

export const plugins = createPluginService({
  base: extensionsDir(),
  start: startPluginWindow,
  request: async (url, init) => {
    const answer = await netFetch('plugins', url, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      redirect: 'manual'
    })
    return { status: answer.status, headers: Object.fromEntries(answer.headers.entries()), text: await answer.text() }
  },
  run: runProgram,
  git: pluginGit,
  language: () => getSettings().language,
  trash: (folder) => shell.trashItem(folder),
  closePage: (name) => closePluginPage(name)
})

setPluginGate((name) => plugins.dataOf(name))

export async function showPage(name: string, kind: PluginPageKind, id: string, rect: PageRect | null): Promise<string> {
  if (kind !== 'views' && kind !== 'settings') throw new Error('Wtyczka nie deklaruje tej strony.')
  const url = plugins.page(name, kind, id)
  await showPluginPage({
    name,
    file: pageOf(kind, id),
    base: extensionsDir(),
    rect,
    enabled: () => plugins.dataOf(name) !== undefined
  })
  return url
}
