/*
 * This service defines application defaults and reads and writes user settings.
 * It also normalizes legacy theme identifiers and accessibility preferences.
 *
 * A settings file from a build before the four sk-theme values and the sites' accessibility switches is migrated on the
 * first read (migrateSettings in shared/accessibility.ts) and written back at once, with the old values kept under
 * legacy.theme and legacy.accessibility. A failed write leaves the file as it was, and the same migration runs again on
 * the next start.
 */
import { normalizeShortText, normalizeTitleInstruction } from '@shared/short-text'
import { DEFAULT_ACCESSIBILITY, migrateSettings, normalizeAccessibility } from '@shared/accessibility'
import { DEFAULT_AGENT_GUARD, normalizeGuardSettings } from '@shared/agent-guard'
import { DEFAULT_COST, normalizeCost } from '@shared/cost'
import { DEFAULT_QUIET, normalizeQuiet } from '@shared/quiet'
import { parsePools } from '@shared/concurrency-pools'
import { queueLimit } from '@shared/start-queue'
import { DEFAULT_COMPACT_AT, normalizeCompactAt } from '@shared/compact'
import { DEFAULT_REMIND_DAYS, normalizeRemindDays } from '@shared/session-left'
import { normalizeSettleDays } from '@shared/session-settle'
import { normalizeStageModels } from '@shared/task-stages'
import { isThemeChoice } from '@shared/themes'
import type { Settings } from '@shared/types'
import { normalizeChannel } from '@shared/update-feed'
import { DEFAULT_EXPERIMENTAL, normalizeExperimental } from '@shared/settings-experimental'
import { DEFAULT_PROMPTS, normalizePrompts } from '@shared/prompt-suggest'
import { DEFAULT_PREFERENCES, normalizePreferences } from '@shared/preferences'
import { DEFAULT_HISTORY_CONSENT, normalizeHistoryConsent } from '@shared/history-consent'
import fs from 'node:fs'
import path from 'node:path'
import { LEGACY_THEME_PREFIX } from '../legacy'
import { dataDir, readJson, writeJson } from '../store'
import { registerLedgerPath } from './ledger'
import { registerNetworkSwitch } from './network'

export const DEFAULT_SETTINGS: Settings = {
  language: 'pl',
  theme: 'system',
  customThemes: false,
  lightTheme: 'builtin:skribly-light',
  darkTheme: 'builtin:skribly-dark',
  fontSize: 13,
  editor: 'vscode',
  notifications: true,
  quiet: DEFAULT_QUIET,
  tourDone: false,
  skillsRepoUrl: 'https://github.com/skribly/agent-skills.git',
  shareBrowserWithAgents: false,
  cdpPort: 9333,
  defaultAgent: 'claude',
  autoUpdate: true,
  autoUpdateAgents: false,
  updateChannel: 'stable',
  networkOff: false,
  maskPrivate: false,
  historyConsent: DEFAULT_HISTORY_CONSENT,
  historyTranscript: false,
  trackerWatch: true,
  systemCertificates: true,
  restoreSessions: true,
  keepSessions: false,
  settleAfterDays: 0,
  remindAfterDays: DEFAULT_REMIND_DAYS,
  settleMerged: false,
  worktreesDir: '',
  machines: [],
  controlApi: true,
  customAgents: [],
  docker: { enabled: true, notifyOn: ['crash', 'oom', 'unhealthy', 'restart-loop'] },
  agentGuard: DEFAULT_AGENT_GUARD,
  accessibility: DEFAULT_ACCESSIBILITY,
  stageModels: {},
  startQueueLimit: 2,
  compactAt: DEFAULT_COMPACT_AT,
  autoCompact: false,
  keepAwake: false,
  concurrencyPools: [],
  cost: DEFAULT_COST,
  experimental: DEFAULT_EXPERIMENTAL,
  prompts: DEFAULT_PROMPTS,
  ...DEFAULT_PREFERENCES
}

const renamedTheme = (id: string): string =>
  id.startsWith(LEGACY_THEME_PREFIX) ? `builtin:skribly-${id.slice(LEGACY_THEME_PREFIX.length)}` : id

const normalized = (settings: Settings): Settings => ({
  ...settings,
  ...normalizePreferences(settings),
  theme: isThemeChoice(settings.theme) ? settings.theme : DEFAULT_SETTINGS.theme,
  customThemes: settings.customThemes === true,
  updateChannel: normalizeChannel(settings.updateChannel),
  quiet: normalizeQuiet(settings.quiet),
  agentGuard: normalizeGuardSettings(settings.agentGuard),
  accessibility: normalizeAccessibility(settings.accessibility),
  stageModels: normalizeStageModels(settings.stageModels),
  startQueueLimit: queueLimit(settings.startQueueLimit),
  compactAt: normalizeCompactAt(settings.compactAt),
  autoCompact: settings.autoCompact === true,
  settleAfterDays: normalizeSettleDays(settings.settleAfterDays),
  remindAfterDays: normalizeRemindDays(settings.remindAfterDays),
  settleMerged: settings.settleMerged === true,
  autoUpdateAgents: settings.autoUpdateAgents === true,
  maskPrivate: settings.maskPrivate === true,
  keepAwake: settings.keepAwake === true,
  concurrencyPools: parsePools(settings.concurrencyPools),
  cost: normalizeCost(settings.cost),
  experimental: normalizeExperimental(settings.experimental),
  prompts: normalizePrompts(settings.prompts),
  historyConsent: normalizeHistoryConsent(settings.historyConsent),
  historyTranscript: settings.historyTranscript === true,
  shortText: normalizeShortText(settings.shortText),
  titleInstruction: normalizeTitleInstruction(settings.titleInstruction)
})

export function getSettings(): Settings {
  const saved = readJson('settings', DEFAULT_SETTINGS)
  const migrated = migrateSettings(saved)
  if (migrated) {
    try {
      writeJson('settings', normalized(migrated))
    } catch {}
  }
  const settings = migrated || saved
  return normalized({
    ...settings,
    lightTheme: renamedTheme(settings.lightTheme),
    darkTheme: renamedTheme(settings.darkTheme)
  })
}

const listeners = new Set<(settings: Settings) => void>()

export function onSettingsChange(listener: (settings: Settings) => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function setSettings(patch: Partial<Settings>): Settings {
  const next = { ...getSettings(), ...patch }
  const saved = writeJson('settings', normalized(next))
  listeners.forEach((listener) => listener(saved))
  return saved
}

export function settingsUnreadable(): boolean {
  let text: string
  try {
    text = fs.readFileSync(path.join(dataDir(), 'settings.json'), 'utf8')
  } catch (error) {
    const code = (error as NodeJS.ErrnoException)?.code
    return code !== undefined && code !== 'ENOENT'
  }
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)
  } catch {
    return true
  }
}

registerNetworkSwitch(() => getSettings().networkOff === true || settingsUnreadable())
registerLedgerPath(() => path.join(dataDir(), 'network-ledger.jsonl'))
