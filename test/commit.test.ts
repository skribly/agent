/*
 * This test file verifies commit style detection and proposal inference from branches, files, and history.
 * It protects commit message assistance and project-specific commit conventions.
 */

import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { GitFile } from '@shared/types'
import {
  COMMIT_MSG_HOOK,
  HOOK_MARK,
  TEMPLATES,
  detectStyle,
  inferScope,
  inferType,
  installHook,
  keyFromBranch,
  propose,
  stripTrailers,
  subjectFromBranch
} from '../src/main/services/commit'

const files = (kind: GitFile['kind'], ...paths: string[]) => paths.map((p) => ({ path: p, kind }))
const modified = (...paths: string[]) => files('modified', ...paths)

describe('detectStyle', () => {
  it('rozpoznaje Conventional Commits bez zakresu', () => {
    const style = detectStyle([
      'feat: add login',
      'fix: handle null user',
      'chore: bump deps',
      'docs: describe setup',
      'refactor: split module'
    ])
    expect(style.kind).toBe('conventional')
    expect(style.template).toBe(TEMPLATES.conventional)
    expect(style.confidence).toBe(1)
    expect(style.language).toBe('en')
    expect(style.capitalized).toBe(false)
  })

  it('wybiera wariant z zakresem, gdy przeważa (albo remisuje)', () => {
    expect(
      detectStyle(['feat(auth): add login', 'fix(api): handle null', 'chore: bump', 'feat(ui)!: new button']).kind
    ).toBe('conventional-scope')
    expect(detectStyle(['feat(auth): add login', 'fix(api): handle null', 'chore: bump', 'fix: typo']).kind).toBe(
      'conventional-scope'
    )
    expect(detectStyle(['feat(auth): add login', 'fix: handle null', 'chore: bump', 'fix: typo']).kind).toBe(
      'conventional'
    )
  })

  it('liczy oba warianty conventional razem przeciw innym stylom', () => {
    const style = detectStyle([
      'feat(a): x',
      'fix: y',
      'Plain one',
      'Plain two',
      'Plain three',
      'feat(b): z',
      'fix(c): w'
    ])
    expect(style.kind).toBe('conventional-scope')
    expect(style.confidence).toBeCloseTo(4 / 7)
  })

  it('rozpoznaje „[KEY] temat”', () => {
    const style = detectStyle(['[ABC-1] Add login', '[ABC-2] Fix crash', '[ABC-3] Update deps'])
    expect(style.kind).toBe('bracket-key')
    expect(style.template).toBe('[{key}] {subject}')
    expect(style.capitalized).toBe(true)
  })

  it('rozpoznaje „KEY: temat” (dwukropek opcjonalny)', () => {
    const style = detectStyle(['ABC-12: Add login', 'ABC-13: Fix crash', 'ABC-14 Update docs'])
    expect(style.kind).toBe('key-colon')
    expect(style.template).toBe('{key}: {subject}')
    expect(style.capitalized).toBe(true)
  })

  it('wielkość liter liczy z tematu po kluczu, nie z samego klucza', () => {
    expect(detectStyle(['ABC-12 add login', 'ABC-13 fix crash', 'ABC-14 update docs']).capitalized).toBe(false)
    expect(detectStyle(['[ABC-1] add login', '[ABC-2] fix crash']).capitalized).toBe(false)
  })

  it('rozpoznaje „#123 - temat”, „#123: temat” i „#123 temat”', () => {
    expect(detectStyle(['#12 - Add login', '#13: Fix crash', '#14 - Update docs']).kind).toBe('hash-key')
    const plainHash = detectStyle(['#101 Add login', '#102 Fix crash', '#103 Remove old api'])
    expect(plainHash.kind).toBe('hash-key')
    expect(plainHash.template).toBe('#{key} - {subject}')
    expect(plainHash.capitalized).toBe(true)
  })

  it('bez wzoru zostaje zwykły temat', () => {
    const style = detectStyle(['Add login page', 'Fix crash on start', 'Update readme'])
    expect(style.kind).toBe('plain')
    expect(style.template).toBe('{subject}')
    expect(style.capitalized).toBe(true)
  })

  it('rozpoznaje język polski', () => {
    expect(
      detectStyle(['feat: dodano logowanie', 'fix: poprawka błędu', 'chore: aktualizacja zależności']).language
    ).toBe('pl')
    expect(detectStyle(['feat: dodano logowanie', 'fix: x', 'fix: y', 'fix: z', 'fix: w']).language).toBe('en')
  })

  it('pomija merge i puste linie', () => {
    const style = detectStyle([
      'Merge branch "main" into dev',
      'Merge pull request #4 from a/b',
      '',
      'feat: a',
      'fix: b'
    ])
    expect(style.kind).toBe('conventional')
    expect(style.confidence).toBe(1)
  })

  it('pusta historia daje zwykły temat z zerową pewnością', () => {
    expect(detectStyle([])).toEqual({
      template: '{subject}',
      kind: 'plain',
      language: 'en',
      capitalized: false,
      confidence: 0
    })
  })
})

