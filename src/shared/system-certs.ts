/*
 * Pure helper for the system certificate store: the bundled roots first, then the system's, each certificate once
 * (compared without whitespace differences), so the list stays stable however often it is applied.
 */

const key = (pem: string): string => pem.replace(/\s+/g, '')

export function mergeCertificates(bundled: string[], system: string[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const pem of [...bundled, ...system]) {
    if (typeof pem !== 'string' || !pem.includes('BEGIN CERTIFICATE')) continue
    const k = key(pem)
    if (seen.has(k)) continue
    seen.add(k)
    out.push(pem)
  }
  return out
}
