/*
 * This test file verifies Cursor rule parsing, writing, naming, and agent installation behavior.
 * It protects the Cursor integration used to manage project instructions.
 */

import { describe, expect, it, vi } from 'vitest'
import { parseMdc, serializeMdc, slugRule } from '../src/main/services/cursor'
import { installPlan } from '../src/main/services/install'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/pty', () => ({
  createTerminal: vi.fn<(...args: unknown[]) => unknown>(),
  outputMark: vi.fn<(...args: unknown[]) => unknown>(),
  outputSince: vi.fn<(...args: unknown[]) => unknown>(),
  writeTerminal: vi.fn<(...args: unknown[]) => unknown>()
}))

describe('reguły Cursora (.mdc)', () => {
  it('czyta nagłówek i treść', () => {
    const r = parseMdc(
      '---\ndescription: Styl kodu\nglobs: src/**/*.ts, "*.css"\nalwaysApply: true\n---\n\n# Reguła\n- tak\n'
    )
    expect(r).toEqual({
      description: 'Styl kodu',
      globs: 'src/**/*.ts,*.css',
      alwaysApply: true,
      body: '# Reguła\n- tak\n'
    })
  })

  it('obsługuje globs jako listę YAML i brak nagłówka', () => {
    expect(parseMdc('---\nglobs:\n  - a/**\n  - "b/*.md"\nalwaysApply: false\n---\nx').globs).toBe('a/**,b/*.md')
    expect(parseMdc('tylko treść')).toEqual({ description: '', globs: '', alwaysApply: false, body: 'tylko treść' })
  })

  it('zapis i odczyt dają to samo', () => {
    const rule = { description: 'Opis\nw dwóch liniach', globs: '*.tsx', alwaysApply: false, body: '# Treść\n' }
    expect(parseMdc(serializeMdc(rule))).toEqual({ ...rule, description: 'Opis w dwóch liniach' })
  })

  it('nazwa pliku bez polskich znaków i spacji', () => {
    expect(slugRule('Styl komponentów React')).toBe('styl-komponentow-react')
    expect(slugRule('  !!  ')).toBe('')
  })
})

describe('instalacja przyciskiem', () => {
  it('agent npm wymaga Node.js, logowanie jest interaktywne', () => {
    expect(installPlan('claude')).toMatchObject({
      command: 'npm install -g @anthropic-ai/claude-code',
      requires: 'node'
    })
    expect(installPlan('login:gh')).toMatchObject({ interactive: true })
    expect(() => installPlan('nieznane')).toThrow('Nie wiem, jak zainstalować')
  })
})
