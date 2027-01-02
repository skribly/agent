/*
 * Manages reusable project pipelines and their execution history.
 * It stores pipeline definitions, starts pipeline runs, and reports run status and output.
 * A pipeline: several agents work one after another (stages) or in parallel (steps of one stage) on one goal. The handoff
 * goes through a handoff.md file in the project: every step appends its result and the next one reads it. It is what a
 * person does when copying the answer of one agent to another, minus the copying. A step can ask the person a question
 * with choices, wait for an answer (and an optional reason), or be withdrawn. A step or a whole run can name a
 * concurrency pool so only a few of that kind of work run at once and the rest wait in order. A run may carry tags and
 * a subject (a task, a pull request or a session) so it can be found from them. The run folder is made and handoff.md
 * written, read and appended through contained.ts without following a symbolic link, so a link planted in `.skribly/runs`
 * of a cloned repository never sends the handoff outside the project or feeds an outside file to the next agent. The
 * steps of a stage share the project folder, so each is given to the watch over sessions (session-watch.ts), which warns
 * when two of them change one file.
 *
 * A run is saved on every step change with the result of each finished step and a copy of its pipeline, and with the tokens
 * each step used, which the estimate before the next run is made of (shared/cost-estimate.ts). A failed step
 * pauses the run, and a run that was still running when the app closed is paused on the next start
 * (recoverPipelineRuns), including runs whose step was waiting on the limit brake. Resuming goes on from the first
 * stage that was not handed off: done steps keep their result, the others run again. A stage is appended to handoff.md
 * only when all of its steps are done. Every change of a run is also handed to the listeners of onPipelineRun inside
 * the main process.
 *
 * Before a Claude step that starts by itself (later stages of a manually started or resumed run, or every Claude step
 * of a scheduled run), the step waits while the limit brake holds and records the hold on both the step and the run.
 * The first stage started or resumed by hand starts at once; a run lifted from a schedule skips the brake as a whole.
 * `liftPipelineRun` lifts the hold for the whole run (later Claude steps of that run do not wait again) and is
 * forgotten when the run ends, stops or pauses; `pipelineStop` aborts any wait cleanly.
 */
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { parseSubject, parseTags, subjectLabel, type RunSubject } from '@shared/run-links'
import type { LimitHold, Pipeline, PipelineRun } from '@shared/types'
import { addRows } from '@shared/cost-estimate'
import { formatAnswer, parseAnswer, parseQuestion, type WaitingPipelineQuestion } from '@shared/pipeline-questions'
import os from 'node:os'
import { normalizePipeline, pruneLayout, upsertPipeline } from '@shared/pipeline-layout'
import { pipelineWorkId } from '@shared/pipeline-writers'
import { startingMode } from '@shared/permission-mode'
import { emit } from '../bus'
import { PROJECT_DIR } from '../legacy'
import { readJson, writeJson } from '../store'
import { ensureDir, readNoFollow, writeNew } from './contained'
import { excludeLocally } from './git'
import { runHeadless } from './headless'
import { getProject } from './projects'
import { untilSequential } from '../sequential'
import { acquirePool, cancelPoolWaiters, releasePool } from './concurrency-pools'
import { claudeHold, onBrakeTrigger } from './limit-brake'

