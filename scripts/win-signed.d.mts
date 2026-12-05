/*
 * Types for scripts/win-signed.mjs.
 */
export interface SignedHash {
  sha512: string
  size: number
}
export function updateFeed(text: string, hashes: Record<string, SignedHash>): string
export function applySigned(signedDir: string, releaseDir: string): Promise<Record<string, SignedHash>>