describe('inferType', () => {
  it('typ z prefiksu gałęzi ma pierwszeństwo', () => {
    expect(inferType(modified('README.md'), 'feature/ABC-1-login')).toEqual({
      type: 'feat',
      reason: 'gałąź „feature/ABC-1-login”'
    })
    expect(inferType(modified('src/a.ts'), 'bugfix/crash').type).toBe('fix')
    expect(inferType(modified('src/a.ts'), 'hotfix-urgent').type).toBe('fix')
    expect(inferType(modified('src/a.ts'), 'docs/readme').type).toBe('docs')
    expect(inferType(modified('src/a.ts'), 'Refactor/split').type).toBe('refactor')
  })

  it('tylko dokumentacja → docs', () => {
    expect(inferType(modified('README.md', 'docs/guide/intro.md', 'CHANGELOG.txt'), 'main').type).toBe('docs')
  })

  it('requirements.txt to zależności, nie dokumentacja', () => {
    expect(inferType(modified('requirements.txt'), 'main').type).toBe('build')
    expect(inferType(modified('requirements-dev.txt', 'pyproject.toml'), 'main').type).toBe('build')
  })

  it('tylko testy → test (także test_*.py w podkatalogach)', () => {
    expect(inferType(modified('src/a.test.ts', 'tests/test_api.py', 'e2e/login.spec.ts'), 'main').type).toBe('test')
    expect(inferType(modified('pkg/sub/test_utils.py', 'cmd/run_test.go'), 'main').type).toBe('test')
  })

  it('tylko workflow → ci; zależności z CI → build', () => {
    expect(inferType(modified('.github/workflows/ci.yml'), 'main').type).toBe('ci')
    expect(inferType(modified('package.json', 'package-lock.json', '.github/workflows/release.yml'), 'main').type).toBe(
      'build'
    )
    expect(inferType(modified('electron-builder.yml', 'vite.config.ts', 'tsconfig.web.json'), 'main').type).toBe(
      'build'
    )
  })

  it('przewaga nowych plików → feat, same usunięcia → refactor, reszta → fix', () => {
    expect(
      inferType([...files('added', 'src/a.ts'), ...files('untracked', 'src/b.ts'), ...modified('src/index.ts')], 'main')
    ).toEqual({ type: 'feat', reason: '2 nowych plików' })
    expect(inferType(files('deleted', 'src/old.ts', 'src/older.ts'), 'main').type).toBe('refactor')
    expect(inferType(modified('src/a.ts', 'src/b.ts'), 'main').type).toBe('fix')
    expect(inferType([], 'main').type).toBe('fix')
  })
})