export const DEFAULT_PIPELINES: Pipeline[] = [
  {
    id: 'plan-build-review',
    name: 'Plan → wykonanie → przegląd',
    description: 'Claude planuje, Codex wdraża, Claude sprawdza zmiany przed commitem.',
    steps: [
      {
        id: 'plan',
        agent: 'claude',
        role: 'Planista',
        stage: 1,
        allowEdits: false,
        prompt:
          'Przeanalizuj cel i projekt. Wypisz plan w krokach: pliki do zmiany, ryzyka, sposób weryfikacji. Nie zmieniaj plików.'
      },
      {
        id: 'build',
        agent: 'codex',
        role: 'Wykonawca',
        stage: 2,
        allowEdits: true,
        prompt:
          'Zrealizuj plan z pliku przekazania. Trzymaj się konwencji projektu. Uruchom sprawdzenia projektu i popraw błędy wynikające z Twoich zmian.'
      },
      {
        id: 'review',
        agent: 'claude',
        role: 'Recenzent',
        stage: 3,
        allowEdits: false,
        prompt:
          'Przejrzyj zmiany (git diff) pod kątem błędów, pominiętych przypadków i zgodności z planem. Wypisz problemy od najpoważniejszych i propozycję wiadomości commita w stylu historii repo.'
      }
    ]
  },
  {
    id: 'triple-audit',
    name: 'Trzy audyty równolegle',
    description:
      'Bezpieczeństwo, dostępność i SEO sprawdzane jednocześnie przez różnych agentów, potem jeden plan poprawek.',
    steps: [
      {
        id: 'sec',
        agent: 'claude',
        role: 'Bezpieczeństwo',
        stage: 1,
        allowEdits: false,
        prompt:
          'Przeprowadź przegląd bezpieczeństwa zmian i kluczowych modułów: wstrzyknięcia, autoryzacja, sekrety, zależności. Lista znalezisk z ważnością i plikiem.'
      },
      {
        id: 'a11y',
        agent: 'gemini',
        role: 'Dostępność',
        stage: 1,
        allowEdits: false,
        prompt:
          'Sprawdź komponenty interfejsu pod kątem WCAG 2.2 AA: etykiety, kontrast, obsługa klawiaturą, focus, ARIA. Lista znalezisk z plikiem i poprawką.'
      },
      {
        id: 'seo',
        agent: 'codex',
        role: 'SEO',
        stage: 1,
        allowEdits: false,
        prompt:
          'Sprawdź szablony stron pod kątem SEO: meta, nagłówki, canonical, dane strukturalne, sitemap, wydajność. Lista znalezisk z plikiem.'
      },
      {
        id: 'merge',
        agent: 'claude',
        role: 'Koordynator',
        stage: 2,
        allowEdits: false,
        prompt:
          'Połącz wyniki trzech audytów w jeden plan poprawek, uszereguj według ważności, usuń duplikaty i oszacuj pracochłonność.'
      }
    ]
  },
  {
    id: 'fix-test-docs',
    name: 'Poprawka, testy, dokumentacja',
    description: 'Codex poprawia, Claude dopisuje testy i uruchamia sprawdzenia, Gemini aktualizuje .docs.',
    steps: [
      {
        id: 'fix',
        agent: 'codex',
        role: 'Poprawka',
        stage: 1,
        allowEdits: true,
        prompt: 'Wprowadź poprawkę opisaną w celu. Minimalna zmiana, zgodna z konwencjami projektu.'
      },
      {
        id: 'tests',
        agent: 'claude',
        role: 'Testy',
        stage: 2,
        allowEdits: true,
        prompt:
          'Dopisz lub popraw testy dla tej zmiany i uruchom tylko testy, których zmiana dotyczy. Nie zmieniaj testów tylko po to, żeby przeszły.'
      },
      {
        id: 'docs',
        agent: 'gemini',
        role: 'Dokumentacja',
        stage: 3,
        allowEdits: true,
        prompt:
          'Zaktualizuj dokumentację w .docs/ (i README, jeśli trzeba) zgodnie z wprowadzoną zmianą. Tylko to, czego zmiana dotyczy.'
      }
    ]
  }
]

export function pipelinesList(): Pipeline[] {
  const saved = readJson<Pipeline[]>('pipelines', [])
  return saved.length ? saved.map(normalizePipeline) : DEFAULT_PIPELINES
}

