/*
 * Codex CLI state-hook installer (W3-A-T14). Writes marked PermissionRequest
 * and Stop hooks into <home>/.codex/hooks.json non-destructively.
 */

import { join } from 'node:path'
import { installJsonHooks, uninstallJsonHooks, type HookInstallResult, type JsonHookSpec } from './common'

function codexSpec(homeDir: string, backupDir: string, command: string): JsonHookSpec {
  const agentDir = join(homeDir, '.codex')
  return {
    agentId: 'codex',
    agentDir,
    configPath: join(agentDir, 'hooks.json'),
    backupDir,
    events: {
      PermissionRequest: { type: 'command', command: `${command} waiting` },
      Stop: { type: 'command', command: `${command} finished` }
    }
  }
}

export function installCodexHooks(
  homeDir: string,
  backupDir: string,
  command: string,
  confirmed: boolean
): HookInstallResult {
  return installJsonHooks(codexSpec(homeDir, backupDir, command), { confirmed })
}

export function uninstallCodexHooks(homeDir: string, backupDir: string, command: string): HookInstallResult {
  return uninstallJsonHooks(codexSpec(homeDir, backupDir, command))
}
