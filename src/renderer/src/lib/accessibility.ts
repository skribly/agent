/*
 * Applies accessibility settings, page scaling, guest zoom, and reduced-motion behavior.
 * It is used by the renderer to keep the application and embedded browser content accessible.
 *
 * The root gets the classes the Skribly sites set for the same switches (accessibilityClasses). The text size is
 * applied as page zoom rather than as the sites' root font size, because the interface is sized in px.
 *
 * The zoom is only touched when the setting changes: this also runs after every unrelated settings save,
 * which must not undo a zoom the user made with the View menu. Electron hands the app zoom to <webview>
 * guests and again on each of their navigations. A page in the Skribly browser has to keep its real
 * viewport: its breakpoints, and what agents and audits measure there, must not depend on how large this
 * user reads the interface. The zoom reaches the guests on its own trip through the main process, so we wait
 * for it to land first; a guest not attached yet calls this again from its dom-ready event. Page zoom is the
 * same mechanism as the View menu, so every size scales, fixed px sizes in the stylesheet and inline styles
 * included. xterm and Monaco measure correctly under it, which they do not under the CSS zoom property. The
 * demo runs in a plain browser, which has no page zoom API. Scripted scrolling with an explicit behavior:
 * smooth is out of reach of the stylesheet rule, so it is handled here.
 */

import { accessibilityClasses } from '@shared/accessibility'
import type { AccessibilitySettings } from '@shared/types'
import type { WebviewElement } from '../webview'

let appliedScale = 100

const GUEST_ZOOM_DELAY = 100

export function keepGuestUnzoomed(webview: WebviewElement): void {
  if (appliedScale === 100) return
  try {
    webview.setZoomFactor(1)
  } catch {}
}

function setPageZoom(scale: number): void {
  const factor = scale / 100
  if (window.skribly) {
    window.skribly.setZoomFactor(factor)
    setTimeout(() => document.querySelectorAll<WebviewElement>('webview').forEach(keepGuestUnzoomed), GUEST_ZOOM_DELAY)
    return
  }
  document.documentElement.style.setProperty('zoom', String(factor))
}

export function applyAccessibility(settings: AccessibilitySettings, systemReducedMotion: boolean): void {
  const root = document.documentElement
  for (const [name, on] of Object.entries(accessibilityClasses(settings, systemReducedMotion)))
    root.classList.toggle(name, on)
  if (settings.size === appliedScale) return
  appliedScale = settings.size
  setPageZoom(settings.size)
}

export const scrollMotion = (): ScrollBehavior =>
  document.documentElement.classList.contains('a11y-reduce-motion') ? 'auto' : 'smooth'