export function pipelineSave(p: Pipeline): Pipeline {
  if (
    !p ||
    typeof p !== 'object' ||
    typeof p.id !== 'string' ||
    !p.id.trim() ||
    !Array.isArray(p.steps) ||
    p.steps.some((step) => !step || typeof step !== 'object')
  )
    throw new Error('Niepoprawny potok.')
  const clean = normalizePipeline({ ...p, layout: pruneLayout(p.layout, p.steps) })
  writeJson('pipelines', upsertPipeline(pipelinesList(), clean))
  return clean
}

export function pipelineRemove(id: string): void {
  writeJson(
    'pipelines',
    pipelinesList().filter((p) => p.id !== id)
  )
}

export type BrakeMode = 'manual' | 'scheduled' | 'lifted'

const MAX_TIMEOUT_MS = 2_147_483_647

interface BrakeWaiter {
  lift: () => void
}

const runs = new Map<string, PipelineRun>()
const controllers = new Map<string, AbortController>()
const waiting = new Map<string, { resolve: (withdrawn: boolean) => void }>()
const brakeWaiters = new Map<string, Set<BrakeWaiter>>()
const liftedRuns = new Set<string>()

function syncRunHold(run: PipelineRun): void {
  let best: LimitHold | undefined
  for (const step of run.steps) {
    if (!step.hold) continue
    if (!best || (step.hold.resetsAt ?? 0) > (best.resetsAt ?? 0)) best = { ...step.hold }
  }
  if (best) run.hold = best
  else delete run.hold
}

function waitForBrake(
  run: PipelineRun,
  state: PipelineRun['steps'][number],
  initial: LimitHold,
  signal: AbortSignal
): Promise<boolean> {
  if (signal.aborted) return Promise.resolve(false)
  return new Promise((resolve) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    let settled = false
    let unsub: (() => void) | undefined

    const cleanup = (): void => {
      if (timer) clearTimeout(timer)
      timer = undefined
      unsub?.()
      unsub = undefined
      signal.removeEventListener('abort', onAbort)
      const set = brakeWaiters.get(run.id)
      if (set) {
        set.delete(waiter)
        if (set.size === 0) brakeWaiters.delete(run.id)
      }
    }

    const finish = (go: boolean): void => {
      if (settled) return
      settled = true
      cleanup()
      resolve(go)
    }

    const arm = (hold: LimitHold): void => {
      if (timer) clearTimeout(timer)
      timer = undefined
      if (hold.resetsAt === undefined) return
      const delay = Math.max(1, Math.min(MAX_TIMEOUT_MS, hold.resetsAt - Date.now()))
      timer = setTimeout(() => {
        timer = undefined
        recheck()
      }, delay)
    }

    const recheck = (): void => {
      if (settled) return
      if (signal.aborted) {
        finish(false)
        return
      }
      const next = claudeHold('claude')
      if (!next) {
        finish(true)
        return
      }
      const changed =
        state.hold?.window !== next.window ||
        state.hold?.usedPercent !== next.usedPercent ||
        state.hold?.resetsAt !== next.resetsAt
      state.hold = { ...next }
      syncRunHold(run)
      if (changed) persist(run)
      arm(next)
    }

    const onAbort = (): void => finish(false)
    const waiter: BrakeWaiter = { lift: () => finish(true) }

    const set = brakeWaiters.get(run.id) ?? new Set<BrakeWaiter>()
    set.add(waiter)
    brakeWaiters.set(run.id, set)

    state.status = 'waiting'
    state.hold = { ...initial }
    syncRunHold(run)
    persist(run)

    signal.addEventListener('abort', onAbort, { once: true })
    unsub = onBrakeTrigger(recheck)
    arm(initial)
  })
}

export function liftPipelineRun(runId: string): boolean {
  const set = brakeWaiters.get(runId)
  if (!set || set.size === 0) return false
  liftedRuns.add(runId)
  const waiters = Array.from(set)
  for (const waiter of waiters) waiter.lift()
  return true
}

function waitKey(runId: string, stepId: string): string {
  return `${runId}:${stepId}`
}

