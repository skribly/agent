/*
 * Runs the review of a chat's changes by a second agent: collects what changed in the chat's folder since the base
 * branch, or since the last commit when there is none or nothing differs from it, asks the chosen agent without the
 * right to edit, and returns its remarks. One review per chat runs at a time and can be stopped. The question goes to the
 * agent as an argument and a whole Windows command line holds 32,767 characters, so the diff is cut shorter there; the
 * agent reads the rest in the folder. Not every agent has a read-only mode, so the folder is compared before and after,
 * and the files that changed meanwhile are named, also when the review fails or is stopped: a fault of the agent is part of
 * the result then.
 */
import { diffText, MAX_REVIEW_DIFF, parseRemarks, reviewQuestion, type SecondReview } from '@shared/second-review'
import type { AgentId } from '@shared/types'
import { reviewFiles, reviewTurnFiles, snapshotTree } from './git'
import { runHeadless } from './headless'

const WINDOWS_DIFF = 16_000
const running = new Map<string, AbortController>()

export interface SecondReviewInput {
  chatId: string
  cwd: string
  agent: AgentId
  task?: string
  language: string
  base?: string
}

export async function secondReview(input: SecondReviewInput): Promise<SecondReview> {
  if (running.has(input.chatId)) throw new Error('Recenzja tej rozmowy już trwa.')
  const stop = new AbortController()
  running.set(input.chatId, stop)
  try {
    let found = await reviewFiles(input.cwd, 'merge-request', input.base)
    if (!found.files.length) found = await reviewFiles(input.cwd, 'uncommitted')
    if (!found.files.length) throw new Error('W folderze tej rozmowy nie ma zmian do sprawdzenia.')
    const { text, cut } = diffText(found.files, process.platform === 'win32' ? WINDOWS_DIFF : MAX_REVIEW_DIFF)
    const before = await snapshotTree(input.cwd)
    let fault = ''
    const result = await runHeadless({
      agent: input.agent,
      cwd: input.cwd,
      prompt: reviewQuestion({ diff: text, language: input.language, ...(input.task ? { task: input.task } : {}) }),
      allowEdits: false,
      readsFolder: true,
      timeoutMs: 10 * 60_000,
      signal: stop.signal,
      onEvent: (event) => {
        if (event.t === 'error') fault = event.message
      }
    })
    const touched = before ? (await reviewTurnFiles(input.cwd, before)).map((f) => f.path) : []
    const remarks = stop.signal.aborted ? undefined : parseRemarks(result.text)
    const reason = stop.signal.aborted
      ? 'Recenzja przerwana.'
      : (!result.text.trim() && fault) || 'Agent nie zwrócił listy uwag. Spróbuj jeszcze raz albo wybierz innego.'
    return {
      files: found.files.length,
      cut,
      remarks: remarks ?? [],
      ...(remarks ? {} : { fault: reason }),
      ...(found.base ? { base: found.base } : {}),
      ...(touched.length ? { touched } : {})
    }
  } finally {
    running.delete(input.chatId)
  }
}

export function stopSecondReview(chatId: string): void {
  running.get(chatId)?.abort()
}
