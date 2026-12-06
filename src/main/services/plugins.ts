/*
 * The plugins of the extension API as the app runs them (.docs/adr/0005-extension-runtime-and-review.md): discovery
 * of `extensions/<name>/`, the person's switches and grants, and the running plugins. A plugin starts on its first
 * use (a command, a status item, a hook, a pipeline step or an audit rule) and only when it is enabled, unchanged
 * since it was enabled and granted; it stops when it is disabled, removed, changed or when the app quits, and at most
 * MAX_RUNNING run at once. Every call of a running plugin goes through the broker with the declared and granted
 * permissions only, and each plugin keeps its last log lines (its own lines and every refusal) for the review page.
 * The review names the state it shows by its git tree id, and enabling takes that id back: the folder is staged as a
 * tree, and when that tree is not the reviewed one the enable is refused, the changed state is kept as a commit, the
 * folder returns to the last enabled commit and the plugin stays off. Otherwise the manifest, the grant check and the
 * digest come from a copy of that very tree, which is then committed and marked enabled (plugin-git.ts), so what
 * runs is what was reviewed; a roll back restores an earlier commit and leaves the plugin off until it is enabled
 * again. Every path that turns a plugin off (disable, remove, roll back, a refused enable, and a list that finds it
 * off or changed) also closes its open page (closePage). dataOf answers for one plugin whether it is enabled and
 * unchanged, which the plugin scheme asks on every request. The Electron parts (the hidden window, the request, the
 * program runner, the trash, the page view) are handed in, so the service is tested with an in-memory host. A plugin
 * built for another plugin API is listed as incompatible with its reason and never starts; an entry whose qualified id
 * `<plugin>.<id>` is a built-in id of this app is hidden from the list, refused when invoked and logged once
 * (src/shared/plugin-compat.ts).
 */
import fs from 'node:fs'
import path from 'node:path'
import { PLUGIN_API_VERSION, type PluginManifest, type PluginPermission } from '@shared/plugin-api'
import type { HandlerKind } from '@shared/plugin-host-protocol'
import { checkGrants } from '@shared/plugin-grants'
import { writablePaths } from '@shared/plugin-permissions'
import type { ExtPluginInfo, ExtPluginLog, ExtPluginReview, ExtPluginTestRun, SandboxInfo } from '@shared/types'
import { createPluginBroker, type BrokerRequest, type BrokerRun } from '../plugin-host/broker'
import type { ConnectOptions, PluginConnection } from '../plugin-host/connection'
import { readInside } from './contained'
import { discoverPlugins, LANGUAGE_LIMIT, pageOf, type FoundPlugin } from './plugin-discovery'
import { pluginUrl } from '../plugin-host/serve'
import { createGrantsStore, digestPlugin, type PluginGrantState } from './plugin-grants-store'
import { TREE_ID, type PluginGit } from './plugin-git'
import { visibleContributions } from '@shared/plugin-compat'

export const MAX_RUNNING = 8
export const LOG_LINES = 100

export interface Started {
  connection: PluginConnection
  stop(): Promise<void>
}

export interface PluginServiceOptions {
  base: string
  start: (base: string, options: Omit<ConnectOptions, 'main'> & { mainFile: string }) => Started
  request: BrokerRequest
  run: BrokerRun
  language: () => string
  trash: (folder: string) => Promise<void>
  git: PluginGit
  closePage?: (name: string) => void
  now?: () => Date
}

const errorText = (error: unknown): string => (error instanceof Error ? error.message : String(error))

function textsOf(plugin: FoundPlugin & { ok: true }, language: string): Record<string, string> {
  const languages = plugin.manifest.contributes.languages
  const pick =
    languages.find((l) => l.code === language) ?? languages.find((l) => l.code.split('-')[0] === language.split('-')[0])
  if (!pick) return {}
  try {
    const raw = readInside(path.dirname(plugin.folder), [plugin.name, ...pick.file.split('/')], LANGUAGE_LIMIT)
    return raw ? (JSON.parse(raw.toString('utf8')) as Record<string, string>) : {}
  } catch {
    return {}
  }
}

