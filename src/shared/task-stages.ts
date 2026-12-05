/*
 * The stages of a task that each start a fresh agent session (plan, start, implement per plan, review, end-to-end
 * tests from the acceptance criteria, estimate, comment draft, merge request draft) and the model suggestion by task
 * size.
 *
 * - Every stage session starts fresh with a short instruction: the context lives in TASK.md, SPEC.md and STATE.md.
 * - Read-only stages (estimate, comment draft, merge request draft) never switch branches, run in the main folder and
 *   write only into `drafts/` of the task folder. Nothing is ever sent to a tracker or a forge from a stage.
 * - The size is the line "Rozmiar: mały | średni | duży" in STATE.md, written by the agent during analysis.
 * - Plan, review and estimate use the "large" model; start and implement use the recorded size (medium when none is
 *   recorded); the two text drafts use the "small" one.
 * - Per agent a person sets a model and effort for each size, one model for everything, or no suggestion at all.
 *   Model and effort names are checked against a plain pattern before they reach a command line; a name never starts
 *   with a dash, so it cannot be read as a flag.
 * - Tracker text never goes into a stage instruction: the instruction names files, and the files hold the text.
 * - The end-to-end stage drafts Playwright tests from the acceptance criteria where the task lives, runs only those,
 *   and writes a report with steps, results and screenshots to `drafts/e2e.md` and `drafts/e2e/`. It installs nothing
 *   and commits nothing: the person decides which tests are kept.
 */

import { E2E_TABLE_HEADER } from './e2e-report'

export type TaskStageId = 'plan' | 'start' | 'implement' | 'review' | 'e2e' | 'estimate' | 'comment' | 'mr'
export type TaskSize = 'small' | 'medium' | 'large'
export type DraftKind = 'estimate' | 'comment' | 'mr' | 'e2e'

export interface ModelPick {
  model?: string
  effort?: string
}

export interface AgentModelPlan {
  mode: 'size' | 'always' | 'none'
  small?: ModelPick
  medium?: ModelPick
  large?: ModelPick
  always?: ModelPick
}

export type StageModels = Record<string, AgentModelPlan>

export interface StageSuggestion extends ModelPick {
  size: TaskSize
}

export interface TaskStageDef {
  id: TaskStageId
  label: string
  hint: string
  readOnly: boolean
  sizing: 'large' | 'task' | 'small'
  draft?: DraftKind
}

export const TASK_STAGES: TaskStageDef[] = [
  { id: 'plan', label: 'Plan', hint: 'Agent bada kod i zapisuje SPEC.md z planem', readOnly: false, sizing: 'large' },
  { id: 'start', label: 'Zacznij', hint: 'Gałąź, plik zadania i agent z poleceniem', readOnly: false, sizing: 'task' },
  {
    id: 'implement',
    label: 'Implementuj według planu',
    hint: 'Krok po kroku według SPEC.md',
    readOnly: false,
    sizing: 'task'
  },
  {
    id: 'review',
    label: 'Przegląd',
    hint: 'Agent przegląda zmiany gałęzi, nie zmienia kodu',
    readOnly: false,
    sizing: 'large'
  },
  {
    id: 'e2e',
    label: 'Testy e2e z kryteriów',
    hint: 'Testy Playwright z kryteriów akceptacji, uruchomione, z raportem w drafts/e2e.md',
    readOnly: false,
    sizing: 'task',
    draft: 'e2e'
  },
  {
    id: 'estimate',
    label: 'Wycena',
    hint: 'Tylko odczyt: szkic wyceny w drafts/estimate.md',
    readOnly: true,
    sizing: 'large',
    draft: 'estimate'
  },
  {
    id: 'comment',
    label: 'Szkic komentarza',
    hint: 'Tylko odczyt: podsumowanie dla trackera w drafts/comment.md',
    readOnly: true,
    sizing: 'small',
    draft: 'comment'
  },
  {
    id: 'mr',
    label: 'Szkic merge requesta',
    hint: 'Tylko odczyt: tytuł i opis w drafts/merge-request.md',
    readOnly: true,
    sizing: 'small',
    draft: 'mr'
  }
]

export const DRAFT_FILES: Record<DraftKind, string> = {
  estimate: 'drafts/estimate.md',
  comment: 'drafts/comment.md',
  mr: 'drafts/merge-request.md',
  e2e: 'drafts/e2e.md'
}

