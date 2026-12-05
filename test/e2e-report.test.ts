/*
 * Tests of the end-to-end report reader (src/shared/e2e-report.ts): it counts the rows of the report table by
 * result in Polish and English, skips the header, the separator and rows with an unknown result, keeps the
 * screenshot path, and gives zeros for a report without a table.
 */
import { describe, expect, it } from 'vitest'
import { E2E_TABLE_HEADER, parseE2eReport } from '../src/shared/e2e-report'

const report = [
  '# Testy e2e SKLEP-1',
  '',
  E2E_TABLE_HEADER,
  '| --- | --- | --- | --- |',
  '| Koszyk pokazuje sumę | `e2e/cart.spec.ts` › suma | **zaliczony** | `drafts/e2e/cart.png` |',
  '| Kod rabatowy | e2e/cart.spec.ts › rabat | niezaliczony | drafts/e2e/rabat.png |',
  '| Płatność | — | nie uruchomiony | |',
  '| Mail | e2e/mail.spec.ts | Passed | |',
  '| Coś | x | może | |'
].join('\n')

describe('parseE2eReport', () => {
  it('counts the rows by result', () => {
    const summary = parseE2eReport(report)
    expect(summary).toMatchObject({ passed: 2, failed: 1, notRun: 1 })
    expect(summary.rows).toHaveLength(4)
  })

  it('keeps the criterion, the test and the screenshot path', () => {
    expect(parseE2eReport(report).rows[0]).toEqual({
      criterion: 'Koszyk pokazuje sumę',
      test: '`e2e/cart.spec.ts` › suma',
      result: 'passed',
      shot: 'drafts/e2e/cart.png'
    })
    expect(parseE2eReport(report).rows[2].shot).toBeUndefined()
  })

  it('gives zeros for a report without a table', () => {
    expect(parseE2eReport('Brak kryteriów akceptacji w TASK.md i SPEC.md.')).toEqual({
      rows: [],
      passed: 0,
      failed: 0,
      notRun: 0
    })
  })
})
