/*
 * The find shortcut pressed inside the page of a browser tab. The page of a <webview> gets its keys straight from the
 * system, so the interface never sees them; Ctrl or Command+F is taken here, before the page, and reported with the id of
 * the page, so the browser view opens its find bar for that tab. Every other key stays with the page.
 */
import type { WebContents } from 'electron'
import { isFindKey } from '@shared/browser-find'

export function watchFindKey(guest: WebContents, report: (contentsId: number) => void): void {
  guest.on('before-input-event', (event, input) => {
    if (input.type !== 'keyDown') return
    const { key, code, control: ctrlKey, meta: metaKey, alt: altKey, shift: shiftKey } = input
    if (!isFindKey({ key, code, ctrlKey, metaKey, altKey, shiftKey }, process.platform === 'darwin')) return
    event.preventDefault()
    report(guest.id)
  })
}
