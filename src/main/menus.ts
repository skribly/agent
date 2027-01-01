/*
 * Templates of the application menu and of the right-click menu of text (the tray menu is in tray-menu.ts).
 *
 * The application menu is a plain function of a translate function, so it can be rebuilt when the display language changes
 * and tested without Electron. The standard submenus keep their Electron roles; only their titles are translated,
 * the items inside them are named by the operating system. The language submenu lists the installed languages by
 * their native names, then "Follow the system"; a language chosen elsewhere (machine translated, or a user language)
 * is added under them so the menu still marks the current choice. The text menu is for a field and for selected text,
 * where the page has no menu of its own; a terminal is a field too, because xterm puts its selection into one.
 */
import type { MenuItemConstructorOptions } from 'electron'
import { nativeName } from '@shared/languages'
import { SHIPPED_LANGUAGES, SYSTEM_LANGUAGE } from '@shared/ui-language'

export type Translate = (text: string, ...args: Array<string | number>) => string

export function languageSubmenu(
  mt: Translate,
  current: string | undefined,
  choose: (language: string) => void
): MenuItemConstructorOptions[] {
  const chosen = current || 'pl'
  const codes: string[] = [...SHIPPED_LANGUAGES]
  if (chosen !== SYSTEM_LANGUAGE && !codes.includes(chosen)) codes.push(chosen)
  return [...codes, SYSTEM_LANGUAGE].map((code) => ({
    label: code === SYSTEM_LANGUAGE ? mt('Jak system') : nativeName(code),
    type: 'radio' as const,
    checked: chosen === code,
    click: () => choose(code)
  }))
}

export function textMenuTemplate(
  mt: Translate,
  text: {
    isEditable: boolean
    selectionText: string
    editFlags: { canCut: boolean; canCopy: boolean; canPaste: boolean }
  }
): MenuItemConstructorOptions[] {
  if (!text.isEditable && !text.selectionText.trim()) return []
  return [
    ...(text.isEditable ? [{ role: 'cut' as const, label: mt('Wytnij'), enabled: text.editFlags.canCut }] : []),
    { role: 'copy', label: mt('Kopiuj'), enabled: text.editFlags.canCopy },
    ...(text.isEditable
      ? [
          { role: 'paste' as const, label: mt('Wklej'), enabled: text.editFlags.canPaste },
          { type: 'separator' as const },
          { role: 'selectAll' as const, label: mt('Zaznacz wszystko') }
        ]
      : [])
  ]
}

export function appMenuTemplate(
  mt: Translate,
  opts: { platform: string; language: string | undefined; choose: (language: string) => void }
): MenuItemConstructorOptions[] {
  return [
    ...(opts.platform === 'darwin' ? [{ role: 'appMenu' as const }] : []),
    { role: 'fileMenu', label: mt('Plik') },
    { role: 'editMenu', label: mt('Edycja') },
    { role: 'viewMenu', label: mt('Widok') },
    { label: mt('Język interfejsu'), submenu: languageSubmenu(mt, opts.language, opts.choose) },
    { role: 'windowMenu', label: mt('Okno') }
  ]
}
