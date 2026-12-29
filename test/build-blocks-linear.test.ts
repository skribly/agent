/*
 * check-build finds inline script and style blocks in one pass: `/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi` and
 * `/<style\b[^>]*>([\s\S]*?)<\/style\s*>/gi` took about 0.7 s for 16,000 unclosed openers.
 */
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const tool = fileURLToPath(new URL('../.tools/check-build.mjs', import.meta.url))

const run = (html: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'build blocks '))
  try {
    mkdirSync(join(dir, 'dist'))
    writeFileSync(join(dir, 'dist', 'index.html'), html)
    const started = Date.now()
    const result = spawnSync(process.execPath, [tool, 'dist'], { cwd: dir, encoding: 'utf8' })
    return { out: `${result.stdout}${result.stderr}`, status: result.status, ms: Date.now() - started }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

describe('inline script and style blocks in one pass', () => {
  it('still reports comments in inline script and style blocks with their lines', () => {
    const result = run(
      '<html>\n<script type="module">\n// one\n</script >\n<style>\n/* two */\n</STYLE>\n<script type="application/json">\n// skip\n</script>\n</html>\n'
    )
    expect(result.status).toBe(1)
    expect(result.out).toMatch(/index\.html:3: comment in inline script/)
    expect(result.out).toMatch(/index\.html:6: comment in inline style/)
    expect(result.out).not.toMatch(/index\.html:9/)
  })

  it('keeps reporting comments after characters whose lowercase form is longer', () => {
    const result = run('İ<script>\n// one\n</script>\nİ<STYLE>\n/* two */\n</STYLE>\n')
    expect(result.status).toBe(1)
    expect(result.out).toMatch(/index\.html:2: comment in inline script/)
    expect(result.out).toMatch(/index\.html:5: comment in inline style/)
  })

  it('reads 200 KB of unclosed openers in well under a second', () => {
    const result = run(`${'<script>'.repeat(25_000)}\n${'<style>'.repeat(25_000)}`)
    expect(result.ms).toBeLessThan(1000)
  })
})
