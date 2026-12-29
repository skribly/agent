/*
 * The sessions that start behind the New session dialog (store/session-starts.ts): which wait, which start, which work
 * and which did not start and why. One that did not start can be tried again, put back into the form or thrown away. The
 * list closes with the dialog, except for the sessions that still start or did not start.
 */
import { Check, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef } from 'react'
import { Button, IconButton } from '@skribly/ui/actions'
import { tr } from '../i18n'
import type { SessionPlan } from '../lib/session-plan'
import { nameOfPlan, tellFailed, useSessionStarts, type SessionStart } from '../store/session-starts'
import { Spinner } from './ui'

const LABEL: Record<SessionStart['state'], string> = {
  waiting: 'czeka na swoją kolej',
  starting: 'uruchamia się',
  running: 'działa',
  failed: 'nie ruszyła'
}

const firstLine = (text: string): string => text.trim().split('\n')[0]

export function SessionStarts({ onEdit }: { onEdit: (plan: SessionPlan) => boolean }) {
  const { starts, again, forget } = useSessionStarts()
  useEffect(() => {
    const clear = () => forget((start) => start.state === 'running')
    clear()
    return clear
  }, [forget])
  const box = useRef<HTMLUListElement>(null)
  const count = starts.length
  useEffect(() => {
    if (count) box.current?.scrollIntoView({ block: 'nearest' })
  }, [count])
  const latest = starts.findLast((start) => start.state === 'running')
  const remove = (id: number) => forget((start) => start.id === id)
  return (
    <>
      <output className="sr-only">{latest && tr(`Sesja „${nameOfPlan(latest.plan)}” działa.`)}</output>
      {count > 0 && (
        <ul ref={box} className="card flat small session-starts" aria-label="Sesje uruchamiane w tle">
          {starts.map((start) => {
            const { id, plan, state, error } = start
            const name = nameOfPlan(plan)
            return (
              <li key={id} className="row wrap" data-state={state}>
                {state === 'running' && <Check size={13} aria-hidden="true" />}
                {state === 'failed' && <X size={13} aria-hidden="true" />}
                {(state === 'waiting' || state === 'starting') && <Spinner />}
                <b data-no-i18n>{name}</b>
                <span>{tr(LABEL[state])}</span>
                <span className="muted ellipsis grow" data-no-i18n>
                  {error ? tr(error) : firstLine(plan.prompt)}
                </span>
                {state === 'failed' && (
                  <>
                    <Button variant="outline" size="sm" onPress={() => void again(id).then(tellFailed)}>
                      <RotateCcw size={12} aria-hidden="true" /> Spróbuj ponownie
                    </Button>
                    <Button variant="outline" size="sm" onPress={() => onEdit(plan) && remove(id)}>
                      Edytuj
                    </Button>
                    <IconButton label={`${tr('Odrzuć')}: ${name}`} size="sm" onPress={() => remove(id)}>
                      <X size={12} />
                    </IconButton>
                  </>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