function waitForAnswer(runId: string, stepId: string): Promise<boolean> {
  return new Promise((resolve) => {
    waiting.set(waitKey(runId, stepId), { resolve })
  })
}

function releaseWait(runId: string, stepId: string, withdrawn: boolean): void {
  const key = waitKey(runId, stepId)
  const pending = waiting.get(key)
  if (!pending) return
  waiting.delete(key)
  pending.resolve(withdrawn)
}

export function pipelineWaiting(): WaitingPipelineQuestion[] {
  const out: WaitingPipelineQuestion[] = []
  for (const run of runs.values()) {
    const pipeline = run.pipeline ?? pipelinesList().find((p) => p.id === run.pipelineId)
    for (const step of run.steps) {
      if (step.status !== 'waiting' || step.hold) continue
      const def = pipeline?.steps.find((s) => s.id === step.stepId)
      const question = parseQuestion({ ...def?.question, prompt: def?.question?.prompt || def?.prompt })
      if (!question) continue
      out.push({ runId: run.id, stepId: step.stepId, goal: run.goal, role: def?.role, question })
    }
  }
  return out
}

export function pipelineAnswer(opts: { runId: string; stepId: string; choice: string; reason?: string }): PipelineRun {
  const run = runs.get(opts.runId)
  if (!run) throw new Error('Nie ma takiego uruchomienia potoku.')
  const state = run.steps.find((s) => s.stepId === opts.stepId)
  const pipeline = run.pipeline ?? pipelinesList().find((p) => p.id === run.pipelineId)
  const def = pipeline?.steps.find((s) => s.id === opts.stepId)
  const question = parseQuestion({ ...def?.question, prompt: def?.question?.prompt || def?.prompt })
  if (!state || state.status !== 'waiting' || state.hold || !question || !waiting.has(waitKey(run.id, state.stepId)))
    throw new Error('To pytanie już nie czeka na odpowiedź.')
  const answer = parseAnswer(
    {
      choice: opts.choice,
      reason: opts.reason,
      answeredBy: ((): string => {
        try {
          return os.userInfo().username || 'local'
        } catch {
          return 'local'
        }
      })(),
      answeredAt: new Date().toISOString()
    },
    question
  )
  if (!answer) throw new Error('Niepoprawna odpowiedź na pytanie potoku.')
  state.answer = answer
  state.output = formatAnswer(answer)
  persist(run)
  releaseWait(run.id, state.stepId, false)
  return JSON.parse(JSON.stringify(run))
}

export function pipelineWithdraw(opts: { runId: string; stepId: string }): PipelineRun {
  const run = runs.get(opts.runId)
  if (!run) throw new Error('Nie ma takiego uruchomienia potoku.')
  const state = run.steps.find((s) => s.stepId === opts.stepId)
  if (!state || state.status !== 'waiting' || state.hold || !waiting.has(waitKey(run.id, state.stepId)))
    throw new Error('To pytanie już nie czeka na odpowiedź.')
  state.withdrawn = true
  persist(run)
  releaseWait(run.id, state.stepId, true)
  return JSON.parse(JSON.stringify(run))
}

const saved = (): PipelineRun[] => readJson<PipelineRun[]>('runs', [])

export function pipelineRuns(): PipelineRun[] {
  const stored = saved()
  const known = new Set(stored.map((r) => r.id))
  const unsaved = [...runs.values()].filter((r) => !known.has(r.id)).toReversed()
  return [...unsaved, ...stored.map((r) => runs.get(r.id) ?? r)].slice(0, 30)
}

const runListeners = new Set<(run: PipelineRun) => void>()

export function onPipelineRun(listener: (run: PipelineRun) => void): () => void {
  runListeners.add(listener)
  return () => runListeners.delete(listener)
}

export const runningPipelineIds = (): string[] =>
  [...runs.values()].filter((run) => run.status === 'running').map((run) => run.id)

