/*
 * Tests that anonymise-db judges psql by its exit code when psql ends before it reads all of its input. Such a run
 * leaves EPIPE on the pipe, and the tool read that as "psql could not start", so a run that went through failed.
 */
import { expect } from 'vitest'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, it } from 'vitest'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../.tools/anonymise-db.mjs', import.meta.url))
const subjects = [{ module: 'people', tables: [{ name: 'people.people', columns: { email: 'email' } }] }]

const runWith = (code: number) => {
  const dir = mkdtempSync(join(tmpdir(), 'anonymise epipe '))
  try {
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify(subjects))
    mkdirSync(join(dir, 'bin'))
    writeFileSync(join(dir, 'bin/psql'), `#!/bin/sh\nexit ${code}\n`)
    chmodSync(join(dir, 'bin/psql'), 0o755)
    return spawnSync(
      process.execPath,
      [script, '--manifest', 'manifest.json', '--database', 'postgres://localhost/app'],
      {
        cwd: dir,
        encoding: 'utf8',
        env: { ...process.env, PATH: `${join(dir, 'bin')}:${process.env['PATH'] ?? ''}` }
      }
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('anonymise-db and a psql that does not read its input', () => {
  it('accepts a psql that ends with 0 before it reads its input', () => {
    const result = runWith(0)
    expect(result.stderr).not.toMatch(/could not start/)
    expect(result.status).toBe(0)
  })

  it('reports the exit code of a psql that ends with 3 before it reads its input', () => {
    const result = runWith(3)
    expect(result.stderr).not.toMatch(/could not start/)
    expect(result.status).toBe(1)
    expect(result.stderr).toMatch(/psql exited with 3/)
  })
})
