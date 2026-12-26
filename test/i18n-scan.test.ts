/*
 * Unit tests for the interface string scanner (scripts/lib/i18n-scan.mjs): the blind spots the first version had.
 * A string counts as covered only when the app's own lookup finds it without filling a template with Polish text,
 * and the scanner sees templates that read a property, JSX text that ends with a bracket, quoted sentences without
 * Polish letters, the label props of custom components, label fields of object literals and both words of a ternary.
 * It also sees a label with a colon after its first word, a one-word label with a colon and the message of attempt()
 * after an arrow function, and leaves product names such as Copilot CLI alone. The signs of code that ordinary writing
 * uses too (a semicolon, an equals sign, a question mark after a bracket, a placeholder in a path) do not hide a
 * sentence, neither does its length, and code between two tags still stays out.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { missingFrom, scanRenderer } from '../scripts/lib/i18n-scan.mjs'

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-scan-'))
fs.mkdirSync(path.join(root, 'src/renderer/src/components'), { recursive: true })
fs.writeFileSync(
  path.join(root, 'src/renderer/src/components/Probe.tsx'),
  [
    'export function Probe({ item, ok }) {',
    '  toast(ok, `Zapisano serwer ${item.name}: ${item.list.join(", ")}`)',
    '  const label = ok ? "x" : \'Nowy dodatek\'',
    "  attempt(async () => api.save(fn()), 'Zapisano potok.')",
    '  const kinds = [{ urlLabel: \'Adres GitLaba\', urlHint: "Adres serwera w sieci." }]',
    "  const rows = [['Kod: szybkie otwieranie pliku', ['P']], ['Copilot CLI', []], ['Docker OK', []]]",
    "  attempt(() => save({ editor: 'cursor' }), 'Cursor jest teraz edytorem Skribly.')",
    "  const empty = 'W tej kategorii nie ma wtyczek.'",
    '  const head = <span>Dla:</span>',
    "  return <p>Zmieniono nazwę (opcjonalnie)<Row confirmLabel=\"Usuń na stałe\" /> {ok ? 'Zwiń' : 'Konfiguruj'}</p>",
    '}',
    ''
  ].join('\n')
)
const { found } = scanRenderer(root)
afterAll(() => fs.rmSync(root, { recursive: true, force: true }))

const scan = (...lines: string[]): string[] => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'i18n-prose-'))
  fs.mkdirSync(path.join(dir, 'src/renderer/src'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'src/renderer/src/Probe.tsx'), lines.join('\n'))
  const keys = [...scanRenderer(dir).found.keys()]
  fs.rmSync(dir, { recursive: true, force: true })
  return keys
}

describe('sentences with signs of code', () => {
  it.each([
    'Osobny worktree z własną gałęzią; folder główny zostaje.',
    'Potok ruszył. Postęp widać na grafie; Skribly powiadomi o końcu.',
    'Można tak (np. instalacja zależności; uruchomi się znowu).',
    'Puste = wszystkie, do których token ma dostęp.',
    'Zmienne środowiskowe (KLUCZ=wartość, jedna na linię)',
    'np. npm ci (puste = nic)',
    'np. WEB, org/web, api-odjazdow',
    'Puste = github.com. GitHub Enterprise: https://github.firma.pl/api/v3.',
    'Usunąć wiszące obrazy bez tagu (docker image prune)?',
    'Kopie robocze agentów (pusty = ~/.skribly/worktrees/<repo>/<gałąź>).',
    `Długi opis. ${'Zażółć gęślą jaźń. '.repeat(40)}Koniec.`
  ])('reads: %s', (text) => {
    expect(scan(`const a = { text: '${text}' }`)).toEqual([text])
  })

  it('reads them in JSX text and in a template', () => {
    expect(scan('const a = <p>Osobna gałąź; folder zostaje.</p>')).toEqual(['Osobna gałąź; folder zostaje.'])
    expect(scan('toast(ok, `Usunąć gałąź ${name} (git branch -d)? Zmiany zostaną.`)')).toEqual([
      'Usunąć gałąź {0} (git branch -d)? Zmiany zostaną.'
    ])
  })

  it('still leaves out code between two tags', () => {
    expect(
      scan(
        'const a = (x: Array<string>) => x.length > 0; const żółć = f(x) ? 1 : 2; let b: Set<number>',
        "if (a > b) return ok(c) ? d : 'ó'; else x = y <z"
      )
    ).toEqual([])
  })
})

describe('i18n scanner', () => {
  it('reads a template that uses a property and turns it into a numbered key', () => {
    expect([...found.keys()]).toContain('Zapisano serwer {0}: {1}')
  })

  it('reads a quoted sentence without Polish letters', () => {
    expect([...found.keys()]).toContain('Nowy dodatek')
  })

  it('reads the message of attempt() after a call in its first argument', () => {
    expect([...found.keys()]).toContain('Zapisano potok.')
  })

  it('reads labels with a colon, a short label with a colon and sentences without Polish letters', () => {
    const keys = [...found.keys()]
    for (const key of [
      'Kod: szybkie otwieranie pliku',
      'Cursor jest teraz edytorem Skribly.',
      'W tej kategorii nie ma wtyczek.',
      'Dla'
    ])
      expect(keys).toContain(key)
  })

  it('leaves product names alone', () => {
    const keys = [...found.keys()]
    for (const key of ['Copilot CLI', 'Docker OK']) expect(keys).not.toContain(key)
  })

  it('reads JSX text that ends with a bracket', () => {
    expect([...found.keys()].some((k) => k.startsWith('Zmieniono nazwę'))).toBe(true)
  })

  it('reads the label props of a custom component, label fields of an object and both words of a ternary', () => {
    const keys = [...found.keys()]
    for (const key of ['Usuń na stałe', 'Adres GitLaba', 'Adres serwera w sieci.', 'Zwiń', 'Konfiguruj'])
      expect(keys).toContain(key)
  })

  it('does not count a text as covered when a template would fill it with Polish words', () => {
    const dict = { 'Zamknij {0}': 'Close {0}', 'Panel {0}': 'Pane {0}', Agenci: 'Agents' }
    const keys = ['Zamknij bez zapisu', 'Panel agenta na start', 'Zamknij plan.md', 'Panel Claude Code', 'Panel Agenci']
    const probe = new Map(keys.map((k) => [k, { count: 1, files: new Set<string>() }]))
    expect(missingFrom(probe, dict)).toEqual(['Zamknij bez zapisu', 'Panel agenta na start'])
  })

  it('does not count a word as covered only because it sits inside a template key', () => {
    const dict = { 'Zapisać serwer {0} w konfiguracji agenta? Treść': 'x' }
    expect(missingFrom(new Map([['Treść', { count: 1, files: new Set() }]]), dict)).toEqual(['Treść'])
  })

  it('counts a key as covered when the app lookup resolves it', () => {
    const dict = { 'Zapisano serwer {0}: {1}': 'Saved {0}: {1}' }
    expect(missingFrom(new Map([['Zapisano serwer a: b', { count: 1, files: new Set() }]]), dict)).toEqual([])
  })
})
