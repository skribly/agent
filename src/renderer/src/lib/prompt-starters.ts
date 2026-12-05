/*
 * The context starters of the agent composer: the prompts offered while the input is empty, built from what the app
 * knows about the folder the agent works in.
 *
 * A task of the folder offers to resume it, changed files offer a review of the diff and a commit message, a failing
 * check offers its fix, and a file open in the Code view offers an explanation and tests. When the project has the
 * matching agent-skills skill (task, review, commit), the starter is that skill's command with the agent's prefix, so
 * the skill's own procedure runs; otherwise it is a short prompt. Texts are Polish like the rest of the interface; the
 * composer translates a starter when it puts it in the input.
 */
import type { PromptContext, Suggestion } from '@shared/prompt-suggest'

export interface StarterInput {
  context?: PromptContext
  openFile?: string
  skills: string[]
  prefix: '/' | '$'
}

const starter = (id: string, label: string, insert: string, detail?: string): Suggestion => ({
  id: `starter:${id}`,
  kind: 'starter',
  label,
  insert,
  ...(detail ? { detail } : {})
})

export function contextStarters({ context, openFile, skills, prefix }: StarterInput): Suggestion[] {
  const has = (name: string) => skills.includes(name)
  const out: Suggestion[] = []
  const task = context?.task
  if (task)
    out.push(
      starter(
        'task',
        `Wznów zadanie ${task.key}`,
        has('task')
          ? `${prefix}task ${task.key}`
          : `Wznów pracę nad zadaniem ${task.key}. Przeczytaj ${task.dir}/STATE.md i kontynuuj od następnego kroku.`,
        task.title
      )
    )
  if (context?.failing)
    out.push(
      starter(
        'failing',
        'Napraw nieudane sprawdzenie',
        `Sprawdzenie „${context.failing.title}” kończy się błędem. Uruchom je, znajdź przyczynę i popraw ją najmniejszą zmianą.`,
        context.failing.title
      )
    )
  if (context && context.changes > 0) {
    out.push(
      starter(
        'review',
        'Przejrzyj zmiany',
        has('review')
          ? `${prefix}review`
          : 'Przejrzyj niezatwierdzone zmiany (git diff) jak w code review: błędy, brakujące testy, ryzyka. Niczego nie zmieniaj.'
      ),
      starter(
        'commit',
        'Napisz commit',
        has('commit')
          ? `${prefix}commit`
          : 'Napisz wiadomość commita dla bieżących zmian w stylu historii projektu. Commit zrób dopiero po mojej zgodzie.'
      )
    )
  }
  if (openFile) {
    const name = openFile.split(/[\\/]/).pop() || openFile
    out.push(
      starter(
        'explain',
        'Wyjaśnij otwarty plik',
        `Wyjaśnij, co robi plik ${openFile} i jak łączy się z resztą projektu.`,
        name
      ),
      starter(
        'tests',
        'Napisz testy do otwartego pliku',
        `Napisz testy do pliku ${openFile} w konwencji projektu.`,
        name
      )
    )
  }
  return out
}