describe('inferScope', () => {
  it('pakiet monorepo', () => {
    expect(inferScope(['packages/ui/src/button.tsx', 'packages/ui/index.ts'])).toBe('ui')
    expect(inferScope(['apps/web/a.ts', 'apps/web/b/c.ts'])).toBe('web')
  })

  it('jeden plik → jego nazwa bez rozszerzenia', () => {
    expect(inferScope(['src/main/services/commit.ts'])).toBe('commit')
    expect(inferScope(['src/Components/LoginForm.tsx'])).toBe('loginform')
    expect(inferScope(['src/a-very-long-file-name-that-is-useless.ts'])).toBeUndefined()
  })

  it('plik bez nazwy (.env) nie daje pustego zakresu', () => {
    expect(inferScope(['.env'])).toBeUndefined()
  })

  it('najgłębszy wspólny katalog, bez ogólnych nazw', () => {
    expect(inferScope(['src/main/services/commit.ts', 'src/main/services/git.ts'])).toBe('services')
    expect(inferScope(['src/Auth/Login.tsx', 'src/Auth/forms/Logout.tsx'])).toBe('auth')
    expect(inferScope(['src/a.ts', 'src/b.ts'])).toBeUndefined()
    expect(inferScope(['a/x.ts', 'b/y.ts'])).toBeUndefined()
    expect(inferScope(['packages/ui/a.ts', 'packages/api/b.ts'])).toBe('packages')
    expect(inferScope([])).toBeUndefined()
  })
})

describe('keyFromBranch / subjectFromBranch', () => {
  it('klucz zadania z nazwy gałęzi', () => {
    expect(keyFromBranch('feature/ABC-123-login')).toBe('ABC-123')
    expect(keyFromBranch('fix/123-crash')).toBe('123')
    expect(keyFromBranch('feature/#45-dark-mode')).toBe('45')
    expect(keyFromBranch('main')).toBeUndefined()
    expect(keyFromBranch('feature/v2-ui')).toBeUndefined()
  })

  it('temat ze słów gałęzi bez prefiksów, klucza i numerów', () => {
    expect(subjectFromBranch('feature/ABC-123-add-login-form', 'ABC-123')).toBe('add login form')
    expect(subjectFromBranch('feature/12-add-dark_mode', '12')).toBe('add dark mode')
    expect(subjectFromBranch('fix/crash')).toBeUndefined()
    expect(subjectFromBranch('main')).toBeUndefined()
  })
})

describe('propose', () => {
  const conventionalScoped = [
    'feat(api): add endpoint',
    'fix(ui): align button',
    'chore(deps): bump vite',
    'feat(auth): add oauth',
    'docs(readme): usage'
  ]

  it('wzór z historii, typ z gałęzi, zakres z katalogu, temat z gałęzi', () => {
    const p = propose({
      files: modified('src/auth/login.ts', 'src/auth/session.ts'),
      branch: 'feature/ABC-12-add-login-form',
      subjects: conventionalScoped
    })
    expect(p.message).toBe('feat(auth): add login form')
    expect(p.templateSource).toBe('history')
    expect(p.type).toBe('feat')
    expect(p.scope).toBe('auth')
    expect(p.alternatives).toEqual(['feat: add login form', '#ABC-12 - add login form'])
    expect(p.reasons[0]).toContain('feat')
    expect(p.reasons.some((r) => r.includes('100%'))).toBe(true)
  })

  it('wzór projektu, zadanie i klucz z trackera', () => {
    const p = propose({
      files: modified('src/a.ts'),
      branch: 'main',
      subjects: conventionalScoped,
      projectTemplate: '[{key}] {subject}',
      taskTitle: 'naprawa logowania.',
      taskKey: 'PROJ-7'
    })
    expect(p.message).toBe('[PROJ-7] Naprawa logowania')
    expect(p.templateSource).toBe('project')
    expect(p.reasons).toContain('wzór z ustawień projektu')
  })

  it('opis plików po angielsku, wielka litera jak w historii', () => {
    const p = propose({
      files: modified('src/a.ts', 'src/b.ts', 'lib/c.ts', 'lib/d.ts'),
      branch: 'main',
      subjects: ['Add x', 'Fix y', 'Update z', 'Remove w', 'Rename v']
    })
    expect(p.message).toBe('Update a, b, c and 1 more')
    expect(p.alternatives).toContain('fix: Update a, b, c and 1 more')
  })

  it('opis plików po polsku z ustawień projektu', () => {
    const p = propose({ files: modified('src/a.ts'), branch: 'main', subjects: ['feat: x', ''], projectLanguage: 'pl' })
    expect(p.message).toBe('fix: zmiany w a')
    expect(p.templateSource).toBe('default')
  })

  it('język z historii, gdy projekt ma „auto”', () => {
    const p = propose({
      files: modified('src/x.ts', 'src/y.ts'),
      branch: 'main',
      subjects: ['fix: poprawka błędu', 'feat: dodano eksport', 'chore: aktualizacja'],
      projectLanguage: 'auto'
    })
    expect(p.message).toBe('fix: zmiany w x, y')
  })

  it('„za mało historii” liczy prawdziwe tematy, nie pustą linię z końca git log', () => {
    const subjects = 'feat: a\nfix: b\nfix: c\nchore: d\n'.split('\n')
    expect(propose({ files: modified('src/a.ts'), branch: 'main', subjects }).templateSource).toBe('default')
    expect(
      propose({ files: modified('src/a.ts'), branch: 'main', subjects: [...subjects.slice(0, -1), 'docs: e', ''] })
        .templateSource
    ).toBe('history')
  })

  it('nie psuje skrótowców przy zmianie na małą literę', () => {
    const subjects = ['feat: add x', 'fix: fix y', 'chore: bump', 'docs: z', 'fix: w']
    expect(
      propose({ files: modified('src/a.ts'), branch: 'feat/x', subjects, taskTitle: 'API rate limits' }).message
    ).toBe('feat: API rate limits')
    expect(propose({ files: modified('src/a.ts'), branch: 'feat/x', subjects, taskTitle: 'Rate limits' }).message).toBe(
      'feat: rate limits'
    )
  })

  it('ostrzega, gdy wzór wymaga klucza, a go nie ma', () => {
    const p = propose({
      files: modified('src/a.ts'),
      branch: 'main',
      subjects: [],
      projectTemplate: '{key}: {subject}'
    })
    expect(p.reasons.some((r) => r.includes('brak numeru zadania'))).toBe(true)
    expect(p.message.endsWith('Update a')).toBe(true)
  })

  it('alternatywy są unikalne i różne od wiadomości', () => {
    const p = propose({ files: modified('README.md'), branch: 'main', subjects: [] })
    expect(p.alternatives).not.toContain(p.message)
    expect(new Set(p.alternatives).size).toBe(p.alternatives.length)
  })
})

