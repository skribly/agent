/*
 * Per-agent consent before the app reads an agent's history files, shared by the main process, the renderer and the
 * tests. No Node and no Electron: only the shape of the stored answers and the roots those answers allow.
 *
 * The usage board, the cost estimate and the session list read the session files of Claude Code, Codex and Copilot CLI.
 * Each agent is asked once, the answer is kept in Settings.historyConsent, and an agent without a yes is not read.
 * The privacy page shows every answer and can change it. A missing or malformed value is treated as not yet asked.
 */
import { HISTORY_AGENTS } from './history'
import type { AgentId } from './types'

export type HistoryAgent = (typeof HISTORY_AGENTS)[number]
export type HistoryConsent = { [K in HistoryAgent]?: boolean }

export const DEFAULT_HISTORY_CONSENT: HistoryConsent = {}

export function normalizeHistoryConsent(value: unknown): HistoryConsent {
  const out: HistoryConsent = {}
  if (!value || typeof value !== 'object') return out
  const rec = value as Record<string, unknown>
  for (const id of HISTORY_AGENTS) {
    if (rec[id] === true) out[id] = true
    else if (rec[id] === false) out[id] = false
  }
  return out
}

export const consentState = (consent: HistoryConsent, agent: AgentId): 'allowed' | 'refused' | 'unasked' =>
  consent[agent as HistoryAgent] === true ? 'allowed' : consent[agent as HistoryAgent] === false ? 'refused' : 'unasked'

export const readsAny = (consent: HistoryConsent | undefined): boolean =>
  HISTORY_AGENTS.some((agent) => consentState(normalizeHistoryConsent(consent), agent) === 'allowed')

export const withheldAgents = (consent: HistoryConsent): HistoryAgent[] =>
  HISTORY_AGENTS.filter((id) => consent[id] !== true)

export function usageRootsFor(consent: HistoryConsent): {
  claudeRoots: string[] | undefined
  codexRoots: string[] | undefined
  copilotRoots: string[] | undefined
} {
  return {
    claudeRoots: consent.claude === true ? undefined : [],
    codexRoots: consent.codex === true ? undefined : [],
    copilotRoots: consent.copilot === true ? undefined : []
  }
}

export function historyRootsFor<T extends { claude: string[]; codex: string[]; copilot: string[] }>(
  consent: HistoryConsent,
  defaults: T
): T {
  return {
    ...defaults,
    claude: consent.claude === true ? defaults.claude : [],
    codex: consent.codex === true ? defaults.codex : [],
    copilot: consent.copilot === true ? defaults.copilot : []
  }
}
