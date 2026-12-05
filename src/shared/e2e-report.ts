/*
 * Reads the end-to-end test report that the e2e task stage writes to `drafts/e2e.md` (src/shared/task-stages.ts). The
 * report is a Markdown table with one row per acceptance criterion: criterion, test, result, screenshot. The result is
 * one of "zaliczony", "niezaliczony" or "nie uruchomiony" (the English "passed", "failed" and "not run" are accepted
 * too), so the task view can count them without trusting any other part of the text. Rows with another result, the
 * header and the separator are skipped; a person may edit the draft freely and the summary follows.
 */

export type E2eResult = 'passed' | 'failed' | 'not-run'

export interface E2eRow {
  criterion: string
  test: string
  result: E2eResult
  shot?: string
}

export interface E2eSummary {
  rows: E2eRow[]
  passed: number
  failed: number
  notRun: number
}

export const E2E_TABLE_HEADER = '| Kryterium | Test | Wynik | Zrzut |'

const RESULTS: Record<string, E2eResult> = {
  zaliczony: 'passed',
  passed: 'passed',
  niezaliczony: 'failed',
  failed: 'failed',
  'nie uruchomiony': 'not-run',
  'not run': 'not-run'
}

const cellsOf = (line: string): string[] =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((cell) => cell.trim())

const plain = (cell: string): string => cell.replace(/[*_`]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

export function parseE2eReport(text: string): E2eSummary {
  const rows: E2eRow[] = []
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim().startsWith('|')) continue
    const cells = cellsOf(line)
    const result = cells.length >= 3 ? RESULTS[plain(cells[2])] : undefined
    if (!result) continue
    const shot = cells[3]?.replace(/^`|`$/g, '').trim()
    rows.push({ criterion: cells[0], test: cells[1], result, ...(shot ? { shot } : {}) })
  }
  return {
    rows,
    passed: rows.filter((row) => row.result === 'passed').length,
    failed: rows.filter((row) => row.result === 'failed').length,
    notRun: rows.filter((row) => row.result === 'not-run').length
  }
}
