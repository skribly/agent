export interface BuildRules {
  folder: string
  network: boolean
  real?: (p: string) => string
}
export interface Verdict {
  allow: boolean
  ask: boolean
  reason: string
}
export const REASON: Record<string, string>
export function resolveIn(cwd: string, p: string): string | undefined
export function within(rules: BuildRules, target: string | undefined): boolean
export function inside(folder: string, target: string | undefined): boolean
export function isConfigPath(folder: string, target: string): boolean
export function judgePath(rules: BuildRules, target: string, cwd?: string): Verdict
export function judgeCommand(rules: BuildRules, command: string, cwd?: string): Verdict
export function judgeTool(rules: BuildRules, call: unknown): Verdict
export function wrapCommand(rules: BuildRules, command: string, cwd?: string, prefix?: string[]): string | undefined
