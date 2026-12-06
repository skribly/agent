import type { ChildProcess } from 'node:child_process'

export type SandboxKind = 'macos' | 'bubblewrap' | 'none'
export type NoSandboxReason = 'windows' | 'missing' | 'broken' | 'unsupported'
export interface DetectedSandbox {
  kind: SandboxKind
  reason?: NoSandboxReason
  tool?: string
  prlimit?: string
  pasta?: string
}
export interface RunPlan {
  file: string
  args: string[]
  env: Record<string, string>
  cwd: string
}
export interface ResolvedCommand {
  argv: string[]
  node: string
  read: string[]
  exec: string[]
}
export interface SandboxRunResult {
  code: number
  stdout: string
  stderr: string
  timedOut: boolean
  sandbox: DetectedSandbox
}
export const RUN_TIMEOUT_MS: number
export const INSTALL_TIMEOUT_MS: number
export const HEAP_MB: number
export const ADDRESS_SPACE_MB: number
export const OUTPUT_LIMIT: number
export const SANDBOX_LABEL: Record<SandboxKind, string>
export function isInstall(program: string, args: string[]): boolean
export function whichSync(
  program: string,
  env?: Record<string, string | undefined>,
  platform?: NodeJS.Platform
): string | undefined
export function detectSandbox(options?: {
  platform?: NodeJS.Platform
  find?: (name: string) => string | undefined
  exists?: (p: string) => boolean
  probe?: (file: string, args: string[]) => boolean
}): DetectedSandbox
export function macProfile(options: {
  folder: string
  temp: string
  read?: string[]
  exec?: string[]
  execDirs?: string[]
  network?: boolean
}): string
export function bwrapArgs(options: {
  folder: string
  temp: string
  cwd: string
  read?: string[]
  routed?: boolean
  exists?: (p: string) => boolean
}): string[]
export function sandboxEnv(options: {
  temp: string
  nodeDir: string
  platform?: NodeJS.Platform
  source?: Record<string, string | undefined>
  heapMb?: number
}): Record<string, string>
export function resolveCommand(
  program: string,
  args: string[],
  options?: { node?: string; platform?: NodeJS.Platform; env?: Record<string, string | undefined>; home?: string }
): ResolvedCommand
export function planRun(options: {
  sandbox: DetectedSandbox
  folder: string
  temp: string
  cwd?: string
  program: string
  args?: string[]
  network?: boolean
  platform?: NodeJS.Platform
  env?: Record<string, string | undefined>
  node?: string
  heapMb?: number
  addressSpaceMb?: number
  home?: string
}): RunPlan
export function killTree(child: ChildProcess, platform?: NodeJS.Platform): void
export function runPlan(
  plan: RunPlan,
  options?: {
    timeoutMs?: number
    stdio?: 'pipe' | 'inherit'
    platform?: NodeJS.Platform
    onChild?: (child: ChildProcess) => void
  }
): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean }>
export function makeRunFolder(): string
export function runSandboxed(options: {
  folder: string
  cwd?: string
  program: string
  args?: string[]
  network?: boolean
  sandbox?: DetectedSandbox
  timeoutMs?: number
  stdio?: 'pipe' | 'inherit'
  node?: string
  env?: Record<string, string | undefined>
  platform?: NodeJS.Platform
  onChild?: (child: ChildProcess) => void
  home?: string
}): Promise<SandboxRunResult>
export const PASTA_ARGS: string[]
export const PASTA_DNS: string
export const NO_ROUTE: string
export function withoutScripts(program: string, args: string[]): string[]
export function checkReadRoots(roots: string[], home?: string): string[]
export function chooseSandbox(
  promised: { kind: SandboxKind; reason?: NoSandboxReason } | undefined,
  fresh: DetectedSandbox
): { sandbox?: DetectedSandbox; refuse?: string }
