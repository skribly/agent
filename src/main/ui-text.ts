/*
 * Translation of main process texts (tray, application menu, notifications, dialog titles).
 *
 * Source text is Polish and the key of en.json, exactly as in the renderer. This file holds no Electron
 * import so that tests can use it. services/ui-language.ts connects it to the settings.
 */
import { fillPlaceholders } from '@shared/ui-language'
import { normalizeKey } from '@shared/i18n'
import { lookupIn } from '../renderer/src/i18n/lookup'

export type Dictionaries = (lang: string) => Map<string, string> | undefined

export function translateText(
  lang: string,
  dictionaries: Dictionaries,
  text: string,
  args: ReadonlyArray<string | number> = []
): string {
  if (lang === 'pl') return fillPlaceholders(text, args)
  const dict = dictionaries(lang)
  const found = dict ? lookupIn(dict, normalizeKey(text)) : undefined
  return fillPlaceholders(found ?? text, args)
}
