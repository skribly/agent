/*
 * Tests the OpenCode provider setup: input checks, the entry (a variable name and never a key), and the edit of a real
 * temporary configuration file that keeps comments and unrelated keys, makes a backup, and never touches a provider that
 * Skribly did not write.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { providerEntry, readProvider, validateProvider } from '../src/shared/opencode-provider'
import { opencodeProvider } from '../src/main/services/opencode-provider'

let home = ''
const env = () => ({ home, env: {}, dataDir: path.join(home, 'data'), now: () => new Date('2026-11-15T10:00:00Z') })
const file = () => path.join(home, '.config', 'opencode', 'opencode.json')
const input = {
  id: 'acme',
  name: 'Acme',
  baseUrl: 'https://api.acme.example/v1/',
  apiKeyEnv: 'ACME_KEY',
  models: ['m-1', 'm-2']
}

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-oc-'))
})
afterEach(() => fs.rmSync(home, { recursive: true, force: true }))

describe('validateProvider', () => {
  it('cleans a good input', () => {
    expect(validateProvider(input)).toMatchObject({ baseUrl: 'https://api.acme.example/v1', models: ['m-1', 'm-2'] })
    expect(validateProvider({ ...input, baseUrl: 'http://localhost:11434/v1', apiKeyEnv: '' }).apiKeyEnv).toBe('')
  })
  it.each([
    [{ id: 'Bad Id' }, /Identyfikator/],
    [{ baseUrl: 'http://api.acme.example/v1' }, /https/],
    [{ baseUrl: 'https://user:pw@api.acme.example/v1' }, /nazwy użytkownika/],
    [{ baseUrl: 'nope' }, /pełnym adresem/],
    [{ apiKeyEnv: 'sk-live key' }, /zmiennej środowiskowej/],
    [{ models: [] }, /co najmniej jeden model/],
    [{ models: ['bad model'] }, /niedozwolone/]
  ])('refuses %j', (patch, message) => {
    expect(() => validateProvider({ ...input, ...patch })).toThrow(message)
  })
  it('writes a variable reference and no key', () => {
    const entry = JSON.stringify(providerEntry(validateProvider(input)))
    expect(entry).toContain('{env:ACME_KEY}')
    expect(readProvider('acme', JSON.parse(entry))?.apiKeyEnv).toBe('ACME_KEY')
  })
})

describe('opencodeProvider', () => {
  it('previews without writing, then applies with a backup and keeps comments and other keys', () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(file(), '{\n  // my theme\n  "theme": "dark"\n}\n')
    const preview = opencodeProvider(env(), 'preview', input)
    expect(preview.preview?.entry).toContain('"acme"')
    expect(fs.readFileSync(file(), 'utf8')).not.toContain('acme')
    const after = opencodeProvider(env(), 'apply', input)
    const text = fs.readFileSync(file(), 'utf8')
    expect(text).toContain('// my theme')
    expect(text).toContain('"theme": "dark"')
    expect(text).toContain('{env:ACME_KEY}')
    expect(after.providers.map((p) => p.id)).toEqual(['acme'])
    expect(fs.readdirSync(path.join(home, 'data', 'backups', 'agent-guard')).length).toBe(1)
  })

  it('creates the file when there is none, replaces its own entry and removes it', () => {
    opencodeProvider(env(), 'apply', input)
    opencodeProvider(env(), 'apply', { ...input, models: ['m-3'] })
    expect(opencodeProvider(env(), 'list').providers[0].models).toEqual(['m-3'])
    expect(opencodeProvider(env(), 'remove', { id: 'acme' }).providers).toEqual([])
  })

  it('never replaces or removes a provider it did not write', () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(
      file(),
      JSON.stringify({ provider: { acme: { npm: 'other', options: { apiKey: 'sk-literal' }, models: {} } } })
    )
    expect(() => opencodeProvider(env(), 'apply', input)).toThrow(/nie został dodany przez Skribly/)
    expect(() => opencodeProvider(env(), 'remove', { id: 'acme' })).toThrow(/poza Skribly/)
    expect(fs.readFileSync(file(), 'utf8')).toContain('sk-literal')
  })

  it('does not change a file that is not valid JSON', () => {
    fs.mkdirSync(path.dirname(file()), { recursive: true })
    fs.writeFileSync(file(), '{ not json')
    expect(() => opencodeProvider(env(), 'apply', input)).toThrow(/nie jest poprawnym JSON-em/)
    expect(fs.readFileSync(file(), 'utf8')).toBe('{ not json')
  })
})