describe('stripTrailers', () => {
  const body = 'feat: add login\n\nAdds the login form.\nFixes parsing of files generated by Codex CLI.'

  it('usuwa stopkę Claude Code i zostawia treść', () => {
    const message = `${body}\n\n🤖 Generated with [Claude Code](https://claude.com/claude-code)\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n`
    expect(stripTrailers(message)).toBe(body)
  })

  it.each([
    'Co-Authored-By: Claude Opus 4.5 <noreply@anthropic.com>',
    'Co-authored-by: claude[bot] <209825114+claude[bot]@users.noreply.github.com>',
    'Co-authored-by: Copilot <175728472+Copilot@users.noreply.github.com>',
    'Co-authored-by: Cursor Agent <cursoragent@cursor.com>',
    'Co-authored-by: aider (gpt-4o) <noreply@aider.chat>',
    'Co-Authored-By: Devin AI <158243242+devin-ai-integration[bot]@users.noreply.github.com>',
    'Co-authored-by: codex <codex@openai.com>',
    'Co-authored-by: gemini-code-assist[bot] <176961590+gemini-code-assist[bot]@users.noreply.github.com>',
    'co-authored-by: dependabot[bot] <support@github.com>',
    'Generated with Claude Code',
    'Generated by Codex',
    '🤖 Generated with Cursor',
    '   Co-Authored-By: Claude <noreply@anthropic.com>'
  ])('usuwa: %s', (line) => {
    expect(stripTrailers(`fix: x\n\n${line}`)).toBe('fix: x')
  })

  it.each([
    'Co-authored-by: Jan Kowalski <jan@example.com>',
    'Co-authored-by: Ali Haider <ali.haider@example.com>',
    'Co-authored-by: Anna Talbot <anna@example.com>',
    'Co-authored-by: Devin Smith <devin@example.com>',
    'Signed-off-by: Jan Kowalski <jan@example.com>',
    'Refs: ABC-12',
    'Fixes parsing of files generated by Codex CLI.',
    'Mention Claude and Copilot in the docs.'
  ])('zostawia: %s', (line) => {
    expect(stripTrailers(`fix: x\n\n${line}`)).toBe(`fix: x\n\n${line}`)
  })

  it('normalizuje CRLF i obcina puste linie na końcu', () => {
    expect(stripTrailers('fix: x\r\n\r\nbody\r\n\r\nCo-Authored-By: Claude <noreply@anthropic.com>\r\n')).toBe(
      'fix: x\n\nbody'
    )
    expect(stripTrailers('fix: x\n\nbody\n\n\n')).toBe('fix: x\n\nbody')
    expect(stripTrailers('')).toBe('')
  })
})

