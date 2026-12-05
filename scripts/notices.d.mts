/*
 * Types for scripts/notices.mjs.
 */
export interface NoticePackage {
  name: string
  version: string
  licence: string
  text?: string
  textFrom?: string
}
export interface Notices {
  shipped: NoticePackage[]
  built: NoticePackage[]
}
export const NOTICES_FILE: string
export function runtimeNames(root: string): string[]
export function importedNames(root: string): string[]
export function bundledKeys(root: string, roots: string[]): string[]
export function collect(root: string): Notices
export function render(notices: Notices): string
