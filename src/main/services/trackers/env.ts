/*
 * This service converts tracker accounts into agent session environment variables.
 * It selects available credentials while keeping secrets in the system store.
 * Trackers added in the settings reach agents as session environment variables, the same names the agent-skills skills
 * (task, tasks.mjs) use. Keys stay in the system credential store; no credentials.env is written to disk and the agent sees
 * them only in the process Skribly started. Jira Cloud (email + token) and Server/DC (PAT) differ in names. With several
 * accounts of one kind the account assigned to the project wins, then the first listed; AGENT_SKILLS_TRACKER points at the
 * tracker for bare numbers ("/task 123").
 */
import type { TrackerAccount } from '@shared/types'
import { withoutFinalSlashes } from '../../../shared/slash-edges'
import { withLegacyEnv } from '../../legacy'
import { getSecret } from '../../store'
import { listAccounts } from './index'

const stripApi = (url: string) => withoutFinalSlashes(url)

export function accountEnv(account: TrackerAccount, secret: string): Record<string, string> {
  const url = stripApi(account.url || '')
  switch (account.kind) {
    case 'skribly':
      return withLegacyEnv({ SKRIBLY_TRACKER_URL: url || 'http://localhost:8100', SKRIBLY_TRACKER_TOKEN: secret })
    case 'redmine':
      return { REDMINE_URL: url, REDMINE_API_KEY: secret }
    case 'jira':
      return account.user
        ? { JIRA_URL: url, JIRA_EMAIL: account.user, JIRA_API_TOKEN: secret }
        : { JIRA_URL: url, JIRA_PAT: secret }
    case 'github':
      return {
        GITHUB_TOKEN: secret,
        ...(url && !/^https:\/\/api\.github\.com$/.test(url) ? { GITHUB_API_URL: url } : {})
      }
    case 'gitlab':
      return { GITLAB_URL: url || 'https://gitlab.com', GITLAB_TOKEN: secret }
    case 'linear':
      return { LINEAR_API_KEY: secret }
  }
}

export async function trackerEnv(preferredId?: string): Promise<Record<string, string>> {
  const accounts = listAccounts().filter((a) => a.hasSecret)
  if (!accounts.length) return {}
  const ordered = [...accounts].toSorted((a, b) => Number(b.id === preferredId) - Number(a.id === preferredId))
  const secrets = await Promise.all(ordered.map((account) => getSecret(`tracker:${account.id}`)))
  const env: Record<string, string> = {}
  const seen = new Set<string>()
  for (const [i, account] of ordered.entries()) {
    if (seen.has(account.kind)) continue
    const secret = secrets[i]
    if (!secret) continue
    seen.add(account.kind)
    Object.assign(env, accountEnv(account, secret))
  }
  env.AGENT_SKILLS_TRACKER = (accounts.find((a) => a.id === preferredId) || ordered[0]).kind
  return env
}
