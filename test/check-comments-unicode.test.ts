/*
 * check-comments lowercases markup once before looking for the end of script and style elements,
 * and keeps the position after characters such as İ, which become longer in lowercase.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const tool = fileURLToPath(new URL('../.tools/check-comments.mjs', import.meta.url))

const run = (content: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'comments unicode '))
  try {
    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'src', 'page.astro'), content)
    const started = Date.now()
    const result = spawnSync(process.execPath, [tool, 'src', '--json'], { cwd: dir, encoding: 'utf8' })
    const parsed = JSON.parse(result.stdout || '{}') as { results: { lines: number[] }[] }
    return { lines: (parsed.results ?? []).flatMap((entry) => entry.lines), ms: Date.now() - started }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('script and style elements in the comment check', () => {
  it('finds comments inside and after elements that follow letters changing length in lowercase', () => {
    const result = run(
      '<p>İİİİİİİİİİİİİİİİİİİİİİ</p>\n<script>x</script>{/* after */}\n<!-- third -->\n<style>/* fourth */</style>'
    )
    expect(result.lines).toEqual([2, 3, 4])
  })

  it('reads many script elements without lowercasing the file for each one', () => {
    const result = run('<script>x</script>'.repeat(12_000) + '\n<!-- last -->')
    expect(result.lines).toEqual([2])
    expect(result.ms).toBeLessThan(3000)
  })
})
