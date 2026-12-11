/*
 * Gemini CLI state-hook installer (W3-A-T14). Writes marked Notification and
 * SessionEnd hooks into <home>/.gemini/settings.json non-destructively.
 */

import { join } from 'node:path'
import { installJsonHooks, uninstallJsonHooks, type HookInstallResult, type JsonHookSpec } from './common'

function geminiSpec(homeDir: string, backupDir: string, command: string): JsonHookSpec {
  const agentDir = join(homeDir, '.gemini')
  return {
    agentId: 'gemini',
    agentDir,
    configPath: join(agentDir, 'settings.json'),
    backupDir,
    events: {
      Notification: { matcher: '', hooks: [{ type: 'command', command: `${command} waiting` }] },
      SessionEnd: { matcher: '', hooks: [{ type: 'command', command: `${command} finished` }] }
    }
  }
}

export function installGeminiHooks(
  homeDir: string,
  backupDir: string,
  command: string,
  confirmed: boolean
): HookInstallResult {
  return installJsonHooks(geminiSpec(homeDir, backupDir, command), { confirmed })
}

export function uninstallGeminiHooks(homeDir: string, backupDir: string, command: string): HookInstallResult {
  return uninstallJsonHooks(geminiSpec(homeDir, backupDir, command))
}
