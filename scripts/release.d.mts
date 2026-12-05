/*
 * Types for scripts/release.mjs.
 */
export interface FixedName {
  system: 'macOS' | 'Windows' | 'Linux'
  what: string
  fixed: string
  versioned: string
}
export const RELEASE_OWNER: string
export const RELEASE_REPO: string
export const RELEASE_HOME: string
export const LATEST_DOWNLOAD: string
export const FIXED: readonly FixedName[]
export const FEEDS: readonly string[]
export const MAC_ZIPS: readonly string[]
export const SUMS: string
export function requiredFiles(version: string): string[]
export function isPrerelease(tag: string): boolean
export function checkTag(input: { tag: string; version: string; onMain: boolean }): string[]
export function prepareFiles(dir: string, version: string): string[]
export function fixedTable(): string
