/*
 * Tests loadShellEnv with a made-up login shell: the login shell's PATH comes first, the folders the app was started
 * with stay after it (a PATH set by the terminal that launched the app is not lost), variables the app already has are
 * kept, new ones are added, and a shell that prints nothing leaves the environment alone.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { loadShellEnv } from '../src/main/env'

const saved = { ...process.env }
let dir = ''

const fakeShell = (lines: string[]): string => {
  const file = path.join(dir, 'fake-shell')
  fs.writeFileSync(file, `#!/bin/sh\n${lines.map((l) => `echo '${l}'`).join('\n')}\n`, { mode: 0o755 })
  return file
}

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-shell-env-'))
})

afterEach(() => {
  for (const key of Object.keys(process.env)) if (!(key in saved)) delete process.env[key]
  Object.assign(process.env, saved)
  fs.rmSync(dir, { recursive: true, force: true })
})

describe.skipIf(process.platform === 'win32')('loadShellEnv', () => {
  it('puts the login PATH first and keeps the folders the app was started with', async () => {
    process.env.SHELL = fakeShell([
      '__SKRIBLY_ENV__',
      'PATH=/login/bin:/usr/bin',
      'SKRIBLY_TEST_NEW=from-shell',
      'SKRIBLY_TEST_OLD=from-shell',
      '__SKRIBLY_ENV__'
    ])
    process.env.PATH = '/launch/bin:/usr/bin'
    process.env.SKRIBLY_TEST_OLD = 'kept'
    await loadShellEnv()
    const parts = (process.env.PATH || '').split(path.delimiter)
    expect(parts.slice(0, 3)).toEqual(['/login/bin', '/usr/bin', '/launch/bin'])
    expect(parts.filter((p) => p === '/usr/bin')).toHaveLength(1)
    expect(process.env.SKRIBLY_TEST_NEW).toBe('from-shell')
    expect(process.env.SKRIBLY_TEST_OLD).toBe('kept')
  })

  it('leaves the environment alone when the shell prints nothing useful', async () => {
    process.env.SHELL = fakeShell(['no marker here'])
    process.env.PATH = '/launch/bin'
    await loadShellEnv()
    expect(process.env.PATH).toBe('/launch/bin')
  })
})
