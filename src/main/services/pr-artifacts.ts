/*
 * Lists the build artifacts of a pull request through the GitHub CLI: the last commit of the pull request, the newest
 * workflow runs of that commit and the files each of them left. It only reads, runs when the person opens the list,
 * and downloads nothing; an artifact opens in the browser, which has the login GitHub asks for.
 */
import {
  parseArtifactRuns,
  parseArtifacts,
  parseArtifactSource,
  type ArtifactRun,
  type PrArtifact
} from '@shared/pr-artifacts'
import { run, which } from '../env'
import { eachSequential } from '../sequential'
import { prNumber } from './github'
import { guard } from './network'
import { getProject } from './projects'

const MAX_RUNS = 20
const ENV = { GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' }

export async function prArtifacts(projectId: string, number: number): Promise<PrArtifact[]> {
  const n = prNumber(number)
  const gh = which('gh')
  if (!gh) throw new Error('Brak GitHub CLI. Zainstaluj z https://cli.github.com, potem `gh auth login`.')
  guard('pull-requests')
  const cwd = getProject(projectId).path
  const read = async (args: string[]): Promise<unknown> => {
    const r = await run(gh, args, { cwd, timeout: 30_000, env: ENV })
    if (r.code !== 0) throw new Error(r.stderr.trim() || 'Nie udało się wczytać artefaktów.')
    try {
      return JSON.parse(r.stdout) as unknown
    } catch {
      throw new Error('Nie udało się wczytać artefaktów.')
    }
  }
  const source = parseArtifactSource(await read(['pr', 'view', n, '--json', 'url,headRefOid']))
  if (!source) throw new Error('Nie udało się wczytać artefaktów.')
  const ask = (path: string) => read(['api', '--hostname', source.host, `repos/${source.repo}/actions/${path}`])
  const runs = parseArtifactRuns(await ask(`runs?head_sha=${source.sha}&per_page=${MAX_RUNS}`))
  const found: PrArtifact[] = []
  await eachSequential(runs, async (one: ArtifactRun) => {
    found.push(...parseArtifacts(await ask(`runs/${one.id}/artifacts?per_page=100`), source, one))
  })
  return found
}
