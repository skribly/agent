import type { ChildProcess } from 'node:child_process'

export const REGISTRY: string
export const INSTALL_SUBCOMMANDS: string[]
export function isPlainRange(spec: unknown): boolean
export function parsePackageArg(arg: string): { name: string; range: string } | undefined
export function checkInstall(options: { folder: string; program: string; args: string[] }): string[]
export function installArgs(args: string[], registry?: string): string[]
export function installEnv(options: {
  temp: string
  nodeDir: string
  platform?: NodeJS.Platform
  source?: Record<string, string | undefined>
  registry?: string
}): Record<string, string>
export function linksOutside(folder: string): string[]
export function runInstall(options: {
  folder: string
  program: string
  args: string[]
  env?: Record<string, string | undefined>
  platform?: NodeJS.Platform
  node?: string
  registry?: string
  timeoutMs?: number
  stdio?: 'pipe' | 'inherit'
  onChild?: (child: ChildProcess) => void
}): Promise<{ code: number; stdout: string; stderr: string; timedOut: boolean }>
