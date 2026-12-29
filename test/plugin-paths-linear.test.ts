/*
 * Plugin paths and the extension guard remove final dots, spaces and slashes by reading from the end.
 */
import { describe, expect, it } from 'vitest'
import { isConfigPath } from '../resources/hooks/extension-guard-rules.mjs'
import { foldPart, foldPath, underPath } from '../src/shared/plugin-api'

const foldPartEarlier = (part: string): string =>
  part
    .normalize('NFC')
    .toLowerCase()
    .replace(/[. ]+$/, '')
const foldPathEarlier = (file: string): string => file.split('/').map(foldPartEarlier).join('/')

describe('plugin path normalisation', () => {
  it('normalises and compares paths the same way as the earlier patterns', () => {
    const values = [
      '',
      '.',
      '..',
      ' ',
      '/',
      'Data',
      'DATA. ',
      'data/child',
      'Data. .x',
      'data///',
      '/data',
      'İ. ',
      'e\u0301.',
      'data//x/'
    ]
    for (const a of values) {
      expect(foldPart(a)).toBe(foldPartEarlier(a))
      expect(foldPath(a)).toBe(foldPathEarlier(a))
      for (const b of values) {
        const wanted = foldPathEarlier(a)
        const base = foldPathEarlier(b.replace(/\/+$/, ''))
        expect(underPath(a, b)).toBe(wanted === base || wanted.startsWith(`${base}/`))
      }
    }
    expect(isConfigPath('/project', '/project/AGENTS.md. .')).toBe(true)
    expect(isConfigPath('/project', '/project/.MCP.json...')).toBe(true)
    expect(isConfigPath('/project', '/project/agents.md...txt')).toBe(false)
  })

  it('reads long plugin and guard paths in one pass', () => {
    const long = `${'. '.repeat(50_000)}x`
    const folder = `data/${'/'.repeat(5000)}x`
    const started = Date.now()
    expect(foldPart(`${long}. . `) === long).toBe(true)
    expect(underPath(`${folder}/file`, `${folder}///`)).toBe(true)
    expect(isConfigPath('/project', `/project/${long}`)).toBe(false)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
