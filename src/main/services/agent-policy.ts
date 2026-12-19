/*
 * Reads the managed policy files and answers with the effective caps for a project folder.
 *
 * The machine file lives in the app data directory (policy.json). An optional ~/.skribly/policy.json applies to
 * every project on the machine, and a .skribly/policy.json in the project (or a parent, up to the git root) applies
 * to that tree. The files are read when asked, not watched. The Settings form writes only the machine file; a team
 * file is committed in the repository and is never rewritten here.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  mergePolicies,
  normalizePolicy,
  type AgentPolicy,
  type EffectivePolicy,
  type PolicySnapshot
} from '@shared/agent-policy'
import { dataDir } from '../store'

export const machinePolicyPath = (): string => path.join(dataDir(), 'policy.json')
export const homePolicyPath = (): string => path.join(os.homedir(), '.skribly', 'policy.json')
export const projectPolicyName = path.join('.skribly', 'policy.json')

const readFile = (file: string): AgentPolicy | undefined => {
  try {
    return normalizePolicy(JSON.parse(fs.readFileSync(file, 'utf8')))
  } catch {
    return undefined
  }
}

const isGitRoot = (dir: string): boolean => {
  const git = path.join(dir, '.git')
  try {
    return fs.existsSync(git)
  } catch {
    return false
  }
}

export function findProjectPolicy(start: string): string | undefined {
  let dir = path.resolve(start)
  for (;;) {
    const file = path.join(dir, projectPolicyName)
    if (fs.existsSync(file)) return file
    if (isGitRoot(dir)) return undefined
    const parent = path.dirname(dir)
    if (parent === dir) return undefined
    dir = parent
  }
}

export function effectivePolicy(projectPath?: string): EffectivePolicy {
  const parts: Array<{ policy: AgentPolicy; source: { kind: 'machine' | 'home' | 'project'; path: string } }> = []
  const home = homePolicyPath()
  const homePolicy = readFile(home)
  if (homePolicy) parts.push({ policy: homePolicy, source: { kind: 'home', path: home } })
  const machine = machinePolicyPath()
  const machinePolicy = readFile(machine)
  if (machinePolicy) parts.push({ policy: machinePolicy, source: { kind: 'machine', path: machine } })
  if (projectPath) {
    const file = findProjectPolicy(projectPath)
    const policy = file ? readFile(file) : undefined
    if (file && policy) parts.push({ policy, source: { kind: 'project', path: file } })
  }
  return mergePolicies(parts)
}

export const readMachinePolicy = (): AgentPolicy | undefined => readFile(machinePolicyPath())

export function policySnapshot(projectPath?: string): PolicySnapshot {
  return { effective: effectivePolicy(projectPath), machine: readMachinePolicy() }
}

export function writeMachinePolicy(policy: AgentPolicy, projectPath?: string): PolicySnapshot {
  const next = normalizePolicy({ ...policy, version: 1 })
  const file = machinePolicyPath()
  if (!next) {
    try {
      fs.unlinkSync(file)
    } catch {}
    return policySnapshot(projectPath)
  }
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.${Math.random().toString(36).slice(2, 10)}.tmp`
  try {
    fs.writeFileSync(tmp, `${JSON.stringify(next, null, 2)}\n`, { flag: 'wx' })
    fs.renameSync(tmp, file)
  } catch (error) {
    fs.rmSync(tmp, { force: true })
    throw error
  }
  return policySnapshot(projectPath)
}
