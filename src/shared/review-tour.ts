/*
 * Builds the prompt for an agent-written review tour of a pull request and reads the tour back.
 * It is used by the main process, which runs a read-only headless agent on the diff, and by the pull requests panel.
 *
 * A tour is a short ordered list of stops: a file (optionally with a line), and what to look at there. Stops that
 * name a file the pull request does not touch are kept but flagged, so a made-up path is visible to the reviewer.
 */
import type { PullRequestDetail } from './pull-request'

export interface TourStop {
  file?: string
  line?: number
  note: string
  known: boolean
}

export const MAX_DIFF = 60_000
export const MAX_STOPS = 12

export function tourPrompt(detail: PullRequestDetail, diff: string, guide?: string): string {
  const cut = diff.length > MAX_DIFF ? `${diff.slice(0, MAX_DIFF)}\n[… diff obcięty]` : diff
  return [
    'Napisz krótką trasę recenzji tego pull requesta dla człowieka, który go przegląda.',
    'Nie zmieniaj plików i niczego nie uruchamiaj. Odpowiedz tylko listą numerowaną, 3–10 punktów, w kolejności czytania.',
    'Każdy punkt w formacie: `ścieżka/pliku:linia` — co sprawdzić i dlaczego. Najpierw miejsca ryzykowne.',
    guide ? `Przewodnik recenzji projektu:\n${guide}` : '',
    `Tytuł: ${detail.title}`,
    detail.body ? `Opis:\n${detail.body}` : '',
    `Pliki: ${detail.files.map((f) => f.path).join(', ')}`,
    `Diff:\n${cut}`
  ]
    .filter(Boolean)
    .join('\n\n')
}

const ITEM = /^\s*(?:\d+[.)]|[-*])\s+(.*)$/
const LOC = /^[`*]*([\w./@-]+\.[\w-]+|[\w./@-]+\/[\w.-]+)(?::(\d+))?[`*]*\s*(?:[—–:-]\s*)?(.*)$/

export function parseTour(text: string, files: string[]): TourStop[] {
  const known = new Set(files)
  const stops: TourStop[] = []
  for (const raw of text.split('\n')) {
    const m = ITEM.exec(raw)
    if (!m?.[1]) continue
    const item = m[1].trim()
    const loc = LOC.exec(item)
    if (loc?.[1] && loc[3]) {
      const file = loc[1]
      const line = loc[2] ? Number(loc[2]) : undefined
      stops.push({ file, ...(line ? { line } : {}), note: loc[3].trim(), known: known.has(file) })
    } else stops.push({ note: item, known: true })
    if (stops.length >= MAX_STOPS) break
  }
  return stops
}

export function tourText(stops: TourStop[]): string {
  return stops
    .map((s, i) => `${i + 1}. ${s.file ? `\`${s.file}${s.line ? `:${s.line}` : ''}\` — ` : ''}${s.note}`)
    .join('\n')
}
