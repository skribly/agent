/*
 * Reads what one commit of the local history changed: the list of its files and the two versions of one of them. A
 * commit is compared with its first parent, so a merge shows what it brought into its branch; the first commit of a
 * repository is compared with nothing. Read-only: the hash must be a full or short hex hash and nothing is fetched.
 */
import { isCommitHash, parseNameStatus, type CommitDiff, type CommitFiles } from '@shared/commit-files'
import { run } from '../env'
import { languageOf } from './git'

const checked = (hash: unknown): string => {
  if (!isCommitHash(hash)) throw new Error('Niepoprawny identyfikator commita.')
  return hash
}

const checkedPath = (file: unknown): string => {
  if (typeof file !== 'string' || !file || file.includes('\0')) throw new Error('Niepoprawna ścieżka pliku.')
  return file
}

const firstParent = async (cwd: string, hash: string): Promise<string | undefined> => {
  const r = await run('git', ['rev-parse', '--verify', '--quiet', `${hash}^1^{commit}`], { cwd })
  return r.code === 0 ? r.stdout.trim() : undefined
}

export async function commitFiles(cwd: string, value: string): Promise<CommitFiles> {
  const hash = checked(value)
  const parent = await firstParent(cwd, hash)
  const range = parent ? [parent, hash] : ['--root', '--no-commit-id', hash]
  const r = await run('git', ['diff-tree', '-r', '-z', '-M', '--name-status', ...range], { cwd })
  if (r.code !== 0) throw new Error(r.stderr.trim() || 'Nie udało się odczytać commita.')
  return parseNameStatus(r.stdout)
}

const version = async (cwd: string, commit: string | undefined, file: string): Promise<string> => {
  if (!commit) return ''
  const r = await run('git', ['cat-file', 'blob', `${commit}:${file}`], { cwd })
  return r.code === 0 ? r.stdout : ''
}

export async function commitDiff(cwd: string, value: string, file: string, from?: string): Promise<CommitDiff> {
  const hash = checked(value)
  const path = checkedPath(file)
  const before = from === undefined ? path : checkedPath(from)
  const parent = await firstParent(cwd, hash)
  const [original, modified] = await Promise.all([version(cwd, parent, before), version(cwd, hash, path)])
  const binary = original.includes('\0') || modified.includes('\0')
  return { original, modified, language: languageOf(path), ...(binary ? { binary } : {}) }
}
