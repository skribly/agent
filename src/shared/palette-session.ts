/*
 * Pure helper that finds the session the command palette acts on: the focused pane of the active tab of the Agents
 * view, when that pane is a terminal or a chat that still exists. Nothing is returned when the Agents view shows no
 * such pane, so the palette offers no session actions then.
 */
export interface PaletteLayout {
  tabs: readonly { id: string; workspace: string; focused?: string; root: PaletteNode | null }[]
  active: Record<string, string>
  workspace?: string
}

export type PaletteNode =
  { type: 'leaf'; pane: { type: 'term' | 'chat'; id: string } } | { type: 'split'; children: readonly PaletteNode[] }

const paneIds = (node: PaletteNode | null): string[] =>
  !node ? [] : node.type === 'leaf' ? [node.pane.id] : node.children.flatMap(paneIds)

export function paletteSession(layout: PaletteLayout, known: ReadonlySet<string>): string | undefined {
  const ws = layout.workspace
  const tabId = ws !== undefined ? layout.active[ws] : undefined
  const tab =
    layout.tabs.find((t) => t.id === tabId) ??
    (ws === undefined ? undefined : layout.tabs.find((t) => t.workspace === ws))
  if (!tab) return undefined
  const ids = paneIds(tab.root)
  const id = tab.focused && ids.includes(tab.focused) ? tab.focused : ids.length === 1 ? ids[0] : undefined
  return id && known.has(id) ? id : undefined
}