export function createPluginService(options: PluginServiceOptions) {
  const now = options.now ?? (() => new Date())
  const closePage = (name: string): void => options.closePage?.(name)
  const grants = createGrantsStore({ userRoot: options.base, now })
  const running = new Map<string, { started: Started; digest: string | null }>()
  const logs = new Map<string, ExtPluginLog[]>()
  const errors = new Map<string, string>()

  const log = (name: string, level: ExtPluginLog['level'], message: string): void => {
    const lines = logs.get(name) ?? []
    lines.push({ at: now().toISOString(), level, message: message.slice(0, 2000) })
    logs.set(name, lines.slice(-LOG_LINES))
  }

  const found = (): FoundPlugin[] => {
    if (!fs.existsSync(options.base)) return []
    return discoverPlugins(options.base)
  }

  const stopOne = async (name: string): Promise<void> => {
    const live = running.get(name)
    if (!live) return
    running.delete(name)
    await live.started.stop().catch(() => undefined)
  }

  const states = (): { plugins: FoundPlugin[]; state: Map<string, PluginGrantState> } => {
    const plugins = found()
    return { plugins, state: new Map(grants.state(plugins).map((s) => [s.name, s])) }
  }

  const noted = new Set<string>()

  const visible = (plugin: FoundPlugin & { ok: true }) => {
    const shown = visibleContributions(plugin.name, plugin.manifest.contributes)
    for (const entry of shown.hidden) {
      const key = `${plugin.name}\u0000${entry.qualified}`
      if (noted.has(key)) continue
      noted.add(key)
      log(
        plugin.name,
        'warn',
        `${entry.qualified} is a built-in id of this app, so the plugin's ${entry.kind} entry is hidden`
      )
    }
    return shown
  }

  const isHidden = (plugin: FoundPlugin & { ok: true }, kind: string, id: string): boolean =>
    visible(plugin).hidden.some((entry) => entry.kind === kind && entry.id === id)

  const info = (plugin: FoundPlugin, state: PluginGrantState | undefined): ExtPluginInfo => ({
    name: plugin.name,
    ok: plugin.ok,
    problems: plugin.ok ? [] : plugin.problems,
    manifest: plugin.ok ? { ...plugin.manifest, contributes: visible(plugin).contributes } : undefined,
    incompatible: plugin.ok ? undefined : plugin.incompatible,
    hidden: plugin.ok ? visible(plugin).hidden.map((entry) => entry.qualified) : undefined,
    enabled: Boolean(state?.enabled),
    changed: Boolean(state?.changed),
    granted: state?.granted ?? [],
    running: running.has(plugin.name),
    error: errors.get(plugin.name),
    log: logs.get(plugin.name) ?? []
  })

  const list = async (): Promise<ExtPluginInfo[]> => {
    const { plugins, state } = states()
    const stale = [...running].filter(([name, live]) => {
      const current = state.get(name)
      return !current?.enabled || current.digest !== live.digest
    })
    await Promise.all(stale.map(([name]) => stopOne(name)))
    for (const plugin of plugins) if (!state.get(plugin.name)?.enabled) closePage(plugin.name)
    return plugins.map((plugin) => info(plugin, state.get(plugin.name)))
  }

  const startOne = (plugin: FoundPlugin & { ok: true }, state: PluginGrantState): Started => {
    if (running.size >= MAX_RUNNING)
      throw new Error('Działa już osiem wtyczek. Wyłącz jedną, zanim uruchomisz następną.')
    const manifest: PluginManifest = plugin.manifest
    const broker = createPluginBroker({
      name: plugin.name,
      folder: plugin.folder,
      declared: manifest.permissions,
      granted: state.granted,
      request: options.request,
      run: options.run,
      log: (level, message, fields) =>
        log(plugin.name, level, typeof fields.reason === 'string' ? `${message}: ${fields.reason}` : message)
    })
    const started = options.start(options.base, {
      manifest,
      mainFile: manifest.main,
      language: options.language(),
      texts: textsOf(plugin, options.language()),
      apiVersion: PLUGIN_API_VERSION,
      broker
    })
    running.set(plugin.name, { started, digest: state.digest })
    errors.delete(plugin.name)
    void (async () => {
      try {
        const { undeclared } = await started.connection.ready
        if (undeclared.length) log(plugin.name, 'warn', `undeclared handlers ignored: ${undeclared.join(', ')}`)
      } catch (error) {
        errors.set(plugin.name, errorText(error))
        log(plugin.name, 'error', errorText(error))
        if (running.get(plugin.name)?.started === started) await stopOne(plugin.name)
      }
    })()
    return started
  }

  const live = (name: string): Started => {
    const { plugins, state } = states()
    const plugin = plugins.find((p) => p.name === name)
    const current = state.get(name)
    if (!plugin?.ok || !current?.enabled)
      throw new Error('Ta wtyczka nie jest włączona. Przejrzyj ją i włącz, zanim jej użyjesz.')
    const known = running.get(name)
    if (known && known.digest === current.digest && !known.started.connection.failed()) return known.started
    if (known) void stopOne(name)
    return startOne(plugin, current)
  }

  return {
    list,

    dataOf(name: string): string[] | undefined {
      const plugin = found().find((p) => p.name === name)
      if (!plugin?.ok) return undefined
      const [current] = grants.state([plugin])
      return current?.enabled ? writablePaths(plugin.manifest.permissions) : undefined
    },

    page(name: string, kind: 'views' | 'settings', id: string): string {
      const { plugins, state } = states()
      const plugin = plugins.find((p) => p.name === name)
      if (!plugin?.ok || !state.get(name)?.enabled)
        throw new Error('Ta wtyczka nie jest włączona. Przejrzyj ją i włącz, zanim jej użyjesz.')
      const declared =
        kind === 'views' ? plugin.manifest.contributes.views : plugin.manifest.contributes.settingsSections
      if (
        !declared.some((item) => item.id === id) ||
        isHidden(plugin, kind === 'views' ? 'views' : 'settingsSections', id)
      )
        throw new Error('Wtyczka nie deklaruje tej strony.')
      return pluginUrl(name, pageOf(kind, id))
    },

    async enable(name: string, granted: PluginPermission[], reviewed: string): Promise<ExtPluginInfo[]> {
      const plugin = found().find((p) => p.name === name)
      if (!plugin) throw new Error('Nie ma takiej wtyczki w folderze rozszerzeń.')
      await stopOne(name)
      if (!plugin.ok) throw new Error('Tej wtyczki nie można włączyć, bo ma błędy w manifeście albo w plikach.')
      if (typeof reviewed !== 'string' || !TREE_ID.test(reviewed))
        throw new Error('Najpierw przejrzyj zmiany wtyczki, a potem ją włącz.')
      const tree = await options.git.stage(plugin.folder)
      if (tree !== reviewed) {
        closePage(name)
        await options.git.commitTree(plugin.folder, tree, 'changed after review')
        grants.disable(name)
        log(name, 'warn', 'enable refused: the plugin changed after the review')
        const last = await options.git.enabledSha(plugin.folder)
        if (!last)
          throw new Error(
            'Wtyczka zmieniła się od przeglądu, więc nie została włączona. Zmiana jest w historii. Przejrzyj ją ponownie.'
          )
        await options.git.rollback(plugin.folder, last)
        throw new Error(
          'Wtyczka zmieniła się od przeglądu, więc nie została włączona. Jej pliki wróciły do ostatniej włączonej wersji, a zmiana jest w historii. Przejrzyj ją ponownie.'
        )
      }
      const reviewedPlugin = await options.git.extract(plugin.folder, tree, (copy) => {
        const snapshot = discoverPlugins(copy).find((p) => p.name === name)
        if (!snapshot?.ok) return undefined
        const digest = digestPlugin(path.join(copy, name), writablePaths(snapshot.manifest.permissions))
        return { manifest: snapshot.manifest, digest }
      })
      if (!reviewedPlugin) throw new Error('Tej wtyczki nie można włączyć, bo ma błędy w manifeście albo w plikach.')
      const manifest = reviewedPlugin.manifest
      const problems = checkGrants(granted, manifest.permissions)
      if (problems.length) throw new Error(`Wtyczka nie deklaruje tych uprawnień: ${problems.join('; ')}`)
      if (!reviewedPlugin.digest)
        throw new Error('Folderu tej wtyczki nie da się sprawdzić (dowiązanie, za dużo plików albo za duży).')
      await options.git.markEnabled(plugin.folder, tree, manifest.version)
      grants.enable({ ...plugin, manifest }, granted, reviewedPlugin.digest)
      log(name, 'info', 'enabled')
      return list()
    },

    async disable(name: string): Promise<ExtPluginInfo[]> {
      closePage(name)
      await stopOne(name)
      grants.disable(name)
      log(name, 'info', 'disabled')
      return list()
    },

    async remove(name: string): Promise<ExtPluginInfo[]> {
      const plugin = found().find((p) => p.name === name)
      if (!plugin) throw new Error('Nie ma takiej wtyczki w folderze rozszerzeń.')
      closePage(name)
      await stopOne(name)
      grants.forget(name)
      await options.trash(plugin.folder)
      const repo = options.git.repoOf(plugin.folder)
      if (fs.existsSync(repo)) await options.trash(repo)
      logs.delete(name)
      errors.delete(name)
      return list()
    },

    async review(name: string): Promise<ExtPluginReview> {
      const plugin = found().find((p) => p.name === name)
      if (!plugin) throw new Error('Nie ma takiej wtyczki w folderze rozszerzeń.')
      const diff = await options.git.diff(plugin.folder)
      return {
        name,
        tree: diff.tree,
        diff: diff.text,
        cut: diff.cut,
        base: diff.base,
        history: await options.git.history(plugin.folder)
      }
    },

    async rollback(name: string, sha: string): Promise<ExtPluginInfo[]> {
      const plugin = found().find((p) => p.name === name)
      if (!plugin) throw new Error('Nie ma takiej wtyczki w folderze rozszerzeń.')
      closePage(name)
      await stopOne(name)
      await options.git.rollback(plugin.folder, sha)
      grants.disable(name)
      log(name, 'info', `rolled back to ${sha.slice(0, 12)}`)
      return list()
    },

    async test(name: string, shown?: SandboxInfo): Promise<ExtPluginTestRun> {
      const plugin = found().find((p) => p.name === name)
      if (!plugin) throw new Error('Nie ma takiej wtyczki w folderze rozszerzeń.')
      return options.git.test(plugin.folder, shown)
    },

    async invoke(name: string, kind: HandlerKind, key: string, input: unknown = null): Promise<unknown> {
      const plugin = found().find((p) => p.name === name)
      if (plugin?.ok && isHidden(plugin, kind, key))
        throw new Error(
          'To polecenie wtyczki jest ukryte, bo aplikacja ma wbudowane polecenie o tym samym identyfikatorze.'
        )
      const started = live(name)
      try {
        return await started.connection.invoke(kind, key, input)
      } catch (error) {
        log(name, 'error', `${kind}.${key}: ${errorText(error)}`)
        throw error
      }
    },

    async dispatch(kind: 'taskHooks' | 'trackerHooks', event: string, input: unknown): Promise<void> {
      const { plugins, state } = states()
      const targets = plugins.filter(
        (p): p is FoundPlugin & { ok: true } =>
          p.ok &&
          Boolean(state.get(p.name)?.enabled) &&
          (p.manifest.contributes[kind] as Array<{ event: string }>).some((hook) => hook.event === event)
      )
      await Promise.all(
        targets.map(async (plugin) => {
          try {
            await live(plugin.name).connection.invoke(kind, event, input)
          } catch (error) {
            log(plugin.name, 'error', `${kind}.${event}: ${errorText(error)}`)
          }
        })
      )
    },

    async stopAll(): Promise<void> {
      await Promise.all([...running.keys()].map(stopOne))
    }
  }
}

export type PluginService = ReturnType<typeof createPluginService>
