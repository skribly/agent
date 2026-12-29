# Audits

The **Audits** view (`⌘7`) checks a project for security (secrets, risky patterns, vulnerable dependencies from
OSV.dev) and a running site for accessibility (axe-core, WCAG 2.2 A/AA) and SEO. You send selected findings to an
agent as a task with one click.

← [Documentation index](../README.md)

## How to do it

1. Pick a project in the top bar and a tab: **Security**, **Accessibility (WCAG)** or **SEO**.
2. For WCAG and SEO, enter the page URL. By default it is the project's dev URL or the page open in the
   [Browser](browser.md). The 🛡 button in the browser brings the current URL here.
3. **Run audit** (or `Enter` in the URL field).
4. Filter by severity, click a finding to see details, the fix, **Open file** or **Documentation**.
5. Select findings and click **Fix with an agent (N)**, or **Fix this** next to a single one.

## Score

Every report has a score of 0–100: starting from 100, 25 is subtracted for a critical finding, 10 for high, 4 for
medium, 1 for low and 0 for informational. Findings are sorted from most severe.

## Security

The scan covers files tracked by git (`git ls-files`), up to 1 MB, with code and config extensions (`js`, `ts`,
`py`, `php`, `rb`, `go`, `java`, `kt`, `cs`, `rs`, `json`, `yaml`, `env`, `toml`, `xml`, `html`, `sh`, `tf`, `sql`…),
plus `.env*`, `Dockerfile` and `docker-compose*`. A project outside git is not scanned.

### Secrets

The value is masked in the report (e.g. `ghp_••••Q9`). Lines that look like an example or placeholder (`example`,
`placeholder`, `changeme`, `your_…`, `xxx`, `<…>`, `process.env`, `os.environ`, `getenv`) are skipped.

| Rule                 | What it detects                                                         | Severity |
| -------------------- | ----------------------------------------------------------------------- | -------- |
| `aws-key`            | AWS access key (`AKIA…`, `ASIA…`)                                       | critical |
| `github-token`       | GitHub token (`ghp_`, `gho_`, `ghu_`, `ghs_`, `ghr_`, `github_pat_`)    | critical |
| `gitlab-token`       | GitLab token (`glpat-`)                                                 | critical |
| `slack-token`        | Slack token (`xoxb-`, `xoxp-`…)                                         | high     |
| `stripe-key`         | live Stripe key (`sk_live_`, `rk_live_`)                                | critical |
| `google-key`         | Google API key (`AIza…`)                                                | high     |
| `openai-key`         | OpenAI key (`sk-…`, `sk-proj-…`)                                        | critical |
| `anthropic-key`      | Anthropic key (`sk-ant-…`)                                              | critical |
| `private-key`        | private key (`-----BEGIN … PRIVATE KEY-----`)                           | critical |
| `jwt`                | JWT token in code                                                       | medium   |
| `hardcoded-password` | `password`/`secret`/`api_key`/`token` = string of at least 6 characters | high     |
| `env-tracked`        | `.env` file tracked by git                                              | high     |

### Risky code patterns

Skipped in the `test/`, `tests/`, `__tests__/`, `spec/` and `fixtures/` directories.

| Rule                 | What it detects                                                                                                 | Files                                | Severity |
| -------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------ | -------- |
| `eval`               | `eval(…)`                                                                                                       | JS/TS, PHP, Python                   | high     |
| `new-function`       | `new Function(…)`                                                                                               | JS/TS                                | high     |
| `inner-html`         | `.innerHTML =`, `dangerouslySetInnerHTML`, `v-html=`                                                            | JS/TS, Vue, Svelte, HTML             | medium   |
| `shell-injection`    | `exec` with interpolation, `shell=True`, `os.system`, `subprocess` with string concatenation                    | all                                  | high     |
| `sql-concat`         | SQL built from strings, with `${…}` or an f-string                                                              | all                                  | high     |
| `unsafe-deserialize` | `pickle.load(s)`, `yaml.load` without `SafeLoader`, `unserialize`                                               | all                                  | high     |
| `tls-off`            | `rejectUnauthorized: false`, `verify=False`, `NODE_TLS_REJECT_UNAUTHORIZED=0`, `CURLOPT_SSL_VERIFYPEER` = false | all                                  | high     |
| `weak-hash`          | `md5(` / `sha1(`, `createHash('md5'/'sha1')`                                                                    | all                                  | medium   |
| `cors-any`           | `Access-Control-Allow-Origin: *`, `CORS_ALLOW_ALL_ORIGINS = True`, `origin: '*'`                                | all                                  | medium   |
| `debug-on`           | `DEBUG = True`, `APP_DEBUG=true`                                                                                | `settings.py`, `.env*`, `config.php` | medium   |
| `http-url`           | `http://` URL of an external service (excluding localhost and example)                                          | JSON, YAML, env, TS, JS, Python, PHP | low      |

