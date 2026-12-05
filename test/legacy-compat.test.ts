/*
 * This test file verifies compatibility with renamed environment variables, data, directories, and hooks.
 * It protects migration behavior for projects and installations created by earlier versions.
 *
 * Installs, projects and scripts from before the product rename (Skryba to Skribly) must keep working.
 * All the old names in this file are deliberate.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { must } from './helpers/must'
import type { TrackerAccount } from '@shared/types'
import type * as OsModule from 'node:os'

const home = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-compat-'))
vi.mock('node:os', async (orig) => {
  const real = (await orig()) as typeof OsModule
  return { ...real, default: { ...real, homedir: () => home }, homedir: () => home }
})
vi.mock('electron', () => import('./helpers/electron'))
const projects: Array<{ id: string; name: string; path: string; color: string; addedAt: string; config: object }> = []
vi.mock('../src/main/services/projects', () => ({
  getProject: vi.fn<(...args: unknown[]) => unknown>(),
  listProjects: () => projects
}))
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))

const dataDir = path.join(home, 'data')
process.env.SKRYBA_DATA_DIR = dataDir

const { envValue, withLegacyEnv } = await import('../src/main/legacy')
const { dataDir: currentDataDir } = await import('../src/main/store')
const { localState, localTasks, taskDir } = await import('../src/main/services/tasks')
const { accountEnv } = await import('../src/main/services/trackers/env')
const { COMMIT_MSG_HOOK, installHook } = await import('../src/main/services/commit')
const shim = await import('../src/main/services/cli-shim')

afterAll(() => {
  delete process.env.SKRYBA_DATA_DIR
  fs.rmSync(home, { recursive: true, force: true })
})

const writeTask = (root: string, dir: string, key: string, stage = 'implementacja') => {
  const full = path.join(root, dir, 'tasks', key)
  fs.mkdirSync(full, { recursive: true })
  fs.writeFileSync(path.join(full, 'meta.json'), JSON.stringify({ key, title: `Zadanie ${key}` }))
  fs.writeFileSync(path.join(full, 'STATE.md'), `Etap: ${stage}\nz ${dir}\n`)
}

describe('zmienne środowiskowe', () => {
  it('nowa nazwa ma pierwszeństwo, dawna działa jako zapas', () => {
    vi.stubEnv('SKRIBLY_COMPAT_TEST', '')
    vi.stubEnv('SKRYBA_COMPAT_TEST', 'old')
    expect(envValue('COMPAT_TEST')).toBe('old')
    vi.stubEnv('SKRIBLY_COMPAT_TEST', 'new')
    expect(envValue('COMPAT_TEST')).toBe('new')
    vi.unstubAllEnvs()
  })

  it('SKRYBA_DATA_DIR nadal wskazuje katalog danych', () => {
    expect(currentDataDir()).toBe(dataDir)
  })

  it('sesje agentów dostają obie nazwy zmiennych trackera, inne zmienne bez zmian', () => {
    const account = {
      id: 't',
      kind: 'skribly',
      name: 'x',
      url: 'https://t.example/',
      hasSecret: true
    } as TrackerAccount
    expect(accountEnv(account, 'tok')).toEqual({
      SKRIBLY_TRACKER_URL: 'https://t.example',
      SKRIBLY_TRACKER_TOKEN: 'tok',
      SKRYBA_TRACKER_URL: 'https://t.example',
      SKRYBA_TRACKER_TOKEN: 'tok'
    })
    expect(withLegacyEnv({ SKRIBLY_TERMINAL: 'id', PATH: '/x' })).toEqual({
      SKRIBLY_TERMINAL: 'id',
      SKRYBA_TERMINAL: 'id',
      PATH: '/x'
    })
  })
})

describe('dane zapisane pod dawnymi identyfikatorami', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  it('motywy wybrane przed zmianą nazwy', async () => {
    fs.mkdirSync(dataDir, { recursive: true })
    fs.writeFileSync(
      path.join(dataDir, 'settings.json'),
      JSON.stringify({ lightTheme: 'builtin:skryba-contrast', darkTheme: 'builtin:skryba-dark' })
    )
    const fresh = await import('../src/main/services/settings')
    expect(fresh.getSettings()).toMatchObject({
      lightTheme: 'builtin:skribly-contrast',
      darkTheme: 'builtin:skribly-dark'
    })
  })

  it('motywy spoza aplikacji zostają bez zmian', async () => {
    fs.writeFileSync(path.join(dataDir, 'settings.json'), JSON.stringify({ lightTheme: 'vscode:skryba-fan.theme' }))
    const fresh = await import('../src/main/services/settings')
    expect(fresh.getSettings().lightTheme).toBe('vscode:skryba-fan.theme')
  })

  it('konto trackera zapisane jako „skryba” działa jako skribly', async () => {
    fs.writeFileSync(
      path.join(dataDir, 'trackers.json'),
      JSON.stringify([{ id: 'old', kind: 'skryba', name: 'Tracker', url: 'http://t.local' }])
    )
    fs.writeFileSync(path.join(dataDir, 'secrets.json'), '{}')
    const fresh = await import('../src/main/services/trackers/index')
    expect(fresh.listAccounts()[0].kind).toBe('skribly')
    expect(fresh.CAPABILITIES[fresh.listAccounts()[0].kind]).toBeDefined()
    await expect(fresh.client('old')).rejects.toThrow(/Brak klucza API/)
  })
})

describe('katalog `.skryba` w projektach', () => {
  const root = path.join(home, 'project')

  beforeEach(() => {
    fs.rmSync(root, { recursive: true, force: true })
    fs.mkdirSync(root, { recursive: true })
    projects.splice(0, projects.length, { id: 'p', name: 'p', path: root, color: '', addedAt: '', config: {} })
  })

  it('nowe zadania trafiają do `.skribly`', () => {
    expect(taskDir(root, 'NEW-1')).toBe(path.join(root, '.skribly', 'tasks', 'NEW-1'))
  })

  it('zadanie rozpoczęte w `.skryba` zostaje tam i jest czytane', () => {
    writeTask(root, '.skryba', 'OLD-1')
    expect(taskDir(root, 'OLD-1')).toBe(path.join(root, '.skryba', 'tasks', 'OLD-1'))
    expect(localState('OLD-1')).toContain('z .skryba')
    expect(fs.existsSync(path.join(root, '.skryba', 'tasks', 'OLD-1', 'meta.json'))).toBe(true)
  })

  it('lista łączy oba katalogi, a ten sam klucz liczy się raz (nowszy katalog wygrywa)', () => {
    writeTask(root, '.skryba', 'OLD-1')
    writeTask(root, '.skryba', 'BOTH-1')
    writeTask(root, '.skribly', 'BOTH-1')
    writeTask(root, '.skribly', 'NEW-1')
    const tasks = localTasks('p')
    expect(tasks.map((t) => t.key).toSorted()).toEqual(['BOTH-1', 'NEW-1', 'OLD-1'])
    expect(tasks.find((t) => t.key === 'BOTH-1')?.dir).toBe(path.join(root, '.skribly', 'tasks', 'BOTH-1'))
    expect(taskDir(root, 'BOTH-1')).toBe(path.join(root, '.skribly', 'tasks', 'BOTH-1'))
  })
})

describe('hook commit-msg zainstalowany przed zmianą nazwy', () => {
  const OLD_HOOK = '#!/bin/sh\n# skryba: usuwa stopki agentów\nexit 0\n'

  it('własny stary hook jest zastępowany, nie odkładany jako obcy', () => {
    const gitDir = fs.mkdtempSync(path.join(home, 'hook-'))
    fs.mkdirSync(path.join(gitDir, 'hooks'))
    const hook = path.join(gitDir, 'hooks', 'commit-msg')
    fs.writeFileSync(hook, OLD_HOOK)
    installHook(gitDir)
    expect(fs.readFileSync(hook, 'utf8')).toBe(COMMIT_MSG_HOOK)
    expect(fs.existsSync(`${hook}.przed-skribly`)).toBe(false)
  })

  it.skipIf(process.platform === 'win32')('hook projektu odłożony pod dawną nazwą dalej się wykonuje', () => {
    const gitDir = fs.mkdtempSync(path.join(home, 'hook-'))
    fs.mkdirSync(path.join(gitDir, 'hooks'))
    const hook = path.join(gitDir, 'hooks', 'commit-msg')
    fs.writeFileSync(hook, OLD_HOOK)
    fs.writeFileSync(`${hook}.przed-skryba`, '#!/bin/sh\necho "chained" >> "$1"\n', { mode: 0o755 })
    installHook(gitDir)
    const message = path.join(gitDir, 'MSG')
    fs.writeFileSync(message, 'fix: x\n')
    execFileSync('sh', [hook, message])
    expect(fs.readFileSync(message, 'utf8')).toContain('chained')
  })
})

describe.skipIf(process.platform === 'win32')('polecenie w PATH', () => {
  const bin = path.join(home, '.local', 'bin')

  beforeEach(() => {
    fs.rmSync(bin, { recursive: true, force: true })
    fs.mkdirSync(bin, { recursive: true })
  })

  it('shim `skryba` sprzed aktualizacji dostaje nowy cel i pojawia się `skribly`', () => {
    fs.writeFileSync(
      path.join(bin, 'skryba'),
      "#!/bin/sh\n# Skryba Agent Workflow — polecenie skryba (wygenerowane przez aplikację)\nexec x '/old/cli/skryba.mjs'\n"
    )
    expect(shim.cliInstalled()).toBe(true)
    shim.refreshUserShim()
    for (const name of ['skryba', 'skribly']) {
      const text = fs.readFileSync(path.join(bin, name), 'utf8')
      expect(text).toContain('--skribly-cli "$@"')
      expect(text).not.toContain('skryba.mjs')
      expect(text).not.toContain('ELECTRON_RUN_AS_NODE')
    }
  })

  it('obcy plik `skryba` zostaje nietknięty', () => {
    fs.writeFileSync(path.join(bin, 'skryba'), '#!/bin/sh\necho moje\n')
    shim.refreshUserShim()
    expect(fs.readFileSync(path.join(bin, 'skryba'), 'utf8')).toContain('moje')
    expect(fs.existsSync(path.join(bin, 'skribly'))).toBe(false)
    expect(shim.cliInstalled()).toBe(false)
  })

  it('panel agenta ma obie nazwy polecenia', () => {
    const dir = must(shim.paneBinDir())
    expect(fs.existsSync(path.join(dir, 'skribly'))).toBe(true)
    expect(fs.existsSync(path.join(dir, 'skryba'))).toBe(true)
  })
})
