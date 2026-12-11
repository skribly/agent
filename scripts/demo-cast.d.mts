/*
 * Types for scripts/demo-cast.mjs.
 */
export const root: string
export const CAST_COPY: string
export function coreDir(argv?: string[], env?: Record<string, string | undefined>): string
export function castSourceOf(dir: string): string
export function readCoreCast(dir: string): Promise<Record<string, unknown>>
export function readCopy(): { people: Array<{ id: string }> } & Record<string, unknown>
