/*
 * Types for scripts/lib/i18n-scan.mjs.
 */
export interface ScanEntry {
  count: number
  files: Set<string>
}
export interface ScanResult {
  files: number
  found: Map<string, ScanEntry>
}
export function scanRenderer(root: string): ScanResult
export function scanMain(root: string): ScanResult
export function readDictionary(root: string): Record<string, string>
export function missingFrom(found: Map<string, ScanEntry>, dict: Record<string, string>): string[]
export function unusedKeys(root: string, dict: Record<string, string>): string[]
