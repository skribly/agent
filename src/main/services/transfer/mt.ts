/*
 * The translator of the user-facing text produced by the transfer and importer modules. They have no Electron
 * import, so they call this mt() (the same name and shape as the one of ui-language.ts, which the i18n scanner
 * looks for); service.ts plugs the real translation in at start, and tests get the Polish source text.
 */
import { fillPlaceholders } from '@shared/ui-language'

type Translate = (text: string, ...args: Array<string | number>) => string

let impl: Translate | undefined

export const setTranslator = (fn: Translate | undefined): void => {
  impl = fn
}

export const mt = (text: string, ...args: Array<string | number>): string =>
  impl ? impl(text, ...args) : fillPlaceholders(text, args)