export const DRAFT_LABEL: Record<DraftKind, string> = {
  estimate: 'Wycena',
  comment: 'Komentarz',
  mr: 'Merge request',
  e2e: 'Testy e2e'
}

export const SIZE_LABEL: Record<TaskSize, string> = { small: 'małe', medium: 'średnie', large: 'duże' }

export const isStageId = (value: unknown): value is TaskStageId => TASK_STAGES.some((s) => s.id === value)

export const stageDef = (id: TaskStageId): TaskStageDef => TASK_STAGES.find((s) => s.id === id) || TASK_STAGES[1]

const SIZE_WORDS: Array<[RegExp, TaskSize]> = [
  [/^(mał[ey]?|mała|small|s)$/i, 'small'],
  [/^(średni[ea]?|sredni[ea]?|medium|m)$/i, 'medium'],
  [/^(duż[ey]|duza|duzy|duze|large|l)$/i, 'large']
]

export function parseTaskSize(state: string | null | undefined): TaskSize | undefined {
  const value = /^Rozmiar:\s*(.+)$/im
    .exec(state || '')?.[1]
    ?.trim()
    .replace(/[.,;].*$/, '')
  if (!value) return undefined
  return SIZE_WORDS.find(([re]) => re.test(value))?.[1]
}

export const stageSize = (stage: TaskStageId, recorded?: TaskSize): TaskSize => {
  const sizing = stageDef(stage).sizing
  return sizing === 'large' ? 'large' : sizing === 'small' ? 'small' : recorded || 'medium'
}

const MODEL_RE = /^[\w.:/@[\]][\w.:/@[\]-]{0,79}$/
const EFFORT_RE = /^[a-z]{2,12}$/

export const validModel = (value: unknown): value is string => typeof value === 'string' && MODEL_RE.test(value)
export const validEffort = (value: unknown): value is string => typeof value === 'string' && EFFORT_RE.test(value)

const pick = (value: unknown): ModelPick | undefined => {
  if (!value || typeof value !== 'object') return undefined
  const v = value as Record<string, unknown>
  const out: ModelPick = {}
  if (validModel(v.model)) out.model = v.model
  if (validEffort(v.effort)) out.effort = v.effort
  return out.model || out.effort ? out : undefined
}

