/*
 * Codex configuration headers are validated and read without repeated searches through the same spaces.
 */
import { describe, expect, it } from 'vitest'
import { parseCodexServers, validateCodexToml } from '../src/main/services/integrations'

const valid = (text: string): boolean => {
  try {
    validateCodexToml(text, 'config.toml')
    return true
  } catch {
    return false
  }
}

const earlierValid = (text: string): boolean => {
  const trimmed = text.trim()
  if (!trimmed || trimmed.startsWith('#')) return true
  if (trimmed.startsWith('[')) return /^\[{1,2}\s*[^[\]]+\s*\]{1,2}\s*(#.*)?$/.test(trimmed)
  return true
}

const earlier = (line: string): Array<[string, string]> => {
  const header = /^\s*\[(.+?)\]\s*(#.*)?$/.exec(line)
  if (!header) return []
  const m = /^mcp_servers\.(?:"([^"]+)"|([\w-]+))$/.exec((header[1] ?? '').trim())
  return m ? [[m[1] || m[2] || '', 'node']] : []
}

const servers = (list: ReturnType<typeof parseCodexServers>): Array<[string, string]> =>
  list.map((server) => [server.name, server.target])

describe('headers of Codex configuration', () => {
  it('validates headers as the earlier pattern did', () => {
    const parts = ['[', '[', ']', ']', ' ', 'a', '#', '\t', '\u2028', '\r', '"']
    let seed = 144
    const random = (count: number): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      return seed % count
    }
    for (let count = 0; count < 3000; count += 1) {
      let text = '['
      const length = random(9)
      for (let index = 0; index < length; index += 1) text += parts[random(parts.length)] ?? ''
      expect([valid(text), JSON.stringify(text)]).toEqual([earlierValid(text), JSON.stringify(text)])
    }
  })

  it('reads the same servers as the earlier pattern', () => {
    const suffixes = ['', ']', ' ]', ']]', ' # note', '# note\u2028x]', ' # a\u2028b', '\u2028# note', ' x]', '#a] #b']
    const names = [
      'mcp_servers.a',
      'mcp_servers."a]b"',
      'mcp_servers.a.env',
      '[mcp_servers.a',
      '',
      ']mcp_servers.a',
      'mcp_servers.a\u2028'
    ]
    for (const name of names) {
      for (const suffix of suffixes) {
        const header = ` [${name}]${suffix}`
        expect([servers(parseCodexServers(`${header}\ncommand = "node"`, 'config.toml')), header]).toEqual([
          earlier(header),
          header
        ])
      }
    }
  })

  it('reads long invalid headers once', () => {
    const started = Date.now()
    expect(valid(`[${' '.repeat(100_000)}x`)).toBe(false)
    expect(parseCodexServers(`[${']x'.repeat(50_000)}\ncommand = "node"`, 'config.toml')).toEqual([])
    expect(parseCodexServers(`[a${'] #x\u2028'.repeat(20_000)}`, 'config.toml')).toEqual([])
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
