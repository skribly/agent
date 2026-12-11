/*
 * Claude Code state-hook installer (W3-A-T14). Writes marked Notification and
 * Stop hooks into <home>/.claude/settings.json without altering other settings.
 */

import { join } from 'node:path'
import { installJsonHooks, uninstallJsonHooks, type HookInstallResult, type JsonHookSpec } from './common'

function claudeSpec(homeDir: string, backupDir: string, command: string): JsonHookSpec {
  const agentDir = join(homeDir, '.claude')
  return {
    agentId: 'claude-code',
    agentDir,
    configPath: join(agentDir, 'settings.json'),
    backupDir,
    events: {
      Notification: { matcher: '', hooks: [{ type: 'command', command: `${command} waiting` }] },
      Stop: { matcher: '', hooks: [{ type: 'command', command: `${command} finished` }] }
    }
  }
}

export function installClaudeHooks(
  homeDir: string,
  backupDir: string,
  command: string,
  confirmed: boolean
): HookInstallResult {
  return installJsonHooks(claudeSpec(homeDir, backupDir, command), { confirmed })
}

export function uninstallClaudeHooks(homeDir: string, backupDir: string, command: string): HookInstallResult {
  return uninstallJsonHooks(claudeSpec(homeDir, backupDir, command))
}