Every finding has a file, a line and a suggested fix.

### Dependencies (OSV.dev)

Skribly reads exact versions from lockfiles: `package-lock.json` (npm), `composer.lock` (Packagist),
`requirements*.txt` with `==` and `poetry.lock` (PyPI). It sends them in batches (of 500) to the
[OSV.dev](https://osv.dev) database (`api.osv.dev/v1/querybatch`, no key), and for the first 60 vulnerabilities it
fetches details: description, aliases (CVE), fixed version and severity from the source (e.g. GitHub Advisory).
Without network access the audit still finishes with a result from the rules, and the statistics show
"osv: unavailable".

Only package names and versions are sent to OSV, never code.

## Accessibility (WCAG)

The page loads in a hidden Electron window (the same Chromium browser, a separate `audit` session, 1366×900), with
a 30 s limit and 1.5 s for SPA content to finish loading. Then [axe-core](https://github.com/dequelabs/axe-core) runs
with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` and `best-practice`.

| axe-core | Severity in Skribly |
| -------- | ------------------- |
| critical | critical            |
| serious  | high                |
| moderate | medium              |
| minor    | low                 |

Each violated rule lists up to 8 elements (CSS selector in the **Location** field). Common rules have fix hints
(`color-contrast`, `image-alt`, `label`, `button-name`, `link-name`, `html-has-lang`, `heading-order`,
`target-size`, `region`, `aria-allowed-attr`); the rest use the axe description. The statistics show the number of
violated rules, elements, cases "to check" manually and passed rules.

axe-core detects only some WCAG problems. Check keyboard use, focus order and the meaning of alternative text
manually as well, or with the `wcag-audit` skill.

## SEO

Page data is collected in the same hidden window, while `robots.txt`, the sitemap and up to 25 internal links are
checked with separate requests (8 s each).

| Rule                                 | When                                                | Severity      |
| ------------------------------------ | --------------------------------------------------- | ------------- |
| `title` / `title-length`             | missing `<title>` / length outside 15–65 characters | high / low    |
| `description` / `description-length` | missing meta description / length outside 50–170    | medium / low  |
| `h1` / `h1-many`                     | missing H1 / more than one                          | medium / low  |
| `heading-order`                      | skipped heading level (e.g. H2 → H4)                | low           |
| `canonical`                          | missing `<link rel="canonical">`                    | low           |
| `lang`                               | missing `lang` on `<html>`                          | medium        |
| `viewport`                           | missing meta viewport                               | high          |
| `noindex`                            | `noindex` in meta robots                            | high          |
| `https`                              | page without HTTPS                                  | high          |
| `img-alt`                            | images without an `alt` attribute                   | medium        |
| `link-text`                          | links without text and `aria-label`                 | low           |
| `og`                                 | missing `og:title` or `og:image`                    | low           |
| `structured-data`                    | no JSON-LD                                          | informational |
| `favicon`                            | missing `<link rel="icon">`                         | low           |
| `dom-size`                           | more than 1500 DOM elements                         | low           |
| `page-weight`                        | more than 3000 KB transferred                       | medium        |
| `load-time`                          | `load` event after more than 4 s                    | medium        |
| `robots` / `robots-block`            | missing `robots.txt` / `Disallow: /` for all        | low / high    |
| `sitemap`                            | no sitemap (from `robots.txt` or `/sitemap.xml`)    | low           |
| `broken:<url>`                       | internal link with HTTP status 400+ (up to 10)      | medium        |

An audit of a local dev server (`http://localhost…`) will always report `https`. That is expected.

## Sending findings to agents

**Fix with an agent** opens a dialog for choosing the target:

- **new agent** (any installed one; the default is preselected): starts in the project directory with the title
  "Fixes: <kind>",
- **To the running: <session>**: the prompt goes to an existing pane as typed text.

The agent gets a concise list instead of the whole report (up to 40 items):

```text
Security audit for transit-board found 3 problems. Fix them in the code, starting with the most severe:
1. (critical) GitHub token [scripts/release.sh:12] — Found: ghp_••••Q9 Suggestion: Revoke the token…
2. (high) SQL query built from strings [departures/reports.py:41] — cursor.execute(f"SELECT … Suggestion: Use parameterized queries or an ORM.
3. (medium) HTML inserted without sanitization [src/components/StopNotice.tsx:8] — …
For each fix, check that you don't break behavior. At the end, list what you fixed and what you didn't (and why). No commit.
```

Skribly then switches to the agent's pane in the **Agents** view. You can also run three audits at once with three
agents using the "Three audits in parallel" [pipeline](pipelines.md).
