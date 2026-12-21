/*
 * Tests the Claude Code pre-tool hook with a very long command. The classifier scans a line again for every `curl` it
 * finds, so a megabyte of `curl x | ` took minutes while the hook's timer could not fire; the hook now asks about a
 * command over 65536 characters without classifying it.
 */
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const hook = fileURLToPath(new URL('../resources/hooks/skribly-guard.mjs', import.meta.url))

function run(command: string) {
  return spawnSync(process.execPath, [hook], {
    input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
    encoding: 'utf8',
    timeout: 20000,
    env: { PATH: process.env.PATH ?? '' }
  })
}

describe('skribly-guard with a very long command', () => {
  it('asks quickly about a megabyte of curl and pipes', () => {
    const started = Date.now()
    const result = run('curl x | '.repeat(120000))
    expect(result.status).toBe(0)
    expect(Date.now() - started).toBeLessThan(5000)
    expect(JSON.parse(result.stdout).hookSpecificOutput.permissionDecision).toBe('ask')
    expect(result.stdout).toContain('65536')
  })

  it('still classifies a command at the limit and decides nothing for a harmless one', () => {
    expect(run('ls -la').stdout).toBe('')
    expect(JSON.parse(run('rm -rf build').stdout).hookSpecificOutput.permissionDecision).toBe('ask')
  })
})
