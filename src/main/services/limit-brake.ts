/*
 * Shared main-process reader for the automatic limit brake.
 *
 * Reads Claude's subscription limits through `readPlanLimits` from plan-limits.ts with the same environment shape as
 * ipc.ts, checks `settings.cost.brake`, and applies the pure `limitHold` rule from shared/limit-brake.ts. A failed read
 * never holds and never throws. Also forwards plan-limits reads made for the title bar and settings changes to waiting
 * consumers (the start queue and paused pipeline steps) without adding any polling.
 */
import os from 'node:os'
import path from 'node:path'
import { app } from 'electron'
import { limitHold, type LimitHold } from '@shared/limit-brake'
import type { PlanLimitsReport } from '@shared/plan-limits'
import { dataDir } from '../store'
import { nodeOnPath } from './agent-guard'
import { readPlanLimits, type LimitsEnv } from './plan-limits'
import { getSettings, onSettingsChange } from './settings'

const listeners = new Set<() => void>()
let watchingSettings = false

function hooksSource(): string {
  return app.isPackaged ? path.join(process.resourcesPath, 'hooks') : path.join(app.getAppPath(), 'resources', 'hooks')
}

export function limitsEnv(now?: number): LimitsEnv {
  return {
    home: os.homedir(),
    env: process.env,
    dataDir: dataDir(),
    hooksSource: hooksSource(),
    now: () => (now === undefined ? new Date() : new Date(now)),
    nodeAvailable: () => nodeOnPath(process.env)
  }
}

export function notifyBrakeTriggers(): void {
  const snapshot = Array.from(listeners)
  for (const listener of snapshot) listener()
}

function watchSettings(): void {
  if (watchingSettings) return
  watchingSettings = true
  onSettingsChange(() => notifyBrakeTriggers())
}

export function onBrakeTrigger(listener: () => void): () => void {
  watchSettings()
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function readAppPlanLimits(codexRoots: readonly string[] = []): PlanLimitsReport {
  const report = readPlanLimits(limitsEnv(), codexRoots)
  notifyBrakeTriggers()
  return report
}

export function claudeHold(agent = 'claude', now?: number): LimitHold | undefined {
  if (agent !== 'claude' || getSettings().cost.brake === false) return undefined
  const at = now ?? Date.now()
  try {
    const report = readPlanLimits(limitsEnv(at), [])
    const claude = report.agents.find((a) => a.agent === 'claude')
    return limitHold(claude, at, agent)
  } catch {
    return undefined
  }
}
