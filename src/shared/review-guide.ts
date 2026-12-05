/*
 * The review guide shown on a pull request: the first of a short list of Markdown files in the project, or a default
 * checklist when none of those files is present. Nothing here talks to the network or to the file system.
 */
export const REVIEW_GUIDE_PATHS = ['.skribly/review-guide.md', '.docs/review-guide.md'] as const

export const DEFAULT_REVIEW_GUIDE =
  '## Przewodnik recenzji\n\n- [ ] Tytuł i opis mówią, co się zmienia i dlaczego\n- [ ] Zakres jest mały i nic zbędnego nie wchodzi do diffu\n- [ ] Testy albo uzasadnienie, czemu ich nie ma\n- [ ] Brak sekretów, tokenów i prywatnych ścieżek\n- [ ] Dokumentacja i changelog są uzupełnione, jeśli trzeba\n'

export interface ReviewGuide {
  path?: string
  text: string
  fallback: boolean
}

export function pickReviewGuide(files: Record<string, string>, fallback = DEFAULT_REVIEW_GUIDE): ReviewGuide {
  for (const rel of REVIEW_GUIDE_PATHS) {
    const text = files[rel]
    if (typeof text === 'string' && text.trim()) return { path: rel, text, fallback: false }
  }
  return { text: fallback, fallback: true }
}
