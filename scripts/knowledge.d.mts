/*
 * Types for scripts/knowledge.mjs.
 */
export interface ExtensionPoint {
  id: string
  title: string
  what: string
  files: string[]
  docs: string
  how: string
}
export const PACK_DIR: string
export const SKILL_NAME: string
export const URI_PREFIX: string
export const EXTENSION_POINTS: ExtensionPoint[]
export function headerSentence(text: string): string
export function section(text: string, heading: string): string | null
export function render(root: string): Map<string, string>
export function onDisk(root: string): Map<string, string>
