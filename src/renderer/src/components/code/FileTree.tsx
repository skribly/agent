/*
 * Renders a recursive tree of project files and directories.
 * It is used by the code view to expand folders and open selected files. A Markdown file opens as a
 * rendered preview (store.openFile), HTML in a sandbox, with a switch back to the source on the tab.
 */

import { ChevronDown, ChevronRight, File, Folder, FolderOpen } from 'lucide-react'
import type { FileNode } from '@shared/types'

export function FileTree({
  nodes,
  depth = 0,
  open,
  toggle,
  active,
  onOpen
}: {
  nodes: FileNode[]
  depth?: number
  open: Set<string>
  toggle: (p: string) => void
  active?: string
  onOpen: (p: string) => void
}) {
  return (
    <>
      {nodes.map((n) => (
        <div key={n.path}>
          <div
            className={`tree-row ${active === n.path ? 'active' : ''}`}
            style={{ paddingInlineStart: 6 + depth * 12 }}
            onClick={() => (n.dir ? toggle(n.path) : onOpen(n.path))}
            onKeyDown={(e) => e.key === 'Enter' && (n.dir ? toggle(n.path) : onOpen(n.path))}
            title={n.path}
            role="treeitem"
            aria-expanded={n.dir ? open.has(n.path) : undefined}
            tabIndex={0}
            data-path={n.path}
          >
            {n.dir ? open.has(n.path) ? <ChevronDown /> : <ChevronRight /> : <span style={{ width: 14 }} />}
            {n.dir ? open.has(n.path) ? <FolderOpen /> : <Folder /> : <File />}
            <span className={`ellipsis ${n.git ? `k-${n.git}` : ''}`}>{n.name}</span>
          </div>
          {n.dir && open.has(n.path) && n.children && (
            <FileTree
              nodes={n.children}
              depth={depth + 1}
              open={open}
              toggle={toggle}
              active={active}
              onOpen={onOpen}
            />
          )}
        </div>
      ))}
    </>
  )
}