function persist(run: PipelineRun, save = true) {
  runListeners.forEach((listener) => listener(run))
  emit('pipeline:update', JSON.parse(JSON.stringify(run)))
  if (save) writeJson('runs', [run, ...saved().filter((r) => r.id !== run.id)].slice(0, 30))
  if (save && run.status !== 'running' && !controllers.has(run.id)) runs.delete(run.id)
}

export function recoverPipelineRuns(now = new Date()): number {
  const all = saved()
  let count = 0
  for (const run of all) {
    if (run.status !== 'running' || runs.has(run.id)) continue
    run.status = 'paused'
    delete run.hold
    for (const step of run.steps) {
      if (step.status === 'running' || step.status === 'waiting') {
        step.status = 'pending'
        delete step.hold
        step.output += `\n⚠ Przerwane: aplikacja została zamknięta (${now.toISOString()}).\n`
      } else if (step.hold) {
        delete step.hold
      }
    }
    count++
  }
  if (count) writeJson('runs', all)
  return count
}

const NOFOLLOW = fs.constants.O_NOFOLLOW ?? 0

function readHandoff(file: string): string {
  return readNoFollow(file, Number.MAX_SAFE_INTEGER).toString('utf8')
}

function appendHandoff(file: string, text: string): void {
  const fd = fs.openSync(file, fs.constants.O_WRONLY | fs.constants.O_APPEND | NOFOLLOW)
  try {
    fs.writeSync(fd, text)
  } finally {
    fs.closeSync(fd)
  }
}

