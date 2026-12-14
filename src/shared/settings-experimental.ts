/*
 * The switches of Settings → Eksperymentalne: features that pass their tests but could not be tried against the real
 * tool they depend on, so they stay hidden until the person turns them on. Every switch is off by default.
 *
 * - codexGuard: the command guard for Codex. The format of the Codex rules file follows the Codex documentation and
 *   was not checked against an installed Codex. Off: the guard shows no Codex card (unless rules written earlier are
 *   still in place, so they can be removed) and the main process drops Codex from every preview and apply.
 * - wslPanes: panes of a Windows project inside a WSL distribution. It could not be tried on a real WSL. Off: the
 *   project setting is not shown (unless a project already has it on) and the panes start in Windows.
 * - sessionMcp: every Claude Code, Codex and GitHub Copilot CLI session the app starts (pane, chat, pipeline) gets the Skribly MCP server through its own flags
 *   (src/shared/session-mcp.ts). The flags follow the agents' documentation and were not tried against installed
 *   agents. Off: sessions start with their own configuration only.
 *
 * The module is pure, so both processes and the tests use the same rules. .docs/reference/settings.md lists the
 * switches; a new one goes there and into CHANGELOG.md.
 */
import type { AgentGuardDraft, GuardAgent } from './agent-guard'
import type { WslSetting } from './wsl'

export type ExperimentalId = 'codexGuard' | 'wslPanes' | 'sessionMcp'
export type ExperimentalSettings = Record<ExperimentalId, boolean>

export interface ExperimentalFeature {
  id: ExperimentalId
  setting: `experimental.${ExperimentalId}`
  title: string
  text: string
}

export const EXPERIMENTAL_FEATURES: readonly ExperimentalFeature[] = [
  {
    id: 'codexGuard',
    setting: 'experimental.codexGuard',
    title: 'Strażnik poleceń dla Codexa',
    text: 'Strażnik poleceń może zapisać reguły w pliku reguł Codexa (~/.codex/rules/skribly.rules). Format reguł nie został sprawdzony na zainstalowanym Codeksie.'
  },
  {
    id: 'wslPanes',
    setting: 'experimental.wslPanes',
    title: 'Panele w WSL (Windows)',
    text: 'Ustawienia projektu pokazują opcję uruchamiania paneli w dystrybucji WSL. Nie zostało to sprawdzone na prawdziwym WSL.'
  },
  {
    id: 'sessionMcp',
    setting: 'experimental.sessionMcp',
    title: 'Serwer MCP Skribly w każdym panelu agenta',
    text: 'Każda sesja Claude Code, Codexa i GitHub Copilot CLI uruchomiona z aplikacji — panel, czat albo potok — dostaje serwer MCP Skribly (skribly mcp, tylko do odczytu) przez własne flagi, bez zmiany plików konfiguracji agentów. Flagi nie zostały sprawdzone na zainstalowanych agentach.'
  }
]

export const DEFAULT_EXPERIMENTAL: ExperimentalSettings = { codexGuard: false, wslPanes: false, sessionMcp: false }

export function normalizeExperimental(value: unknown): ExperimentalSettings {
  const raw = (value && typeof value === 'object' ? value : {}) as Partial<Record<string, unknown>>
  return { codexGuard: raw.codexGuard === true, wslPanes: raw.wslPanes === true, sessionMcp: raw.sessionMcp === true }
}

const hiddenAgent = (id: GuardAgent, on: ExperimentalSettings): boolean => id === 'codex' && !on.codexGuard

export function guardAgentsShown<T extends { id: GuardAgent; installed: boolean }>(
  agents: T[],
  on: ExperimentalSettings
): T[] {
  return agents.filter((a) => a.installed || !hiddenAgent(a.id, on))
}

export function guardDraftAllowed(draft: AgentGuardDraft, on: ExperimentalSettings): AgentGuardDraft {
  return { ...draft, agents: draft.agents.filter((a) => !hiddenAgent(a, on)) }
}

export const wslAllowed = (on: ExperimentalSettings, setting: WslSetting | undefined): boolean =>
  on.wslPanes && Boolean(setting?.enabled)

export const wslSettingShown = (on: ExperimentalSettings, setting: WslSetting | undefined): boolean =>
  on.wslPanes || Boolean(setting?.enabled)
