/*
 * Renders a recursive tree of project files and directories.
 * It is used by the code view to expand folders and open selected files. A Markdown file opens as a
 * rendered preview (store.openFile), HTML in a sandbox, with a switch back to the source on the tab.
 */

import { ChevronDown, ChevronRight, File, Folder, FolderOpen } from 'lucide-react'
import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent
} from 'react'
import type { FileNode } from '@shared/types'

export interface TreeMenuItem {
  label: string
  run: (node: FileNode) => void
}

interface MenuState {
  node: FileNode
  x: number
  y: number
}

export function FileTree({
  nodes,
  depth = 0,
  open,
  toggle,
  active,
  onOpen,
  menuItems,
  menu,
  onDragFile
}: {
  nodes: FileNode[]
  depth?: number
  open: Set<string>
  toggle: (p: string) => void
  active?: string
  onOpen: (p: string) => void
  menuItems?: (node: FileNode) => TreeMenuItem[]
  menu?: [MenuState | undefined, (m: MenuState | undefined) => void]
  onDragFile?: (path: string) => void
}) {
  const [ownMenu, setOwnMenu] = useState<MenuState>()
  const state = menu ?? [ownMenu, setOwnMenu]
  const shown = state[0]
  const setShown = state[1]
  const list = useRef<HTMLDivElement>(null)
  const isRoot = menu === undefined
  useEffect(() => {
    if (!isRoot || !shown) return
    const close = () => setShown(undefined)
    const key = (e: KeyboardEvent) => e.key === 'Escape' && close()
    window.addEventListener('pointerdown', close)
    window.addEventListener('keydown', key)
    window.addEventListener('blur', close)
    list.current?.querySelector('button')?.focus()
    return () => {
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('keydown', key)
      window.removeEventListener('blur', close)
    }
  }, [isRoot, shown, setShown])
  const openMenu = (node: FileNode, x: number, y: number) => {
    if (!menuItems) return
    setShown({ node, x, y })
  }
  return (
    <>
      {nodes.map((n) => (
        <div key={n.path}>
          <div
            className={`tree-row ${active === n.path ? 'active' : ''}`}
            style={{ paddingInlineStart: 6 + depth * 12 }}
            onClick={() => (n.dir ? toggle(n.path) : onOpen(n.path))}
            onContextMenu={(e: ReactMouseEvent) => {
              if (!menuItems) return
              e.preventDefault()
              openMenu(n, e.clientX, e.clientY)
            }}
            onKeyDown={(e: ReactKeyboardEvent) => {
              if (e.key === 'Enter') return n.dir ? toggle(n.path) : onOpen(n.path)
              if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                e.preventDefault()
                const box = e.currentTarget.getBoundingClientRect()
                openMenu(n, box.left + 24, box.bottom)
              }
            }}
            title={n.path}
            draggable={!n.dir && !!onDragFile}
            onDragStart={
              !n.dir && onDragFile
                ? (e) => {
                    e.preventDefault()
                    onDragFile(n.path)
                  }
                : undefined
            }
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
              menuItems={menuItems}
              menu={[shown, setShown]}
              onDragFile={onDragFile}
            />
          )}
        </div>
      ))}
      {isRoot && shown && menuItems ? (
        <div
          ref={list}
          role="menu"
          tabIndex={-1}
          aria-label="Akcje pliku"
          className="card"
          style={{
            position: 'fixed',
            left: Math.min(shown.x, window.innerWidth - 240),
            top: Math.min(shown.y, window.innerHeight - 40 * menuItems(shown.node).length - 16),
            zIndex: 60,
            minWidth: 200,
            padding: 6,
            boxShadow: 'var(--shadow)'
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            const items = [...(list.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])]
            const at = items.indexOf(document.activeElement as HTMLButtonElement)
            if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
            e.preventDefault()
            const step = e.key === 'ArrowDown' ? 1 : items.length - 1
            items[(at + step) % items.length]?.focus()
          }}
        >
          {menuItems(shown.node).map((item) => (
            <button
              type="button"
              role="menuitem"
              key={item.label}
              className="list-item as-button"
              onClick={() => {
                const node = shown.node
                setShown(undefined)
                item.run(node)
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : null}
    </>
  )
}