function execute(run: PipelineRun, pipeline: Pipeline, project: { path: string }, brake: BrakeMode = 'manual') {
  const controller = new AbortController()
  controllers.set(run.id, controller)
  const handoffFile = run.handoffFile
  const stages = [...new Set(pipeline.steps.map((s) => s.stage))].toSorted((a, b) => a - b)
  const freeStage =
    brake === 'manual'
      ? stages.find((stage) =>
          pipeline.steps
            .filter((s) => s.stage === stage)
            .some((step) => {
              const st = run.steps.find((r) => r.stepId === step.id)
              return !(st?.status === 'done' && st?.handedOff)
            })
        )
      : undefined
  void (async () => {
    const runSlot = `${run.id}:run`
    const gotRun = await acquirePool(pipeline.pool, runSlot, controller.signal)
    if (!gotRun || controller.signal.aborted) {
      for (const s of run.steps) if (s.status === 'pending') s.status = 'skipped'
      delete run.hold
      liftedRuns.delete(run.id)
      run.status = 'stopped'
      run.finishedAt = new Date().toISOString()
      controllers.delete(run.id)
      releasePool(pipeline.pool, runSlot)
      persist(run)
      return
    }
    try {
      await untilSequential(stages, async (stage) => {
        if (controller.signal.aborted) return true
        const steps = pipeline.steps.filter((s) => s.stage === stage)
        const stateOf = (id: string) => run.steps.find((s) => s.stepId === id)
        if (steps.every((step) => stateOf(step.id)?.status === 'done' && stateOf(step.id)?.handedOff)) return false
        const context = readHandoff(handoffFile).slice(-16_000)
        const results = await Promise.all(
          steps.map(async (step) => {
            const state = stateOf(step.id)
            if (!state) throw new TypeError('Brak stanu kroku potoku.')
            if (state.status === 'done') return { step, text: state.result ?? '', ok: true }
            const question = parseQuestion({
              ...step.question,
              prompt: step.question?.prompt || step.prompt
            })
            if (
              !question &&
              step.agent === 'claude' &&
              brake !== 'lifted' &&
              !liftedRuns.has(run.id) &&
              stage !== freeStage
            ) {
              const hold = claudeHold('claude')
              if (hold) {
                const go = await waitForBrake(run, state, hold, controller.signal)
                delete state.hold
                syncRunHold(run)
                if (!go || controller.signal.aborted) {
                  state.status = 'skipped'
                  state.finishedAt = new Date().toISOString()
                  persist(run)
                  return { step, text: '', ok: true }
                }
              }
            }
            const stepSlot = `${run.id}:${step.id}`
            const pooled = !question && !!step.pool
            if (pooled) {
              state.output = `Czeka na wolne miejsce w puli ${step.pool}.`
              persist(run)
              const got = await acquirePool(step.pool, stepSlot, controller.signal)
              if (!got || controller.signal.aborted) {
                state.output = ''
                state.status = 'skipped'
                state.finishedAt = new Date().toISOString()
                persist(run)
                return { step, text: '', ok: true }
              }
              state.output = ''
            }
            state.status = 'running'
            state.startedAt = new Date().toISOString()
            delete state.finishedAt
            persist(run)
            if (question) {
              state.status = 'waiting'
              persist(run)
              const withdrawn = await waitForAnswer(run.id, step.id)
              if (controller.signal.aborted || withdrawn) {
                state.status = 'skipped'
                state.output = withdrawn ? 'Pytanie wycofane.' : state.output
                return { step, text: withdrawn ? '_(pytanie wycofane)_' : '', ok: !controller.signal.aborted }
              }
              const text = state.output || (state.answer ? formatAnswer(state.answer) : '')
              state.status = 'done'
              state.result = text
              state.finishedAt = new Date().toISOString()
              persist(run)
              return { step, text, ok: true }
            }
            const prompt = [
              `Jesteś w roli: ${step.role}. ${step.prompt}`,
              `Cel całej pracy: ${run.goal}`,
              `Wyniki poprzednich agentów są w pliku ${path.relative(project.path, handoffFile)}. Oto jego aktualna treść:\n\n${context}`,
              'Odpowiedz zwięźle; Twoja odpowiedź trafi do następnego agenta.'
            ].join('\n\n')
            try {
              const result = await runHeadless({
                agent: step.agent,
                cwd: project.path,
                prompt,
                allowEdits: step.allowEdits,
                permissionMode: step.allowEdits ? startingMode(step.agent) : 'supervised',
                signal: controller.signal,
                watchId: pipelineWorkId(run.id, step.id),
                watchTitle: `${step.role} (${pipeline.name})`,
                onEvent: (event) => {
                  if (event.t === 'text') state.output += event.text
                  if (event.t === 'tool') state.output += `\n▸ ${event.name}: ${event.detail}\n`
                  if (event.t === 'error') state.output += `\n⚠ ${event.message}\n`
                  if (event.t === 'done' && event.usage) state.usage = addRows(state.usage ?? [], event.usage)
                  persist(run, false)
                }
              })
              state.status = controller.signal.aborted
                ? 'skipped'
                : result.code === 0 || result.text.trim()
                  ? 'done'
                  : 'failed'
              if (state.status === 'done') state.result = result.text
              return { step, text: result.text, ok: state.status === 'done' }
            } catch (error) {
              state.output += `\n⚠ ${(error as Error).message}\n`
              state.status = 'failed'
              return { step, text: '', ok: false }
            } finally {
              state.finishedAt = new Date().toISOString()
              persist(run)
              if (pooled) releasePool(step.pool, stepSlot)
            }
          })
        )
        if (controller.signal.aborted) return true
        if (results.some((r) => !r.ok)) {
          run.status = 'paused'
          return true
        }
        for (const r of results) {
          appendHandoff(
            handoffFile,
            `\n## Etap ${stage}: ${r.step.role} (${r.step.agent})\n\n${r.text.trim() || '_(brak odpowiedzi)_'}\n`
          )
          const state = stateOf(r.step.id)
          if (state) state.handedOff = true
        }
        persist(run)
        return false
      })
      if (run.status === 'running') {
        for (const s of run.steps) if (s.status === 'pending') s.status = 'skipped'
        run.status = controller.signal.aborted ? 'stopped' : 'done'
        run.finishedAt = new Date().toISOString()
      }
      delete run.hold
      controllers.delete(run.id)
      persist(run)
    } catch {
      for (const s of run.steps) delete s.hold
      delete run.hold
      run.status = 'paused'
      controllers.delete(run.id)
      persist(run)
    } finally {
      liftedRuns.delete(run.id)
      releasePool(pipeline.pool, runSlot)
    }
  })()
}

