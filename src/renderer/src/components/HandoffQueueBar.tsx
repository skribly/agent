/*
 * Renders a compact multi-agent handoff queue strip in the Electron renderer,
 * displaying pending handoffs, target agents, and linked Tracker issue keys in
 * Polish or English using an accessible output region.
 */

export interface HandoffBarItem {
  handoffId: string
  targetAgent: string
  issueKey?: string
  summary: string
}

export function HandoffQueueBar({ items, locale = 'en' }: { items: readonly HandoffBarItem[]; locale?: 'pl' | 'en' }) {
  if (items.length === 0) return null
  const isPl = locale === 'pl'
  const heading = isPl ? `Kolejka przekazań (${items.length})` : `Handoff queue (${items.length})`

  return (
    <output aria-label={heading} className="harness-handoff-bar" data-count={items.length}>
      <strong>{heading}</strong>
      <ul>
        {items.slice(0, 4).map((item) => (
          <li key={item.handoffId}>
            <span>{item.targetAgent === '*' ? (isPl ? 'dowolny' : 'any') : item.targetAgent}</span>
            {item.issueKey ? <span> · {item.issueKey}</span> : null}
            <span> — {item.summary}</span>
          </li>
        ))}
      </ul>
    </output>
  )
}
