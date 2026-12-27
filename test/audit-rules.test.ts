/*
 * This test file verifies secret detection, risky code rules, lockfile parsing, and audit scoring.
 * It protects the security audit analysis used by project scans.
 *
 * Fake secrets are assembled at run time so the repository holds no strings that look like real keys
 * (GitHub secret scanning would block the push, and the Skribly audit would flag its own tests).
 */

import { describe, expect, it } from 'vitest'
import type { AuditFinding } from '@shared/types'
import { parseLockfile, scanText, scoreFrom, severityFromCvss } from '../src/main/services/audits/rules'

const j = (...parts: string[]) => parts.join('')
const AWS = j('AK', 'IA', 'Q3RZ7XKD5VNM2PLW')
const AWS_DOCS_EXAMPLE = j('AK', 'IA', 'IOSFODNN7', 'EXAMPLE')
const GITHUB = j('gh', 'p_', 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7R8')
const GITLAB = j('gl', 'pat-', 'Ab12Cd34Ef56Gh78Ij90')
const SLACK = j('xo', 'xb-', '1234567890-abcdefghij')
const STRIPE = j('sk', '_live_', 'Pq4Pq4Pq4Pq4Pq4Pq4Pq4Pq4')
const GOOGLE = j('AI', 'za', 'Sy', 'Dk3Lm9Qx2Vb7Np4Rt8Wz1'.padEnd(33, 'q'))
const OPENAI = j('sk', '-proj-', 'Qw7'.repeat(16))
const ANTHROPIC = j('sk', '-ant-', 'api03-', 'Zx8'.repeat(12))
const JWT = j(
  'eyJhbGciOiJIUzI1NiJ9',
  '.',
  'eyJzdWIiOiIxMjM0NTY3ODkwIn0',
  '.',
  'dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U'
)
const PEM = (kind: string) => j('-----BEGIN ', kind, 'PRIVATE KEY', '-----')

const rules = (findings: AuditFinding[]) => findings.map((f) => f.rule)
const secrets = (file: string, text: string) => rules(scanText(file, text, 'secrets'))
const code = (file: string, text: string) => rules(scanText(file, text, 'code'))

describe('scanText — sekrety', () => {
  it('znajduje klucz AWS i maskuje go w opisie', () => {
    const [finding, ...rest] = scanText('src/config.ts', `export const key = "${AWS}"`, 'secrets')
    expect(rest).toEqual([])
    expect(finding).toMatchObject({
      id: 'aws-key:src/config.ts:1',
      kind: 'security',
      rule: 'aws-key',
      severity: 'critical',
      file: 'src/config.ts',
      line: 1
    })
    expect(finding.detail).toBe(`Znaleziono: ${AWS.slice(0, 4)}••••${AWS.slice(-2)}`)
    expect(finding.detail).not.toContain(AWS)
    expect(finding.fix).toBeTruthy()
  })

  it('podaje numer linii', () => {
    const findings = scanText('a.py', ['import os', '', `client = Github("${GITHUB}")`].join('\n'), 'secrets')
    expect(findings.map((f) => [f.rule, f.line])).toEqual([['github-token', 3]])
    expect(scanText('a.py', `TOKEN = "${GITHUB}"`, 'secrets').map((f) => f.rule)).toEqual([
      'github-token',
      'hardcoded-password'
    ])
  })

  it.each([
    ['github-token', `token: ${GITHUB}`],
    ['github-token', `auth ${j('github', '_pat_', 'A1b2'.repeat(16))}`],
    ['gitlab-token', `CI_TOKEN ${GITLAB}`],
    ['slack-token', `slack ${SLACK}`],
    ['stripe-key', `stripe(${'`'}${STRIPE}${'`'})`],
    ['openai-key', `OPENAI ${OPENAI}`],
    ['jwt', `auth = ${JWT}`],
    ['jwt', `const id = 'session-${JWT}'`]
  ])('rozpoznaje %s', (rule, line) => {
    expect(secrets('config.txt', line)).toContain(rule)
  })

  it('klucz Anthropic nie jest jednocześnie zgłaszany jako klucz OpenAI', () => {
    expect(secrets('agent.ts', `const k = ${ANTHROPIC}`)).toEqual(['anthropic-key'])
  })

  it('rozpoznaje klucze prywatne, także PGP', () => {
    expect(secrets('id_rsa', PEM('RSA '))).toEqual(['private-key'])
    expect(secrets('id_ed25519', PEM('OPENSSH '))).toEqual(['private-key'])
    expect(secrets('key.pem', PEM(''))).toEqual(['private-key'])
    expect(secrets('secret.asc', j('-----BEGIN PGP ', 'PRIVATE KEY BLOCK-----'))).toEqual(['private-key'])
    expect(secrets('cert.pem', '-----BEGIN CERTIFICATE-----')).toEqual([])
  })

  it('hasło wpisane w kod — także jako klucz JSON', () => {
    expect(secrets('db.js', `const password = 'hunter22'`)).toEqual(['hardcoded-password'])
    expect(secrets('settings.py', `API_KEY = "s3cr3tValue"`)).toEqual(['hardcoded-password'])
    expect(secrets('appsettings.json', `  "Password": "Tr0ub4dor&3",`)).toEqual(['hardcoded-password'])
    expect(secrets('config.yml', `token: '${['abcd', 'ef123456'].join('')}'`)).toEqual(['hardcoded-password'])
    expect(secrets('db.js', `const password = 'abc'`)).toEqual([])
    expect(secrets('db.js', `const password = process.env.DB_PASSWORD`)).toEqual([])
  })

  it('pomija przykłady, placeholdery i odwołania do zmiennych środowiskowych', () => {
    expect(secrets('README.md', `aws_access_key_id = ${AWS_DOCS_EXAMPLE}`)).toEqual([])
    expect(secrets('.env.example', `PASSWORD="<your-password>"`)).toEqual([])
    expect(secrets('config.ts', `password: "changeme123"`)).toEqual([])
    expect(secrets('config.ts', `const token = process.env.GH_TOKEN || "${GITHUB}"`)).toEqual([])
    expect(secrets('settings.py', `SECRET = os.environ.get("SECRET", "fallback-value")`)).toEqual([])
  })

  it('znajduje klucz w tagu HTML (znaczniki to nie placeholder)', () => {
    const html = `<script src="https://maps.googleapis.com/maps/api/js?key=${GOOGLE}&callback=init"></script>`
    expect(secrets('public/index.html', html)).toEqual(['google-key'])
  })

  it('pomija bardzo długie linie (zminifikowany kod)', () => {
    expect(secrets('bundle.min.js', `${'x'.repeat(2100)}${AWS}`)).toEqual([])
  })

  it('kilka reguł w jednym pliku, kolejność wg reguł', () => {
    const text = [`const a = "${GITHUB}"`, `const b = "${AWS}"`, PEM('EC ')].join('\n')
    expect(scanText('mixed.ts', text, 'secrets').map((f) => `${f.rule}@${f.line}`)).toEqual([
      'aws-key@2',
      'github-token@1',
      'private-key@3'
    ])
  })
})

describe('scanText — ryzykowny kod', () => {
  it('eval tylko w kodzie, bez metod .eval() (np. model.eval() w PyTorch)', () => {
    expect(code('src/a.js', 'const r = eval(input)')).toEqual(['eval'])
    expect(code('app.php', '<?php eval($code); ?>')).toEqual(['eval'])
    expect(code('train.py', 'model.eval()')).toEqual([])
    expect(code('notes.md', 'never use eval(x)')).toEqual([])
    expect(code('a.py', 'ast.literal_eval(text)')).toEqual([])
  })

  it.each([
    ['new-function', 'src/a.ts', 'const fn = new Function("a", body)'],
    ['inner-html', 'src/a.ts', 'el.innerHTML = html'],
    ['inner-html', 'src/A.tsx', '<div dangerouslySetInnerHTML={{ __html: html }} />'],
    ['inner-html', 'src/A.vue', '<div v-html="raw"></div>'],
    ['shell-injection', 'src/a.ts', 'execSync(`git log ${branch}`)'],
    ['shell-injection', 'run.py', 'subprocess.run(cmd, shell=True)'],
    ['shell-injection', 'run.py', 'os.system("rm -rf " + path)'],
    ['sql-concat', 'db.js', 'db.query("SELECT * FROM users WHERE id = " + id)'],
    ['sql-concat', 'db.ts', 'sql(`SELECT name FROM users WHERE id = ${id}`)'],
    ['sql-concat', 'db.ts', 'run(`DELETE FROM sessions WHERE token = ${token}`)'],
    ['sql-concat', 'db.ts', 'run(`UPDATE users SET name = ${name}`)'],
    ['sql-concat', 'db.ts', 'run(`insert into logs values (${v})`)'],
    ['sql-concat', 'db.py', 'cur.execute(f"SELECT * FROM users WHERE id = {uid}")'],
    ['unsafe-deserialize', 'a.py', 'data = pickle.loads(blob)'],
    ['unsafe-deserialize', 'a.py', 'cfg = yaml.load(text)'],
    ['tls-off', 'a.ts', 'https.request({ rejectUnauthorized: false })'],
    ['tls-off', 'a.py', 'requests.get(url, verify=False)'],
    ['weak-hash', 'a.ts', "crypto.createHash('md5')"],
    ['cors-any', 'server.ts', "res.setHeader('Access-Control-Allow-Origin', '*')"],
    ['debug-on', 'app/settings.py', 'DEBUG = True'],
    ['debug-on', '.env', 'APP_DEBUG=true'],
    ['http-url', 'config.json', '{ "api": "http://api.acme.io/v1" }']
  ])('%s: %s', (rule, file, line) => {
    expect(code(file, line)).toContain(rule)
  })

  it('zwykłe teksty interfejsu nie są zapytaniami SQL', () => {
    expect(code('ui.ts', 'toast(`Update ${name} now?`)')).toEqual([])
    expect(code('ui.ts', 'label = "Delete " + file.name')).toEqual([])
    expect(code('ui.ts', 'title = `Select ${count} items`')).toEqual([])
    expect(code('ui.py', 'print(f"Updated {count} rows")')).toEqual([])
    expect(
      code('ui.tsx', "<span>{UPDATE_TEXT[update.status]}{update.version ? ` Wersja ${update.version}` : ''}</span>")
    ).toEqual([])
  })

  it('bezpieczne warianty nie są zgłaszane', () => {
    expect(code('a.py', 'cfg = yaml.load(text, Loader=yaml.SafeLoader)')).toEqual([])
    expect(code('a.ts', "fetch('http://localhost:3000/api')")).toEqual([])
    expect(code('a.ts', 'execFile("git", ["log", branch])')).toEqual([])
    expect(code('main.py', 'DEBUG = True')).toEqual([])
  })

  it('opis to fragment linii kodu', () => {
    const [finding] = scanText('a.ts', '   el.innerHTML = html   ', 'code')
    expect(finding.detail).toBe('el.innerHTML = html')
    expect(finding.severity).toBe('medium')
  })
})

describe('parseLockfile', () => {
  it('package-lock v3: pakiety z node_modules, także zagnieżdżone i scoped, bez workspace i linków', () => {
    const lock = {
      name: 'app',
      lockfileVersion: 3,
      packages: {
        '': { name: 'app', version: '1.0.0' },
        'node_modules/lodash': { version: '4.17.20' },
        'node_modules/@scope/pkg': { version: '2.0.0' },
        'node_modules/a/node_modules/lodash': { version: '3.10.1' },
        'node_modules/linked': { resolved: 'packages/linked', link: true },
        'packages/linked': { name: 'linked', version: '0.1.0' }
      }
    }
    expect(parseLockfile('package-lock.json', JSON.stringify(lock))).toEqual([
      { ecosystem: 'npm', name: 'lodash', version: '4.17.20', source: 'package-lock.json' },
      { ecosystem: 'npm', name: '@scope/pkg', version: '2.0.0', source: 'package-lock.json' },
      { ecosystem: 'npm', name: 'lodash', version: '3.10.1', source: 'package-lock.json' }
    ])
  })

  it('package-lock v2: sekcja dependencies nie dubluje pakietów', () => {
    const lock = {
      lockfileVersion: 2,
      packages: { '': {}, 'node_modules/react': { version: '19.0.0' } },
      dependencies: { react: { version: '19.0.0' }, 'left-pad': { version: '1.3.0' } }
    }
    expect(parseLockfile('web/package-lock.json', JSON.stringify(lock)).map((d) => `${d.name}@${d.version}`)).toEqual([
      'react@19.0.0',
      'left-pad@1.3.0'
    ])
  })

  it('package-lock v1: tylko dependencies', () => {
    const lock = { lockfileVersion: 1, dependencies: { express: { version: '4.17.1' }, debug: { version: '2.6.9' } } }
    expect(parseLockfile('package-lock.json', JSON.stringify(lock)).map((d) => d.name)).toEqual(['express', 'debug'])
  })

  it('composer.lock: packages i packages-dev, bez prefiksu v', () => {
    const lock = {
      packages: [{ name: 'laravel/framework', version: 'v10.1.0' }],
      'packages-dev': [{ name: 'phpunit/phpunit', version: '10.0.0' }]
    }
    expect(parseLockfile('composer.lock', JSON.stringify(lock))).toEqual([
      { ecosystem: 'Packagist', name: 'laravel/framework', version: '10.1.0', source: 'composer.lock' },
      { ecosystem: 'Packagist', name: 'phpunit/phpunit', version: '10.0.0', source: 'composer.lock' }
    ])
  })

  it('requirements*.txt: tylko przypięte wersje, także z dodatkami [extra]', () => {
    const text = [
      '# zależności',
      'Django==4.2.1',
      'requests[security]==2.31.0',
      'flask>=2.0',
      'numpy == 1.26.0 ; python_version > "3.8"',
      '-r base.txt',
      'Django==4.2.1',
      ''
    ].join('\n')
    expect(parseLockfile('requirements-dev.txt', text).map((d) => `${d.ecosystem}:${d.name}@${d.version}`)).toEqual([
      'PyPI:Django@4.2.1',
      'PyPI:requests@2.31.0',
      'PyPI:numpy@1.26.0'
    ])
  })

  it('poetry.lock (także z CRLF)', () => {
    const text =
      '[[package]]\nname = "anyio"\nversion = "4.2.0"\ndescription = "x"\n\n[[package]]\r\nname = "idna"\r\nversion = "3.6"\r\n'
    expect(parseLockfile('poetry.lock', text).map((d) => `${d.name}@${d.version}`)).toEqual(['anyio@4.2.0', 'idna@3.6'])
  })

  it('uszkodzony albo nieobsługiwany plik daje pustą listę', () => {
    expect(parseLockfile('package-lock.json', '{ not json')).toEqual([])
    expect(parseLockfile('composer.lock', '')).toEqual([])
    expect(parseLockfile('yarn.lock', 'lodash@^4:\n  version "4.17.21"')).toEqual([])
    expect(parseLockfile('pnpm-lock.yaml', "lockfileVersion: '9.0'")).toEqual([])
  })
})

const f = (severity: AuditFinding['severity']): AuditFinding => ({
  id: severity,
  kind: 'security',
  rule: 'x',
  severity,
  title: '',
  detail: ''
})

describe('severityFromCvss / scoreFrom', () => {
  it('ważność z wyniku CVSS albo etykiety', () => {
    expect(severityFromCvss(9.8)).toBe('critical')
    expect(severityFromCvss(9)).toBe('critical')
    expect(severityFromCvss(7.5)).toBe('high')
    expect(severityFromCvss(5)).toBe('medium')
    expect(severityFromCvss(2.1)).toBe('low')
    expect(severityFromCvss(undefined, 'CRITICAL')).toBe('critical')
    expect(severityFromCvss(undefined, 'high')).toBe('high')
    expect(severityFromCvss(undefined, 'moderate')).toBe('medium')
    expect(severityFromCvss(undefined, 'LOW')).toBe('low')
  })

  it('bez danych — średnia', () => {
    expect(severityFromCvss()).toBe('medium')
    expect(severityFromCvss(0)).toBe('medium')
    expect(severityFromCvss(undefined, 'unknown')).toBe('medium')
  })

  it('wynik 0–100 z wagami ważności', () => {
    expect(scoreFrom([])).toBe(100)
    expect(scoreFrom([f('critical')])).toBe(75)
    expect(scoreFrom([f('high'), f('medium'), f('low'), f('info')])).toBe(85)
    expect(scoreFrom(Array.from({ length: 5 }, () => f('critical')))).toBe(0)
  })
})
