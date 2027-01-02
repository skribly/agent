/*
 * Types for scripts/winget.mjs.
 */
export function hashOf(sums: string, name: string): string
export function manifests(version: string, sums: string, releaseDate: string): Record<string, string>
export function writeManifests(out: string, version: string, files: Record<string, string>): string
