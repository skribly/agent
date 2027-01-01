/*
 * The choice of the two ends of a range on the review page: the folder now, the start of a kept turn of an agent, or a
 * commit of the project, newest first, with a button that swaps them. When the first end is the later one, a line says
 * that the changes are shown backwards. The list of commits is the one of the History panel.
 */
import { ArrowLeftRight } from 'lucide-react'
import { useMemo } from 'react'
import {
  commitPoint,
  isBackwards,
  NOW,
  swapped,
  turnPoint,
  type RangePoints,
  type ReviewRange
} from '@shared/compare-range'
import { api } from '../../lib/api'
import { clock, dateTime } from '../../lib/format'
import { AGENT_NAMES } from '../ui'
import { IconButton } from '@skribly/ui/actions'
import { Select } from '@skribly/ui/forms'

export async function rangePoints(projectId: string): Promise<RangePoints> {
  const [commits, turns] = await Promise.all([api.gitLog(projectId), api.reviewTurns(projectId)])
  return { commits, turns }
}

const timeOf = (iso: string): string => {
  const at = new Date(iso)
  return at.toDateString() === new Date().toDateString() ? clock(at) : dateTime(at)
}

export function ReviewRangePicker({
  points,
  range,
  onChange
}: {
  points: RangePoints
  range: ReviewRange
  onChange: (range: ReviewRange) => void
}) {
  const items = useMemo(
    () => [
      { id: NOW, label: 'Teraz', description: 'Folder z niezatwierdzonymi zmianami' },
      ...points.turns.map((t) => ({
        id: turnPoint(t.at),
        label: `Przed turą o ${timeOf(t.at)}`,
        description: t.title || (t.agent ? AGENT_NAMES[t.agent] : 'Agent')
      })),
      ...points.commits.map((c) => ({
        id: commitPoint(c.hash),
        label: c.subject,
        description: `${c.hash.slice(0, 7)} · ${timeOf(c.date)}`
      }))
    ],
    [points]
  )
  const choose = (part: Partial<ReviewRange>) => onChange({ ...range, ...part })
  return (
    <section className="rv-range" aria-label="Punkty do porównania">
      <Select
        className="rv-end"
        label="Od"
        items={items}
        selectedKey={range.from}
        onSelectionChange={(id) => id !== null && choose({ from: String(id) })}
      />
      <IconButton label="Zamień punkty miejscami" size="sm" onPress={() => onChange(swapped(range))}>
        <ArrowLeftRight />
      </IconButton>
      <Select
        className="rv-end"
        label="Do"
        items={items}
        selectedKey={range.to}
        onSelectionChange={(id) => id !== null && choose({ to: String(id) })}
      />
      {isBackwards(points, range) && (
        <p className="small muted">„Od” jest późniejsze niż „Do”, więc zmiany są pokazane wstecz.</p>
      )}
    </section>
  )
}
