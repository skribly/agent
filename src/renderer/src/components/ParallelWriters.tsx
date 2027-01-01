/*
 * The note about steps of a pipeline that would change files at the same time in one folder: which steps, in which
 * stage, and a button that puts them one after another. It is shown above the graph and in the editor of a pipeline.
 * Once the steps are in order the note says so and takes the keyboard focus of the button that is gone.
 */
import { ListOrdered, TriangleAlert } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { oneAfterAnother, parallelWriters } from '@shared/pipeline-writers'
import type { PipelineStep } from '@shared/types'
import { Button } from '@skribly/ui/actions'

export function ParallelWriters({
  steps,
  onOrder
}: {
  steps: PipelineStep[]
  onOrder: (steps: PipelineStep[]) => void
}) {
  const [ordered, setOrdered] = useState(false)
  const done = useRef<HTMLParagraphElement>(null)
  const found = parallelWriters(steps)
  const settled = ordered && !found.length
  useEffect(() => {
    if (settled) done.current?.focus()
  }, [settled])
  if (settled)
    return (
      <p ref={done} tabIndex={-1} className="parallel-writers-done small">
        Kroki, które zmieniają pliki, pracują teraz jeden po drugim.
      </p>
    )
  if (!found.length) return null
  return (
    <div className="parallel-writers">
      <TriangleAlert size={16} aria-hidden="true" />
      <div className="parallel-writers-text">
        <p>
          Te kroki zmieniają pliki w tym samym czasie i w tym samym folderze, więc jeden może nadpisać pracę drugiego.
        </p>
        <ul>
          {found.map(({ stage, steps: writers }) => (
            <li key={stage}>
              <span>Etap</span> {stage}: <strong data-no-i18n>{writers.map((step) => step.role).join(', ')}</strong>
            </li>
          ))}
        </ul>
        <Button
          size="sm"
          variant="outline"
          onPress={() => {
            setOrdered(true)
            onOrder(oneAfterAnother(steps))
          }}
        >
          <ListOrdered /> Ustaw jeden po drugim
        </Button>
      </div>
    </div>
  )
}
