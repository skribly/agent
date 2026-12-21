/*
 * Tests that scripts/win-signed.mjs and .tools/anonymise-db.mjs run when the checkout is reached through a symbolic
 * link. They compared resolve(argv[1]) with the real path of the module, which differs through a link, so they did
 * nothing and exited 0: through a link the release job would have put no signed installer back and still passed.
 * Each is started through a link and answers with its usage.
 */
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

const root = join(import.meta.dirname, '..')
const made: string[] = []
afterEach(() => {
  for (const dir of made.splice(0)) rmSync(dir, { recursive: true, force: true })
})

const linked = (): { base: string; link: string } => {
  const base = mkdtempSync(join(tmpdir(), 'agent link '))
  made.push(base)
  const link = join(base, 'agent')
  symlinkSync(root, link)
  return { base, link }
}

describe('scripts started through a symbolic link, second batch', () => {
  it('win-signed.mjs prints its usage and exits 2', () => {
    const { base, link } = linked()
    const result = spawnSync(process.execPath, [join(link, 'scripts/win-signed.mjs')], { cwd: base, encoding: 'utf8' })
    expect(result.status).toBe(2)
    expect(result.stderr).toContain('usage: node scripts/win-signed.mjs')
  })

  it('anonymise-db.mjs prints its help', () => {
    const { base, link } = linked()
    const result = spawnSync(process.execPath, [join(link, '.tools/anonymise-db.mjs'), '--help'], {
      cwd: base,
      encoding: 'utf8'
    })
    expect(result.stdout + result.stderr).toContain('anonymise-db.mjs')
  })

  it('neither script keeps the comparison that is false through a link', () => {
    for (const file of ['scripts/win-signed.mjs', '.tools/anonymise-db.mjs'])
      expect(readFileSync(join(root, file), 'utf8')).not.toMatch(/resolve\(process\.argv\[1\]\)\s*===/u)
  })
})
