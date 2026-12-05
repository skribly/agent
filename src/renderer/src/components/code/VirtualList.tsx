/*
 * Renders only the visible rows of a fixed-height list with overscan.
 * It is used by search results and other large collections to limit DOM work.
 *
 * The row height is fixed and only the visible slice is rendered, so thousands of results work without
 * trimming.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react'

export function VirtualList<T>({
  items,
  rowHeight,
  render,
  itemKey,
  className
}: {
  items: T[]
  rowHeight: number
  render: (item: T, index: number) => ReactNode
  itemKey: (item: T) => string
  className?: string
}) {
  const host = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const [height, setHeight] = useState(600)
  useEffect(() => {
    const el = host.current
    if (!el) return
    const ro = new ResizeObserver(() => setHeight(el.clientHeight))
    ro.observe(el)
    setHeight(el.clientHeight)
    return () => ro.disconnect()
  }, [])
  const overscan = 10
  const start = Math.max(0, Math.floor(top / rowHeight) - overscan)
  const end = Math.min(items.length, Math.ceil((top + height) / rowHeight) + overscan)
  return (
    <div
      ref={host}
      className={className}
      style={{ overflow: 'auto', flex: 1, minHeight: 0, position: 'relative' }}
      onScroll={(e) => setTop(e.currentTarget.scrollTop)}
    >
      <div style={{ height: items.length * rowHeight, position: 'relative' }}>
        {items.slice(start, end).map((item, i) => (
          <div
            key={itemKey(item)}
            style={{ position: 'absolute', top: (start + i) * rowHeight, left: 0, right: 0, height: rowHeight }}
          >
            {render(item, start + i)}
          </div>
        ))}
      </div>
    </div>
  )
}