export function normalizeStageModels(value: unknown): StageModels {
  if (!value || typeof value !== 'object') return {}
  const out: StageModels = {}
  for (const [agent, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!/^[\w-]{1,64}$/.test(agent) || !raw || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    const mode = r.mode === 'always' || r.mode === 'none' ? r.mode : 'size'
    const plan: AgentModelPlan = { mode }
    for (const key of ['small', 'medium', 'large', 'always'] as const) {
      const p = pick(r[key])
      if (p) plan[key] = p
    }
    out[agent] = plan
  }
  return out
}

export function suggestModel(
  plans: StageModels | undefined,
  agent: string,
  stage: TaskStageId,
  recorded?: TaskSize
): StageSuggestion {
  const size = stageSize(stage, recorded)
  const plan = plans?.[agent]
  if (!plan || plan.mode === 'none') return { size }
  const chosen = plan.mode === 'always' ? plan.always : plan[size]
  return { size, ...chosen }
}

export interface StagePromptContext {
  key: string
  rel: string
  baseBranch?: string
  commitTemplate?: string
}

const READ_ONLY =
  'Tylko odczyt: nie zmieniaj kodu, nie przełączaj gałęzi, nie commituj i niczego nie wysyłaj do trackera.'

const SIZE_RULE = (rel: string) =>
  `Jeśli w ${rel}/STATE.md nie ma jeszcze linii „Rozmiar: mały | średni | duży”, wpisz ją według swojej oceny.`

const BINDING = 'Sekcja „Notatki od osoby (wiążące)” w STATE.md to wiążące wymagania: nigdy jej nie zmieniaj.'

export function stagePrompt(stage: Exclude<TaskStageId, 'start'>, ctx: StagePromptContext): string {
  const { key, rel } = ctx
  const files = `Treść jest w ${rel}/TASK.md, stan w ${rel}/STATE.md, plan (jeśli jest) w ${rel}/SPEC.md.`
  switch (stage) {
    case 'plan':
      return [
        `Etap: plan zadania ${key}. ${files}`,
        'Przeczytaj pliki zadania, zbadaj powiązany kod i zapisz plan w SPEC.md: kroki, pliki, kryteria akceptacji, ryzyka.',
        SIZE_RULE(rel),
        'Zaktualizuj w STATE.md następny krok. Nie zmieniaj kodu.',
        BINDING
      ].join(' ')
    case 'implement':
      return [
        `Etap: implementacja zadania ${key} według planu. ${files}`,
        'Pracuj krok po kroku według SPEC.md i po każdym kroku zaktualizuj STATE.md (zrobione, następny krok, otwarte pytania).',
        'Commit dopiero po mojej zgodzie, w stylu historii projektu i bez stopek Co-Authored-By.',
        BINDING
      ].join(' ')
    case 'review':
      return [
        `Etap: przegląd zmian zadania ${key}. ${files}`,
        `Przejrzyj zmiany gałęzi zadania${ctx.baseBranch ? ` względem ${ctx.baseBranch}` : ''} i niezatwierdzone zmiany.`,
        'Wypisz od najważniejszych: błędy, braki wobec kryteriów akceptacji i ryzyka. Nie zmieniaj kodu;',
        'wnioski dopisz do STATE.md w sekcji „## Przegląd”.',
        BINDING
      ].join(' ')
    case 'e2e':
      return [
        `Etap: testy end-to-end zadania ${key} z kryteriów akceptacji. ${files}`,
        'Wypisz kryteria akceptacji z TASK.md i SPEC.md; gdy ich nie ma, napisz to w raporcie i zakończ.',
        'Dla każdego kryterium napisz test Playwright obok istniejących testów e2e projektu, w jego stylu.',
        'Niczego nie instaluj: gdy projekt nie ma Playwrighta, zapisz testy tylko jako szkic',
        `w ${rel}/drafts/e2e/ i opisz, czego brakuje. Uruchom tylko nowe testy;`,
        `zrzuty ekranu z kluczowych kroków zapisz w ${rel}/drafts/e2e/.`,
        `W ${rel}/${DRAFT_FILES.e2e} zapisz raport: najpierw tabelę ${E2E_TABLE_HEADER} z jednym wierszem na kryterium`,
        '(wynik: zaliczony, niezaliczony albo nie uruchomiony), potem dla każdego kryterium kroki i powód wyniku.',
        'Nie commituj i nie zmieniaj kodu aplikacji: o tym, które testy zostaną, decyduje osoba.',
        BINDING
      ].join(' ')
    case 'estimate':
      return [
        `Etap: wycena zadania ${key}. ${READ_ONLY} ${files}`,
        'Najpierw zbadaj powiązany kod, żeby zrozumieć, jak dziś działa.',
        `Potem zapisz w ${rel}/${DRAFT_FILES.estimate} komentarz dla klienta bez żargonu: lista pozycji z godzinami w przedziałach`,
        '(czas programisty pracującego z agentem), testy jako ostatnia pozycja, gdy mają sens, sekcja „Poza zakresem”',
        'i pytania, od których zależy liczba godzin.',
        SIZE_RULE(rel)
      ].join(' ')
    case 'comment':
      return [
        `Etap: szkic komentarza do trackera dla zadania ${key}. ${READ_ONLY} ${files}`,
        'Zbierz fakty: commity gałęzi zadania, STATE.md i kryteria akceptacji z TASK.md i SPEC.md.',
        'Notatki osoby sprawdź z tymi faktami; każdą niezgodność wypisz na początku szkicu w sekcji „Do wyjaśnienia”.',
        `Zapisz w ${rel}/${DRAFT_FILES.comment} nietechniczne podsumowanie: co zmieniono, jak to sprawdzić, uwagi.`
      ].join(' ')
    case 'mr':
      return [
        `Etap: szkic merge requesta dla zadania ${key}. ${READ_ONLY} ${files}`,
        `Pierwsza linia ${rel}/${DRAFT_FILES.mr} to tytuł zgodny ze wzorem projektu`,
        ctx.commitTemplate
          ? `(wzór commitów: ${ctx.commitTemplate.replace(/\s+/g, ' ').slice(0, 120)}).`
          : '(wzór odczytaj z historii commitów i gałęzi).',
        'Potem pusta linia i opis: co i dlaczego, lista zmian, jak przetestować, link do zadania z TASK.md.'
      ].join(' ')
  }
}
