/*
 * Helpers of the transfer tests: a made-up data folder with a plain-file TransferEnv (so nothing touches Electron or
 * the real home folder) and a made-up home folder.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { TransferEnv } from '../../src/main/services/transfer/archive'

export const tmp = (prefix: string): string => fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), `${prefix}-`))

export function makeEnv(
  dir: string,
  extra: Partial<TransferEnv> = {}
): TransferEnv & { settings: Record<string, unknown> } {
  const settings: Record<string, unknown> = {
    language: 'pl',
    fontSize: 14,
    controlApi: false,
    customAgents: [],
    networkOff: false
  }
  const file = (name: string): string => path.join(dir, `${name}.json`)
  return {
    settings,
    dir,
    read: <T>(name: string, fallback: T): T => {
      try {
        return JSON.parse(fs.readFileSync(file(name), 'utf8')) as T
      } catch {
        return fallback
      }
    },
    write: (name, value) => fs.writeFileSync(file(name), JSON.stringify(value)),
    appVersion: '9.9.9',
    platform: 'test',
    now: () => new Date('2026-11-11T10:00:00Z'),
    knownAgent: (id) => ['claude', 'codex', 'cursor', 'gemini', 'opencode', 'copilot'].includes(id),
    getSettings: () => settings,
    setSettings: (patch) => void Object.assign(settings, patch),
    pipelines: () => {
      try {
        return JSON.parse(fs.readFileSync(file('pipelines'), 'utf8'))
      } catch {
        return []
      }
    },
    ...extra
  }
}

export const put = (file: string, text: string): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, text)
}
