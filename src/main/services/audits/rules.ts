/*
 * Defines offline audit rules and finding builders shared by project quality checks.
 * The security and web audit services use these rules to evaluate files without a browser.
 * The rules have no dependencies, so the audit works at once and offline (except the OSV vulnerability database).
 */
import type { AuditFinding, Severity } from '@shared/types'

interface Rule {
  id: string
  title: string
  severity: Severity
  re: RegExp
  fix: string
  files?: RegExp
}

export const SECRET_RULES: Rule[] = [
  {
    id: 'aws-key',
    title: 'Klucz dostępu AWS',
    severity: 'critical',
    re: /\b(AKIA|ASIA)[0-9A-Z]{16}\b/,
    fix: 'Unieważnij klucz w IAM i przenieś go do zmiennych środowiskowych lub menedżera sekretów.'
  },
  {
    id: 'github-token',
    title: 'Token GitHub',
    severity: 'critical',
    re: /\b(ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,}\b|\bgithub_pat_[A-Za-z0-9_]{60,}\b/,
    fix: 'Unieważnij token na github.com/settings/tokens i użyj sekretu CI.'
  },
  {
    id: 'gitlab-token',
    title: 'Token GitLab',
    severity: 'critical',
    re: /\bglpat-[A-Za-z0-9_-]{20,}\b/,
    fix: 'Unieważnij token w GitLabie.'
  },
  {
    id: 'slack-token',
    title: 'Token Slack',
    severity: 'high',
    re: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
    fix: 'Unieważnij token w ustawieniach aplikacji Slack.'
  },
  {
    id: 'stripe-key',
    title: 'Klucz Stripe (produkcyjny)',
    severity: 'critical',
    re: /\b(sk|rk)_live_[A-Za-z0-9]{20,}\b/,
    fix: 'Obróć klucz w panelu Stripe.'
  },
  {
    id: 'google-key',
    title: 'Klucz Google API',
    severity: 'high',
    re: /\bAIza[0-9A-Za-z_-]{35}\b/,
    fix: 'Ogranicz klucz do domen/API albo przenieś go na serwer.'
  },
  {
    id: 'openai-key',
    title: 'Klucz OpenAI',
    severity: 'critical',
    re: /\bsk-(?!ant-)(proj-)?[A-Za-z0-9_-]{32,}\b/,
    fix: 'Unieważnij klucz na platform.openai.com.'
  },
  {
    id: 'anthropic-key',
    title: 'Klucz Anthropic',
    severity: 'critical',
    re: /\bsk-ant-[A-Za-z0-9_-]{32,}\b/,
    fix: 'Unieważnij klucz w konsoli Anthropic.'
  },
  {
    id: 'private-key',
    title: 'Klucz prywatny w repozytorium',
    severity: 'critical',
    re: /-----BEGIN (RSA |EC |OPENSSH |DSA |PGP )?PRIVATE KEY( BLOCK)?-----/,
    fix: 'Usuń klucz z repozytorium i historii, wygeneruj nowy.'
  },
  {
    id: 'jwt',
    title: 'Token JWT w kodzie',
    severity: 'medium',
    re: /\beyJ[A-Za-z0-9_-]{10,}\.eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/,
    fix: 'Nie zapisuj tokenów w kodzie; pobieraj je w czasie działania.'
  },
  {
    id: 'hardcoded-password',
    title: 'Hasło wpisane w kod',
    severity: 'high',
    re: /\b(password|passwd|pwd|secret|api_?key|token)\b["']?\s*[:=]\s*["'][^"'\s]{6,}["']/i,
    fix: 'Przenieś wartość do zmiennej środowiskowej; w repo zostaw tylko .env.example bez wartości.'
  }
]

export const CODE_RULES: Rule[] = [
  {
    id: 'eval',
    title: 'Użycie eval()',
    severity: 'high',
    re: /(?<!\.)\beval\s*\(/,
    files: /\.(js|jsx|ts|tsx|mjs|cjs|php|py)$/,
    fix: 'Zastąp eval parserem danych (JSON.parse) albo jawną mapą operacji.'
  },
  {
    id: 'new-function',
    title: 'Kod budowany z tekstu (new Function)',
    severity: 'high',
    re: /new Function\s*\(/,
    files: /\.(js|jsx|ts|tsx|mjs|cjs)$/,
    fix: 'Nie wykonuj kodu złożonego z tekstu.'
  },
  {
    id: 'inner-html',
    title: 'Wstawianie HTML bez oczyszczenia',
    severity: 'medium',
    re: /\.innerHTML\s*=|dangerouslySetInnerHTML|v-html=/,
    files: /\.(js|jsx|ts|tsx|vue|svelte|html)$/,
    fix: 'Użyj textContent albo oczyść HTML (DOMPurify) przed wstawieniem.'
  },
  {
    id: 'shell-injection',
    title: 'Polecenie powłoki z interpolacją',
    severity: 'high',
    re: /\b(exec|execSync)\s*\(\s*`[^`]*\$\{|shell\s*=\s*True|os\.system\s*\(|subprocess\.\w+\([^)]*\+/,
    fix: 'Przekazuj argumenty jako tablicę (execFile, subprocess.run([...])) bez powłoki.'
  },
  {
    id: 'sql-concat',
    title: 'Zapytanie SQL sklejane z tekstu',
    severity: 'high',
    re: /["'`]\s*(SELECT\b[^"'`]*\bFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b[^"'`]*["'`]\s*\+|\b(SELECT\b[^;\n]*\bFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b[^;\n]*\$\{|f["'](SELECT\b[^"']*\bFROM|INSERT\s+INTO|UPDATE\s+\w+\s+SET|DELETE\s+FROM)\b[^"']*\{/i,
    fix: 'Użyj zapytań parametryzowanych albo ORM.'
  },
  {
    id: 'unsafe-deserialize',
    title: 'Niebezpieczna deserializacja',
    severity: 'high',
    re: /pickle\.loads?\(|yaml\.load\((?![^)]*SafeLoader)|\bunserialize\s*\(/,
    fix: 'Użyj formatu danych (JSON) albo bezpiecznego loadera (yaml.safe_load).'
  },
  {
    id: 'tls-off',
    title: 'Wyłączona weryfikacja TLS',
    severity: 'high',
    re: /rejectUnauthorized\s*:\s*false|verify\s*=\s*False|NODE_TLS_REJECT_UNAUTHORIZED\s*=\s*['"]?0|CURLOPT_SSL_VERIFYPEER\s*,\s*(false|0)/,
    fix: 'Włącz weryfikację certyfikatów; do testów użyj własnego CA.'
  },
  {
    id: 'weak-hash',
    title: 'Słaby skrót do haseł',
    severity: 'medium',
    re: /\b(md5|sha1)\s*\(|createHash\(\s*['"](md5|sha1)['"]/i,
    fix: 'Do haseł używaj bcrypt/argon2, do integralności SHA-256.'
  },
  {
    id: 'cors-any',
    title: 'CORS dla każdej domeny',
    severity: 'medium',
    re: /Access-Control-Allow-Origin['"]?\s*[,:]\s*['"]\*['"]|CORS_ALLOW_ALL_ORIGINS\s*=\s*True|origin:\s*['"]\*['"]/,
    fix: 'Ogranicz CORS do znanych domen.'
  },
  {
    id: 'debug-on',
    title: 'Tryb debug włączony w konfiguracji',
    severity: 'medium',
    re: /^\s*DEBUG\s*=\s*True|APP_DEBUG\s*=\s*true/m,
    files: /(settings\.py|\.env(\..*)?|config\.php)$/,
    fix: 'Włączaj debug tylko lokalnie, przez zmienną środowiskową.'
  },
  {
    id: 'http-url',
    title: 'Adres bez HTTPS w konfiguracji',
    severity: 'low',
    re: /["']http:\/\/(?!localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\]|example)[^"']+["']/,
    files: /\.(json|ya?ml|env|ts|js|py|php)$/,
    fix: 'Używaj https:// dla usług zewnętrznych.'
  }
]

const mask = (value: string) => (value.length <= 8 ? '••••' : `${value.slice(0, 4)}••••${value.slice(-2)}`)

export function scanText(file: string, text: string, kind: 'secrets' | 'code'): AuditFinding[] {
  const rules = kind === 'secrets' ? SECRET_RULES : CODE_RULES
  const findings: AuditFinding[] = []
  const lines = text.split('\n')
  for (const rule of rules) {
    if (rule.files && !rule.files.test(file)) continue
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]
      if (line.length > 2000) continue
      const m = rule.re.exec(line)
      if (!m) continue
      if (
        kind === 'secrets' &&
        /example|placeholder|changeme|your[_-]?|xxx|\*\*\*|<[\w -]*>|process\.env|os\.environ|getenv|env\(/i.test(line)
      )
        continue
      findings.push({
        id: `${rule.id}:${file}:${i + 1}`,
        kind: 'security',
        rule: rule.id,
        severity: rule.severity,
        title: rule.title,
        detail: kind === 'secrets' ? `Znaleziono: ${mask(m[0])}` : line.trim().slice(0, 160),
        file,
        line: i + 1,
        fix: rule.fix
      })
    }
  }
  return findings
}

export interface Dependency {
  ecosystem: 'npm' | 'PyPI' | 'Packagist'
  name: string
  version: string
  source: string
}

interface NpmLock {
  packages?: Record<string, { version?: string } | undefined>
  dependencies?: Record<string, { version?: string } | undefined>
}

interface ComposerLock {
  packages?: Array<{ name: string; version: unknown }>
  'packages-dev'?: Array<{ name: string; version: unknown }>
}

export function parseLockfile(file: string, text: string): Dependency[] {
  const base = file.split('/').pop() || file
  const deps: Dependency[] = []
  try {
    if (base === 'package-lock.json') {
      const json = JSON.parse(text) as NpmLock
      for (const [key, value] of Object.entries(json.packages || {})) {
        if (!key.includes('node_modules/') || !value?.version) continue
        const name = key.replace(/^.*node_modules\//, '')
        deps.push({ ecosystem: 'npm', name, version: value.version, source: file })
      }
      for (const [name, value] of Object.entries(json.dependencies || {})) {
        if (value?.version && !deps.some((d) => d.name === name))
          deps.push({ ecosystem: 'npm', name, version: value.version, source: file })
      }
    } else if (base === 'composer.lock') {
      const json = JSON.parse(text) as ComposerLock
      for (const p of [...(json.packages || []), ...(json['packages-dev'] || [])])
        deps.push({ ecosystem: 'Packagist', name: p.name, version: String(p.version).replace(/^v/, ''), source: file })
    } else if (/^requirements.*\.txt$/.test(base)) {
      for (const line of text.split('\n')) {
        const m = /^\s*([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?\s*==\s*([^\s;#]+)/.exec(line)
        if (m) deps.push({ ecosystem: 'PyPI', name: m[1], version: m[2], source: file })
      }
    } else if (base === 'poetry.lock') {
      for (const m of text.matchAll(/\[\[package\]\]\s*\nname = "([^"]+)"\s*\nversion = "([^"]+)"/g))
        deps.push({ ecosystem: 'PyPI', name: m[1], version: m[2], source: file })
    }
  } catch {}
  const seen = new Set<string>()
  return deps.filter((d) => {
    const k = `${d.ecosystem}:${d.name}@${d.version}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

export function severityFromCvss(score?: number, label?: string): Severity {
  const l = (label || '').toUpperCase()
  if (l === 'CRITICAL' || (score ?? 0) >= 9) return 'critical'
  if (l === 'HIGH' || (score ?? 0) >= 7) return 'high'
  if (l === 'MODERATE' || l === 'MEDIUM' || (score ?? 0) >= 4) return 'medium'
  if (l === 'LOW' || (score ?? 0) > 0) return 'low'
  return 'medium'
}

export function scoreFrom(findings: AuditFinding[]): number {
  const weight: Record<Severity, number> = { critical: 25, high: 10, medium: 4, low: 1, info: 0 }
  return Math.max(0, 100 - findings.reduce((s, f) => s + weight[f.severity], 0))
}
