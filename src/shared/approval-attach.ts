/*
 * Builds the short message that follows an approval answer when the person attached files as evidence.
 * It is used by the approval bar, which sends the answer keys first and then this text into the same session.
 *
 * Paths with spaces or quotes are quoted so an agent can read each one back as a single path.
 */

export const MAX_ATTACHED = 8

export function quotePath(p: string): string {
  return /[\s"'`]/.test(p) ? JSON.stringify(p) : p
}

export function addAttached(current: string[], picked: string[]): string[] {
  const out = [...current]
  for (const p of picked) if (p && !out.includes(p) && out.length < MAX_ATTACHED) out.push(p)
  return out
}

export function approvalNote(paths: string[], kind: 'yes' | 'always' | 'no'): string {
  const files = paths.filter(Boolean).map(quotePath)
  if (!files.length) return ''
  const lead =
    kind === 'no'
      ? 'Odmówiłem. Powód i materiał w załączonych plikach'
      : 'Zgoda. Dodatkowy materiał do tej decyzji w załączonych plikach'
  return `${lead}: ${files.join(' ')}`
}

export function fileLabel(p: string): string {
  return p.split(/[\\/]/).pop() || p
}