export async function pipelineRun(
  opts: {
    pipelineId: string
    projectId: string
    goal: string
    tags?: string[]
    subject?: RunSubject
  },
  brake: BrakeMode = 'manual'
): Promise<PipelineRun> {
  const pipeline = pipelinesList().find((p) => p.id === opts.pipelineId)
  if (!pipeline) throw new Error('Nie ma takiego potoku.')
  const project = getProject(opts.projectId)
  const id = randomUUID().slice(0, 8)
  const dir = path.join(project.path, PROJECT_DIR, 'runs', id)
  ensureDir(project.path, [PROJECT_DIR, 'runs', id])
  await excludeLocally(project.path, `${PROJECT_DIR}/`)
  const handoffFile = path.join(dir, 'handoff.md')
  const tags = parseTags(opts.tags)
  const subject = parseSubject(opts.subject)
  const subjectLine = subject
    ? `\nPowiązanie: ${subject.kind} ${subjectLabel(subject)}${subject.id !== subjectLabel(subject) ? ` (${subject.id})` : ''}\n`
    : ''
  const tagLine = tags.length ? `\nTagi: ${tags.join(', ')}\n` : ''
  writeNew(
    project.path,
    [PROJECT_DIR, 'runs', id, 'handoff.md'],
    `# Przekazanie — ${pipeline.name}\n\nCel: ${opts.goal}\n${subjectLine}${tagLine}`
  )
  const run: PipelineRun = {
    id,
    pipelineId: pipeline.id,
    projectId: project.id,
    goal: opts.goal,
    status: 'running',
    startedAt: new Date().toISOString(),
    steps: pipeline.steps.map((s) => ({ stepId: s.id, status: 'pending', output: '' })),
    handoffFile,
    pipeline
  }
  if (tags.length) run.tags = tags
  if (subject) run.subject = subject
  runs.set(id, run)
  persist(run)
  execute(run, pipeline, project, brake)
  return JSON.parse(JSON.stringify(run))
}

export function pipelineResume(runId: string): PipelineRun {
  const run = runs.get(runId) ?? saved().find((r) => r.id === runId)
  if (!run) throw new Error('Nie ma takiego przebiegu.')
  if (run.status !== 'paused' || controllers.has(run.id)) throw new Error('Wznowić można tylko wstrzymany przebieg.')
  const pipeline = run.pipeline ?? pipelinesList().find((p) => p.id === run.pipelineId)
  if (!pipeline) throw new Error('Nie ma takiego potoku.')
  if (!fs.existsSync(run.handoffFile)) throw new Error('Brakuje pliku przekazania tego przebiegu.')
  const project = getProject(run.projectId)
  liftedRuns.delete(run.id)
  delete run.hold
  for (const step of run.steps) {
    delete step.hold
    if (step.status !== 'done') step.status = 'pending'
  }
  run.status = 'running'
  delete run.finishedAt
  runs.set(run.id, run)
  persist(run)
  execute(run, pipeline, project, 'manual')
  return JSON.parse(JSON.stringify(run))
}

export function pipelineStop(runId: string): void {
  liftedRuns.delete(runId)
  controllers.get(runId)?.abort()
  cancelPoolWaiters(runId)
  const run = runs.get(runId)
  if (!run) return
  for (const step of run.steps) if (step.status === 'waiting') releaseWait(runId, step.stepId, true)
}
