/*
 * Types for scripts/release-notes.mjs.
 */
export const INSTALL_NOTES: readonly string[]
export function changelogSection(changelog: string, version: string): string
export function releaseNotes(changelog: string, version: string, summary?: string): string