describe('hook commit-msg', () => {
  const dirs: string[] = []
  const tmp = () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-hook-'))
    dirs.push(dir)
    return dir
  }
  afterEach(() => {
    for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true })
  })

  it('zaczyna się od shebang i ma znacznik', () => {
    expect(COMMIT_MSG_HOOK.startsWith('#!/bin/sh\n')).toBe(true)
    expect(COMMIT_MSG_HOOK).toContain(HOOK_MARK)
  })

  it('installHook odkłada wcześniejszy hook i nie dubluje własnego', () => {
    const gitDir = tmp()
    fs.mkdirSync(path.join(gitDir, 'hooks'))
    const hook = path.join(gitDir, 'hooks', 'commit-msg')
    fs.writeFileSync(hook, '#!/bin/sh\necho previous\n')
    expect(installHook(gitDir)).toBe(hook)
    expect(fs.readFileSync(`${hook}.przed-skribly`, 'utf8')).toContain('previous')
    expect(fs.readFileSync(hook, 'utf8')).toBe(COMMIT_MSG_HOOK)
    expect(process.platform === 'win32' || (fs.statSync(hook).mode & 0o111) !== 0).toBe(true)
    installHook(gitDir)
    expect(fs.readFileSync(`${hook}.przed-skribly`, 'utf8')).toContain('previous')
  })

  const lines = [
    'Co-Authored-By: Claude <noreply@anthropic.com>',
    'Co-authored-by: Copilot <175728472+Copilot@users.noreply.github.com>',
    'Co-Authored-By: Devin AI <158243242+devin-ai-integration[bot]@users.noreply.github.com>',
    'co-authored-by: dependabot[bot] <support@github.com>',
    'Co-authored-by: aider (gpt-4o) <noreply@aider.chat>',
    '🤖 Generated with [Claude Code](https://claude.com/claude-code)',
    'Generated by Codex',
    '  Co-Authored-By: Claude <noreply@anthropic.com>',
    'Co-authored-by: Jan Kowalski <jan@example.com>',
    'Co-authored-by: Ali Haider <ali.haider@example.com>',
    'Co-authored-by: Anna Talbot <anna@example.com>',
    'Co-authored-by: Devin Smith <devin@example.com>',
    'Fixes parsing of files generated by Codex CLI.',
    'Mention Claude in the docs.'
  ]

  it.skipIf(process.platform === 'win32')('usuwa te same linie co stripTrailers i uruchamia wcześniejszy hook', () => {
    const dir = tmp()
    const hook = path.join(dir, 'commit-msg')
    fs.writeFileSync(hook, COMMIT_MSG_HOOK, { mode: 0o755 })
    fs.writeFileSync(`${hook}.przed-skribly`, '#!/bin/sh\necho "chained" >> "$1"\n', { mode: 0o755 })
    for (const line of lines) {
      const file = path.join(dir, 'COMMIT_EDITMSG')
      const message = `fix: x\n\nbody\n${line}\n`
      fs.writeFileSync(file, message)
      execFileSync('sh', [hook, file])
      const result = fs.readFileSync(file, 'utf8')
      expect(result.endsWith('chained\n')).toBe(true)
      const keptByHook = result.split('\n').includes(line)
      const keptByApp = stripTrailers(message).split('\n').includes(line)
      expect({ line, kept: keptByHook }).toEqual({ line, kept: keptByApp })
    }
  })
})
