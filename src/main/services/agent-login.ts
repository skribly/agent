/*
 * The sign-in of the agents: the command that opens it and a check whether the person is signed in already, so an
 * install can go straight on to the sign-in and skip it when it is not needed. Claude Code, Codex, Cursor and
 * Antigravity CLI are asked with their own status command. Grok Build and Gemini CLI are only checked for the file their
 * sign-in leaves; the file is never read. When it is not known, the answer is false and the sign-in opens. Gemini CLI has
 * no sign-in command: it asks in its own screen, which stays open until the person is done (stays).
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { AgentId } from '@shared/types'
import { run, type RunResult } from '../env'
import { resolveAgent } from './agents'
import { networkBlocked } from './network'

export interface AgentLogin {
  command: string
  stays?: boolean
  status?: string[]
  signedIn?: (result: RunResult) => boolean
  file?: () => string
}

const inHome = (...parts: string[]) => path.join(os.homedir(), ...parts)

export const AGENT_LOGIN: Partial<Record<AgentId, AgentLogin>> = {
  claude: { command: 'claude auth login', status: ['auth', 'status'] },
  codex: { command: 'codex login', status: ['login', 'status'] },
  cursor: {
    command: 'cursor-agent login',
    status: ['status'],
    signedIn: (r) => r.code === 0 && /\blogged in\b/i.test(r.stdout) && !/\bnot logged in\b/i.test(r.stdout)
  },
  gemini: { command: 'gemini', stays: true, file: () => inHome('.gemini', 'oauth_creds.json') },
  grok: {
    command: 'grok login',
    file: () => path.join(process.env.GROK_HOME || inHome('.grok'), 'auth.json')
  },
  antigravity: { command: 'agy login', status: ['login', '--status'] }
}

export async function signedIn(id: AgentId): Promise<boolean> {
  const login = AGENT_LOGIN[id]
  if (login?.file) return fs.existsSync(login.file())
  const program = login?.status && resolveAgent(id)
  if (!login?.status || !program || networkBlocked('agent-login')) return false
  const result = await run(program, login.status, { timeout: 15_000 })
  return login.signedIn ? login.signedIn(result) : result.code === 0
}
