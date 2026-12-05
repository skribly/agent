export interface DangerRule {
  p: string[]
  any?: string[]
  not?: string[]
}
export interface DangerGroupData {
  id: string
  rules: DangerRule[]
}
export const DANGER_GROUPS: DangerGroupData[]
export const DANGER_IDS: string[]
export function splitCommand(command: string): string[][]
export function classifyCommand(command: string, depth?: number): string | undefined
export function ruleTokens(rule: DangerRule): string[][]
export function classifyGitAction(command: string, depth?: number): string[]
