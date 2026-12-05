/*
 * Types for scripts/lib/network-scan.mjs.
 */
export interface SheetEntry {
  id: string
  files: readonly string[]
}
export interface Sheet {
  NETWORK_CALLS: readonly SheetEntry[]
  LOCAL_LISTENERS: readonly SheetEntry[]
  FOLDER_USES: readonly SheetEntry[]
}
export function scanSources(root: string, sheet?: Sheet): string[]
export function withoutComments(code: string): string
