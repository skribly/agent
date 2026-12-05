/*
 * Opens one section of the Settings view from anywhere in the renderer: the remembered section is set first, so a
 * Settings view that mounts now starts on it, and the skribly:settings-section event moves a view that is already open.
 */
import type { ViewId } from '../store/app'

export function openSettingsSection(section: string, setView: (view: ViewId) => void): void {
  localStorage.setItem('skribly.settings', section)
  setView('settings')
  window.dispatchEvent(new CustomEvent('skribly:settings-section', { detail: section }))
}
