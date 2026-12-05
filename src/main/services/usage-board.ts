/*
 * The usage board behind the usage window: token use per day, agent and project for a chosen period, and the
 * statement of which agents could be measured at all. It joins the incremental reader of usage.ts with the
 * projects and agents the app knows, and writes the visible table to a CSV file chosen in a save dialog.
 * Nothing runs on its own: the board is read only when the renderer asks for it. The first read asks once per
 * agent for consent to open that agent's history files, and skips an agent without a yes.
 */
import { BrowserWindow, dialog } from 'electron'
import fs from 'node:fs'
import type { UsageBoard } from '@shared/types'
import { BOARD_PERIODS, DEFAULT_PERIOD, buildCoverage, lastDays, localDay } from '@shared/usage'
import { withheldAgents, usageRootsFor } from '@shared/history-consent'
import { AGENTS } from './agents'
import { ensureHistoryConsent } from './history-consent'
import { currentPrices } from './cost'
import { listProjects } from './projects'
import { mt } from './ui-language'
import { usageBoardRows } from './usage'

export async function usageBoard(period: number): Promise<UsageBoard> {
  const days = (BOARD_PERIODS as readonly number[]).includes(period) ? period : DEFAULT_PERIOD
  const projects = listProjects().map((p) => ({ name: p.name, path: p.path }))
  const consent = await ensureHistoryConsent({ ask: true })
  const data = await usageBoardRows(days, projects, currentPrices(), usageRootsFor(consent))
  const keys = data.days.length ? data.days : lastDays(days, localDay(Date.now(), data.timeZone))
  return {
    period: days,
    from: keys[0],
    to: keys[keys.length - 1],
    timeZone: data.timeZone,
    rows: data.rows,
    coverage: buildCoverage(
      AGENTS.map((a) => a.id),
      { ...data, withheld: withheldAgents(consent) }
    )
  }
}

export async function usageBoardExport(csv: string): Promise<string | null> {
  if (typeof csv !== 'string' || !csv || csv.length > 20_000_000) throw new Error('Nie ma tabeli do zapisania.')
  const options = {
    title: mt('Eksport zużycia tokenów'),
    defaultPath: `skribly-usage-${localDay(Date.now())}.csv`,
    filters: [{ name: 'CSV', extensions: ['csv'] }]
  }
  const win = BrowserWindow.getFocusedWindow()
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  fs.writeFileSync(result.filePath, csv)
  return result.filePath
}
