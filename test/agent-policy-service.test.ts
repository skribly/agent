/*
 * Tests where the main process reads the agent policy from, on made-up folders: the home file, the machine file in
 * the data folder and a project file found by walking up to the git root (never past it). A broken file is
 * skipped, and saving an empty machine policy removes the file.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

let root = ''
vi.mock('../src/main/store', () => ({ dataDir: () => path.join(root, 'data') }))

const svc = await import('../src/main/services/agent-policy')

const write = (file: string, value: unknown): void => {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value))
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-policy-'))
  vi.spyOn(os, 'homedir').mockReturnValue(path.join(root, 'home'))
})
afterEach(() => {
  vi.restoreAllMocks()
  fs.rmSync(root, { recursive: true, force: true })
})

describe('agent policy service', () => {
  it('finds a project policy up to the git root and not past it', () => {
    const repo = path.join(root, 'work', 'repo')
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
    fs.mkdirSync(path.join(repo, 'src', 'deep'), { recursive: true })
    write(path.join(root, 'work', '.skribly', 'policy.json'), { version: 1, networkOffRequired: true })
    expect(svc.findProjectPolicy(path.join(repo, 'src', 'deep'))).toBeUndefined()
    write(path.join(repo, '.skribly', 'policy.json'), { version: 1, agentGuardRequired: true })
    expect(svc.findProjectPolicy(path.join(repo, 'src', 'deep'))).toBe(path.join(repo, '.skribly', 'policy.json'))
  })

  it('merges the home, machine and project files and skips a broken one', () => {
    const repo = path.join(root, 'repo')
    fs.mkdirSync(path.join(repo, '.git'), { recursive: true })
    write(path.join(root, 'home', '.skribly', 'policy.json'), { version: 1, denyAutoUpdate: true })
    write(path.join(root, 'data', 'policy.json'), '{ not json')
    write(path.join(repo, '.skribly', 'policy.json'), { version: 1, networkOffRequired: true })
    const policy = svc.effectivePolicy(repo)
    expect(policy.denyAutoUpdate).toBe(true)
    expect(policy.networkOffRequired).toBe(true)
    expect(policy.sources.map((s) => s.kind).toSorted()).toEqual(['home', 'project'])
  })

  it('writes the machine policy and removes it when it is empty', () => {
    const snap = svc.writeMachinePolicy({ version: 1, maxPermissionMode: 'supervised' })
    expect(snap.machine?.maxPermissionMode).toBe('supervised')
    expect(fs.existsSync(svc.machinePolicyPath())).toBe(true)
    svc.writeMachinePolicy({ version: 1 })
    expect(fs.existsSync(svc.machinePolicyPath())).toBe(false)
    expect(svc.readMachinePolicy()).toBeUndefined()
  })
})
