/*
 * The key pages and widths of a project's visual regression check, as kept in the project settings
 * (ProjectConfig.visualPages and visualWidths). The Audits view saves the list after a run so the next run starts from
 * it; these cleaners keep only what the check itself accepts: at most 20 distinct http or https addresses of a sane
 * length, and at most 6 distinct whole widths from 320 to 2560 px. summarizeVisual() turns a run into the short report
 * of `skribly visual check`: a compare run passes only when no page changed, failed or lacked a baseline, a baseline
 * run when no page failed.
 */
import type { VisualMode, VisualPageResult } from './types'

export const MAX_VISUAL_PAGES = 20
export const MAX_VISUAL_WIDTHS = 6

const isPage = (value: unknown): value is string =>
  typeof value === 'string' && value.length <= 2000 && URL.canParse(value) && /^https?:$/.test(new URL(value).protocol)

export function cleanVisualPages(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const pages = value.map((page) => (typeof page === 'string' ? page.trim() : page)).filter(isPage)
  return [...new Set(pages)].slice(0, MAX_VISUAL_PAGES)
}

export function cleanVisualWidths(value: unknown): number[] {
  if (!Array.isArray(value)) return []
  const widths = value.filter(
    (width): width is number => Number.isInteger(width) && (width as number) >= 320 && (width as number) <= 2560
  )
  return [...new Set(widths)].slice(0, MAX_VISUAL_WIDTHS)
}

export interface VisualSummary {
  mode: VisualMode
  passed: boolean
  counts: Record<VisualPageResult['status'], number>
  pages: Array<{
    url: string
    width: number
    status: VisualPageResult['status']
    ratio?: number
    areas?: number
    error?: string
  }>
}

export function summarizeVisual(results: VisualPageResult[], mode: VisualMode): VisualSummary {
  const counts: VisualSummary['counts'] = { baseline: 0, passed: 0, changed: 0, 'no-baseline': 0, failed: 0 }
  for (const result of results) counts[result.status]++
  const passed =
    mode === 'baseline' ? counts.failed === 0 : counts.changed + counts.failed + counts['no-baseline'] === 0
  return {
    mode,
    passed,
    counts,
    pages: results.map((result) => ({
      url: result.url,
      width: result.width,
      status: result.status,
      ...(result.diff ? { ratio: result.diff.ratio, areas: result.diff.areas.length } : {}),
      ...(result.error ? { error: result.error } : {})
    }))
  }
}
