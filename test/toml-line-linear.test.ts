/*
 * Tests that a value of a Codex config file with a long run of blanks in the middle is read in linear time. The line
 * pattern `(.+?)\s*$` rescans the run from every start in it, so 200 KB took about 40 s.
 */
import { describe, expect, it } from 'vitest'
import { parseCodexEntry } from '../src/main/services/mcp-health'
import { parseCodexServers } from '../src/main/services/integrations'

const millis = (fn: () => unknown): number => {
  const started = Date.now()
  fn()
  return Date.now() - started
}

const read = (value: string) => parseCodexServers(`[mcp_servers.a]\ncommand = ${value}\n`, 'c.toml')[0].target

const gap = ' '.repeat(200_000)

describe('reading a config line in linear time', () => {
  it('reads the servers of a Codex file with 200 KB of blanks inside a value in well under a second', () => {
    const text = `[mcp_servers.a]\ncommand = "x${gap}y"\n`
    expect(millis(() => parseCodexServers(text, 'config.toml'))).toBeLessThan(1000)
  })

  it('reads one entry of a Codex file with 200 KB of blanks inside a value in well under a second', () => {
    const text = `[mcp_servers.a]\ncommand = "x${gap}y"\n`
    expect(millis(() => parseCodexEntry(text, 'a'))).toBeLessThan(1000)
  })

  it('still drops the blanks after a value and the carriage return', () => {
    const text = '[mcp_servers.a]\r\ncommand = "node"   \r\n'
    expect(parseCodexEntry(text, 'a')?.command).toBe('node')
  })
})

describe('comments after a Codex value', () => {
  it('drops a comment after blanks and keeps a hash inside quotes or without a blank before it', () => {
    expect(read('node   # note')).toBe('node')
    expect(read('"a # b"')).toBe('a # b')
    expect(read('node#x')).toBe('node#x')
    expect(read('node # a # b')).toBe('node')
  })
})
