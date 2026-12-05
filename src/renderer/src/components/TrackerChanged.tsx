/*
 * The "changed in tracker" badge for task lists and the box that says what changed: the new comments of others, a changed
 * description and a changed status. The box shows a copy of the change taken when the task was opened, because opening
 * the task clears the mark (the watcher's app marker), and the agent's own marker stays where it is.
 */
import type { TrackerChange } from '@shared/types'
import { ago } from '../lib/format'

export const ChangedBadge = () => <span className="badge warn">zmienione w trackerze</span>

export function ChangedBox({ change }: { change: TrackerChange }) {
  return (
    <output className="card flat col" style={{ gap: 6, borderColor: 'var(--warn)' }}>
      <div className="row" style={{ gap: 6 }}>
        <ChangedBadge />
        <span className="tiny muted">
          <span>wykryto</span> {ago(change.at)}
        </span>
      </div>
      <ul className="small" style={{ margin: 0, paddingInlineStart: 18 }}>
        {change.comments.map((c) => (
          <li key={`${c.date}|${c.author}`}>
            <strong>{c.author}</strong> ({ago(c.date)}): {c.preview}
          </li>
        ))}
        {change.descriptionChanged && <li>Zmieniono opis zadania.</li>}
        {change.statusChanged && (
          <li>
            Status: {change.statusChanged.from} → {change.statusChanged.to}
          </li>
        )}
        {change.generic && !change.comments.length && !change.descriptionChanged && !change.statusChanged && (
          <li>Zadanie zostało zaktualizowane w trackerze.</li>
        )}
      </ul>
      <span className="tiny muted">Agent dostanie przy starcie tylko to, czego jeszcze nie widział.</span>
    </output>
  )
}
