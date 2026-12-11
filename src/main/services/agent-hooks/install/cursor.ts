/*
 * Cursor state-hook installer (W3-A-T14). Writes a marked stop hook into
 * <home>/.cursor/hooks.json (version 1) without altering existing hooks.
 */

import { join } from 'node:path'
import { installJsonHooks, uninstallJsonHooks, type HookInstallResult, type JsonHookSpec } from './common'

function cursorSpec(homeDir: string, backupDir: string, command: string): JsonHookSpec {
  const agentDir = join(homeDir, '.cursor')
  return {
    agentId: 'cursor',
    agentDir,
    configPath: join(agentDir, 'hooks.json'),
    backupDir,
    baseObject: { version: 1 },
    events: {
      stop: { command: `${command} finished` }
    }
  }
}

export function installCursorHooks(
  homeDir: string,
  backupDir: string,
  command: string,
  confirmed: boolean
): HookInstallResult {
  return installJsonHooks(cursorSpec(homeDir, backupDir, command), { confirmed })
}

export function uninstallCursorHooks(homeDir: string, backupDir: string, command: string): HookInstallResult {
  return uninstallJsonHooks(cursorSpec(homeDir, backupDir, command))
}
