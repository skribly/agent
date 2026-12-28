/*
 * Converts shortcut specifications into platform-specific labels.
 * It is used by interface controls to show keyboard commands for macOS and other systems.
 *
 * Shortcut notation depends on the system: symbols on macOS, "Ctrl+Shift+F" elsewhere. mod is the Command
 * key on macOS and Ctrl elsewhere; ctrl is always the Control key. On macOS modifiers go in the system order
 * with the key last. Keys can be split into separate labels, and sequences after a comma work, for example
 * "ctrl+b, v". The agent panel prefix (like tmux) is always Control+B. inTextField tells a shortcut that also moves or
 * selects text (Option+Shift+arrow) to leave the key to the field, the editor or the terminal it was pressed in.
 */

import { isMac } from './api'

const MAC: Record<string, string> = {
  mod: '⌘',
  cmd: '⌘',
  meta: '⌘',
  ctrl: '⌃',
  alt: '⌥',
  option: '⌥',
  shift: '⇧',
  enter: '↵',
  esc: 'Esc',
  tab: '⇥',
  backspace: '⌫',
  pageup: '⇞',
  pagedown: '⇟',
  space: 'Space'
}
const PC: Record<string, string> = {
  mod: 'Ctrl',
  cmd: 'Ctrl',
  meta: 'Win',
  ctrl: 'Ctrl',
  alt: 'Alt',
  option: 'Alt',
  shift: 'Shift',
  enter: 'Enter',
  esc: 'Esc',
  tab: 'Tab',
  backspace: 'Backspace',
  pageup: 'PageUp',
  pagedown: 'PageDown',
  space: 'Space'
}
const ORDER = ['ctrl', 'alt', 'option', 'shift', 'mod', 'cmd', 'meta']

export function shortcutKeys(spec: string): string[] {
  const parts = spec.split(/\+(?!$)/).map((p) => p.trim().toLowerCase())
  const map = isMac ? MAC : PC
  const mods = parts.filter((p) => ORDER.includes(p))
  const keys = parts.filter((p) => !ORDER.includes(p))
  if (isMac) mods.sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))
  return [...mods, ...keys].map((p) => map[p] || (p.length === 1 ? p.toUpperCase() : p[0].toUpperCase() + p.slice(1)))
}

export function formatShortcut(spec: string): string {
  return spec
    .split(/,\s*/)
    .map((chord, i) => (i > 0 && !chord.includes('+') ? chord : shortcutKeys(chord).join(isMac ? '' : '+')))
    .join(', ')
}

export const inTextField = (target: EventTarget | null): boolean =>
  Boolean(
    (target as Element | null)?.closest?.('input, textarea, select, [contenteditable="true"], .monaco-editor, .xterm')
  )

export const PREFIX = formatShortcut('ctrl+b')
