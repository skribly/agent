/*
 * The changes between two points a person chose on the review page (shared/compare-range.ts): the folder now, a commit
 * or the start of an agent's turn. Each point becomes a git object the app itself found: a snapshot tree of the folder, a
 * commit that exists in this repository, or the tree kept for that turn. The rest is a plain `git diff` of two objects;
 * the folder, the index and the branches are not touched.
 */
import { parsePoint, type ReviewRange, type TurnPoint } from '@shared/compare-range'
import type { ReviewFile } from '@shared/review'
import * as git from './git'
import { turnsOf } from './turn-snapshots'

export async function reviewTurns(cwd: string): Promise<TurnPoint[]> {
  return (await turnsOf(cwd)).toReversed().map(({ at, agent, title }) => ({ at, agent, title }))
}

async function objectOf(cwd: string, text: unknown): Promise<string> {
  const point = parsePoint(text)
  if (!point) throw new Error('Wybierz dwa punkty do porównania.')
  if (point.kind === 'now') {
    const tree = await git.snapshotTree(cwd)
    if (!tree) throw new Error('Nie udało się odczytać stanu tego folderu.')
    return tree
  }
  if (point.kind === 'commit') {
    if (!(await git.isCommit(cwd, point.hash))) throw new Error('Tego commita nie ma już w repozytorium.')
    return point.hash
  }
  const turn = (await turnsOf(cwd)).find((t) => t.at === point.at)
  if (!turn) throw new Error('Tej tury nie ma już w pamięci aplikacji. Wybierz inny punkt.')
  return turn.tree
}

export async function reviewRangeFiles(cwd: string, range: ReviewRange | undefined): Promise<ReviewFile[]> {
  const from = await objectOf(cwd, range?.from)
  const to = await objectOf(cwd, range?.to)
  return git.reviewObjects(cwd, from, to)
}
