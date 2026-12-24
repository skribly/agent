/*
 * Examples for scheduled tasks, offered while the list of schedules is empty. Each example only fills the form of a new
 * schedule, so the person can change it and saves it; nothing is scheduled by picking one. Names and prompts are Polish
 * interface text, translated by the view. An example that runs a pipeline is offered only when the project has one.
 */
import type { ScheduleActionKind, ScheduleTriggerKind } from './app-schedule'

export interface ScheduleExample {
  id: string
  name: string
  trigger: ScheduleTriggerKind
  time?: string
  action: ScheduleActionKind
  prompt?: string
  goal?: string
}

export const SCHEDULE_EXAMPLES: readonly ScheduleExample[] = [
  {
    id: 'morning-summary',
    name: 'Poranne podsumowanie zmian',
    trigger: 'daily',
    time: '09:00',
    action: 'agent',
    prompt: 'Podsumuj zmiany w tym projekcie z ostatniego dnia i wypisz, co wymaga mojej uwagi.'
  },
  {
    id: 'new-pr-review',
    name: 'Przegląd nowego pull requesta',
    trigger: 'new-pull-request',
    action: 'agent',
    prompt: 'Przejrzyj nowy pull request: znajdź błędy, braki w testach i ryzyka. Nie zmieniaj kodu.'
  },
  {
    id: 'new-issue-triage',
    name: 'Wstępna analiza nowego zgłoszenia',
    trigger: 'new-issue',
    action: 'agent',
    prompt: 'Przeanalizuj nowe zgłoszenie: odtwórz problem, jeśli się da, i zaproponuj przyczynę oraz plan naprawy.'
  },
  {
    id: 'nightly-pipeline',
    name: 'Nocny potok',
    trigger: 'daily',
    time: '02:00',
    action: 'pipeline'
  }
]

export function scheduleExamples(hasPipeline: boolean): ScheduleExample[] {
  return SCHEDULE_EXAMPLES.filter((e) => hasPipeline || e.action !== 'pipeline')
}
