/*
 * Shared non-destructive JSON hook installer/uninstaller for W3-A-T14 (ADR 0007).
 * Never touches an agent whose config folder does not exist, refuses malformed
 * JSON without modifying the file, saves an exact byte backup before first edit,
 * makes repeated installs idempotent, and restores original bytes on uninstall.
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

export const HOOK_MARKER = 'skribly-agent-state-hook'

export type HookInstallResult =
  | { status: 'installed' | 'unchanged' | 'uninstalled'; configPath: string; backupPath?: string }
  | { status: 'skipped'; reason: 'not_installed' | 'not_confirmed'; configPath: string }
  | { status: 'warning'; reason: 'malformed_config'; configPath: string }

export type JsonHookSpec = {
  agentId: 'claude-code' | 'codex' | 'gemini' | 'cursor'
  agentDir: string
  configPath: string
  backupDir: string
  baseObject?: Record<string, unknown>
  events: Record<string, Record<string, unknown>>
}

function backupPathFor(spec: JsonHookSpec): string {
  return join(spec.backupDir, `${spec.agentId}.backup.json`)
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function installJsonHooks(spec: JsonHookSpec, options: { confirmed: boolean }): HookInstallResult {
  if (!existsSync(spec.agentDir)) {
    return { status: 'skipped', reason: 'not_installed', configPath: spec.configPath }
  }
  if (!options.confirmed) {
    return { status: 'skipped', reason: 'not_confirmed', configPath: spec.configPath }
  }

  let root: Record<string, unknown> = { ...spec.baseObject }
  const existed = existsSync(spec.configPath)

  if (existed) {
    try {
      const parsed: unknown = JSON.parse(readFileSync(spec.configPath, 'utf8'))
      if (!isPlainObject(parsed)) {
        return { status: 'warning', reason: 'malformed_config', configPath: spec.configPath }
      }
      root = parsed
    } catch {
      return { status: 'warning', reason: 'malformed_config', configPath: spec.configPath }
    }
  }

  const hooksObj = isPlainObject(root['hooks']) ? { ...(root['hooks'] as Record<string, unknown>) } : {}
  let changed = false

  for (const [eventName, entry] of Object.entries(spec.events)) {
    const existingList = Array.isArray(hooksObj[eventName]) ? [...(hooksObj[eventName] as unknown[])] : []
    const alreadyPresent = existingList.some((item) => isPlainObject(item) && item['_skriblyMarker'] === HOOK_MARKER)
    if (!alreadyPresent) {
      existingList.push({ ...entry, _skriblyMarker: HOOK_MARKER })
      hooksObj[eventName] = existingList
      changed = true
    }
  }

  if (!changed) {
    return { status: 'unchanged', configPath: spec.configPath }
  }

  const backupPath = backupPathFor(spec)
  if (existed && !existsSync(backupPath)) {
    mkdirSync(dirname(backupPath), { recursive: true })
    copyFileSync(spec.configPath, backupPath)
  }

  const next = { ...spec.baseObject, ...root, hooks: hooksObj }
  mkdirSync(dirname(spec.configPath), { recursive: true })
  writeFileSync(spec.configPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return { status: 'installed', configPath: spec.configPath, ...(existed ? { backupPath } : {}) }
}

export function uninstallJsonHooks(spec: JsonHookSpec): HookInstallResult {
  if (!existsSync(spec.configPath)) {
    return { status: 'unchanged', configPath: spec.configPath }
  }

  const backupPath = backupPathFor(spec)
  if (existsSync(backupPath)) {
    copyFileSync(backupPath, spec.configPath)
    unlinkSync(backupPath)
    return { status: 'uninstalled', configPath: spec.configPath }
  }

  let root: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(readFileSync(spec.configPath, 'utf8'))
    if (!isPlainObject(parsed)) {
      return { status: 'warning', reason: 'malformed_config', configPath: spec.configPath }
    }
    root = parsed
  } catch {
    return { status: 'warning', reason: 'malformed_config', configPath: spec.configPath }
  }

  if (!isPlainObject(root['hooks'])) {
    return { status: 'unchanged', configPath: spec.configPath }
  }

  const hooksObj = { ...(root['hooks'] as Record<string, unknown>) }
  for (const eventName of Object.keys(spec.events)) {
    if (!Array.isArray(hooksObj[eventName])) continue
    const filtered = (hooksObj[eventName] as unknown[]).filter(
      (item) => !(isPlainObject(item) && item['_skriblyMarker'] === HOOK_MARKER)
    )
    if (filtered.length === 0) {
      delete hooksObj[eventName]
    } else {
      hooksObj[eventName] = filtered
    }
  }

  const next = { ...root, hooks: hooksObj }
  writeFileSync(spec.configPath, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
  return { status: 'uninstalled', configPath: spec.configPath }
}
