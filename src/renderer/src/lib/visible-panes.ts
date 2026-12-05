/*
 * Tells which agent panes are on the screen of the app right now.
 *
 * A pane is visible when the Agents view is open, the pane sits in the active tab of the current workspace and no other
 * pane of that tab is zoomed over it. The toast for a session that needs the person and the main process, which decides
 * about operating-system notifications, both use this one rule.
 */
import { useApp } from '../store/app'
import { useLayout } from '../store/layout'

export function isPaneVisible(id: string): boolean {
  const { view } = useApp.getState()
  const lay = useLayout.getState()
  const tab = lay.locate(id)
  return Boolean(
    view === 'agents' &&
    tab &&
    lay.workspace === tab.workspace &&
    (lay.active[tab.workspace] || tab.id) === tab.id &&
    (!tab.zoomed || tab.zoomed === id)
  )
}

export const visiblePaneIds = (): string[] =>
  useApp
    .getState()
    .terminals.filter((t) => !t.hidden && isPaneVisible(t.id))
    .map((t) => t.id)
    .toSorted()
