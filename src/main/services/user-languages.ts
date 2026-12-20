/*
 * User languages: the translations a user added or fixed in Settings, "Translate the Agent".
 *
 * They live in user-languages.json in the data folder, never in the app bundle, so an update keeps them. A save is
 * checked against en.json with the same check the shipped files pass (src/shared/i18n-check.ts): only texts with the
 * right placeholders and plural forms are kept, a key the source no longer has is dropped, and a language with a
 * problem the user must fix is refused with the list of problems. A partial language is fine, English fills the gaps.
 * A finished translation file is written where the user picks in a save dialog.
 */
import { BrowserWindow, dialog } from 'electron'
import fs from 'node:fs'
import { checkTranslation, hasErrors } from '@shared/i18n-check'
import { isLangCode } from '@shared/i18n'
import type { UserLanguage } from '@shared/types'
import en from '../../renderer/src/i18n/en.json'
import { readJson, writeJson } from '../store'

const FILE = 'user-languages'
const source = en as Record<string, string>
const FROM = new Set<UserLanguage['from']>(['shipped', 'machine', 'file', 'new'])

function clipUnits(text: string, max: number): string {
  const cut = text.slice(0, max)
  const last = cut.charCodeAt(cut.length - 1)
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut
}

const all = (): Record<string, UserLanguage> => readJson<Record<string, UserLanguage>>(FILE, {})

export const userLanguages = (): UserLanguage[] => Object.values(all()).toSorted((a, b) => a.code.localeCompare(b.code))

export const userLanguage = (code: string): UserLanguage | undefined => all()[code]

export function saveUserLanguage(input: UserLanguage): UserLanguage {
  if (!input || typeof input.code !== 'string' || !isLangCode(input.code)) throw new Error('Nieprawidłowy kod języka.')
  const check = checkTranslation(source, input.strings, input.code)
  if (hasErrors(check)) {
    const first = check.problems.find((p) => p.severity === 'error')
    throw new Error(
      `Tłumaczenie ma błędy (${check.problems.length}): ${first?.key ?? ''} ${first?.detail ?? ''}`.trim()
    )
  }
  const saved: UserLanguage = {
    code: input.code,
    name: (typeof input.name === 'string' && clipUnits(input.name.trim(), 80)) || input.code,
    strings: check.strings,
    updated: new Date().toISOString(),
    from: FROM.has(input.from) ? input.from : 'new'
  }
  writeJson(FILE, { ...all(), [saved.code]: saved })
  return saved
}

export function deleteUserLanguage(code: string): void {
  const next = { ...all() }
  delete next[code]
  writeJson(FILE, next)
}

export async function exportLanguageFile(fileName: string, content: string): Promise<string | null> {
  if (typeof content !== 'string' || !content || content.length > 20_000_000)
    throw new Error('Nie ma pliku do zapisania.')
  const safeName = String(fileName || 'skribly-agent-language.json').replace(/[^\w.-]+/g, '-')
  const ext = safeName.endsWith('.po') ? 'po' : 'json'
  const options = {
    defaultPath: safeName,
    filters: [{ name: ext === 'po' ? 'Gettext PO' : 'JSON', extensions: [ext] }]
  }
  const win = BrowserWindow.getFocusedWindow()
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  fs.writeFileSync(result.filePath, content)
  return result.filePath
}
