/*
 * Tests of the release files (scripts/release.mjs): the fixed download names are the names electron-builder gives the
 * installers, the how-to shows the same table, the release workflow (parsed as YAML) runs
 * only from a tag, checks it, builds every system, uses the table, publishes with the job's own GITHUB_TOKEN to the
 * same repository from the one job that may write, makes a prerelease of a -beta tag, pins every action by SHA and
 * holds no comment; CI runs npm run check, and on pull requests the end-to-end specs on macOS, Windows and Linux; a
 * missing installer fails the release, SHA256SUMS.txt covers every file and the release notes are the CHANGELOG.md
 * section followed by the notes for an unsigned app.
 */
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { changelogSection, releaseNotes } from '../scripts/release-notes.mjs'
import {
  checkTag,
  isPrerelease,
  FEEDS,
  FIXED,
  fixedTable,
  MAC_ZIPS,
  prepareFiles,
  requiredFiles,
  SUMS
} from '../scripts/release.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const yaml = createRequire(import.meta.url)('js-yaml') as { load: (text: string) => unknown }
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const VERSION = '1.1.0'

function artifactName(section: string): string {
  const block = new RegExp(`^${section}:\\n((?: {2}.+\\n)+)`, 'm').exec(read('electron-builder.yml'))?.[1] ?? ''
  const name = /^ {2}artifactName: (.+)$/m.exec(block)?.[1]
  if (!name) throw new Error(`no artifactName in ${section}`)
  return name.trim()
}

const expand = (pattern: string, ext: string, arch: string | null) =>
  (arch === null ? pattern.replace('-${arch}', '') : pattern.replaceAll('${arch}', arch))
    .replaceAll('${version}', VERSION)
    .replaceAll('${ext}', ext)

describe('fixed download names', () => {
  it('are unique, carry no version and stand beside a versioned name', () => {
    const fixed = FIXED.map((f) => f.fixed)
    expect(new Set(fixed).size).toBe(fixed.length)
    for (const f of FIXED) {
      expect(f.fixed).not.toMatch(/\d+\.\d+/)
      expect(f.versioned).toContain('{version}')
    }
    expect(new Set(FIXED.map((f) => f.system))).toEqual(new Set(['macOS', 'Windows', 'Linux']))
  })

  it('point at the names electron-builder gives the installers', () => {
    const built = new Set([
      ...['arm64', 'x64'].map((a) => expand(artifactName('dmg'), 'dmg', a)),
      ...['arm64', 'x64'].map((a) => expand(artifactName('mac'), 'zip', a)),
      ...[null, 'x64', 'arm64'].map((a) => expand(artifactName('nsis'), 'exe', a)),
      expand(artifactName('portable'), 'exe', 'x64'),
      expand(artifactName('appImage'), 'AppImage', 'x86_64'),
      expand(artifactName('deb'), 'deb', 'amd64'),
      expand(artifactName('rpm'), 'rpm', 'x86_64')
    ])
    const wanted = [...FIXED.map((f) => f.versioned), ...MAC_ZIPS].map((n) => n.replaceAll('{version}', VERSION))
    expect([...built].toSorted()).toEqual(wanted.toSorted())
  })

  it('are the table of the how-to', () => {
    const doc = read('.docs/how-to/updates-and-releases.md')
    const lines = doc.slice(doc.indexOf('## Download names')).split('\n')
    const first = lines.findIndex((l) => l.startsWith('|'))
    const end = lines.findIndex((l, i) => i > first && !l.startsWith('|'))
    const rows = lines.slice(first + 2, end)
    const cells = rows
      .map((l) =>
        l
          .split('|')
          .slice(1, -1)
          .map((c) => c.trim())
      )
      .filter((c) => c.length === 4 && c[2].startsWith('`'))
    expect(cells.map((c) => c[2].replaceAll('`', ''))).toEqual(FIXED.map((f) => f.fixed))
    expect(cells.map((c) => c[3].replaceAll('`', ''))).toEqual(FIXED.map((f) => f.versioned))
    expect(fixedTable().split('\n')).toHaveLength(FIXED.length + 2)
  })
})

interface Step {
  uses?: string
  run?: string
  env?: Record<string, string>
  with?: Record<string, string>
}
interface Job {
  needs?: string | string[]
  if?: string
  uses?: string
  permissions?: Record<string, string>
  strategy?: { matrix: { include: Array<{ key: string; os: string; args: string }> } }
  env?: Record<string, string>
  steps?: Step[]
}
interface Workflow {
  on: Record<string, unknown>
  permissions: Record<string, string>
  jobs: Record<string, Job>
}

const workflowFile = (name: string) => read(`.github/workflows/${name}`)
const parsed = (name: string) => yaml.load(workflowFile(name)) as Workflow
const runs = (job: Job) => (job.steps ?? []).map((s) => s.run ?? '').join('\n')

describe('the release workflow', () => {
  const workflow = parsed('release.yml')
  const { jobs } = workflow

  it('runs from a v tag or by hand, never from a push to a branch', () => {
    expect(Object.keys(workflow.on).toSorted()).toEqual(['push', 'workflow_dispatch'])
    expect(workflow.on.push).toEqual({ tags: ['v*'] })
    expect(Object.keys(jobs)).toEqual(['guard', 'verify', 'build', 'sign', 'publish'])
    expect(runs(jobs.guard)).toContain('node scripts/release.mjs guard "$TAG"')
    expect(runs(jobs.guard)).toContain('node scripts/release.mjs kind "$TAG"')
    expect(jobs.verify.uses).toBe('./.github/workflows/ci.yml')
    expect(jobs.build.needs).toEqual(['guard', 'verify'])
    expect(jobs.sign.needs).toEqual(['guard', 'build'])
    expect(jobs.publish.needs).toEqual(['guard', 'build', 'sign'])
  })

  it('signs the Windows installers with SignPath only when the repository has the SignPath variables', () => {
    expect(jobs.sign.if).toBe("vars.SIGNPATH_ORGANIZATION_ID != ''")
    expect(runs(jobs.sign)).toContain('node scripts/win-signed.mjs signed release')
    const submit = (jobs.sign.steps ?? []).find((s) => s.uses?.startsWith('signpath/'))
    expect(submit?.with?.['api-token']).toBe('${{ secrets.SIGNPATH_API_TOKEN }}')
    expect(jobs.publish.if).toContain("needs.sign.result == 'skipped'")
  })

  it('builds macOS, Windows and Linux on GitHub-hosted runners, smoke-tests each and publishes nothing there', () => {
    const matrix = jobs.build.strategy?.matrix.include ?? []
    expect(matrix.map((m) => [m.key, m.os, m.args])).toEqual([
      ['mac', 'macos-latest', '--mac'],
      ['win', 'windows-latest', '--win'],
      ['linux', 'ubuntu-latest', '--linux']
    ])
    expect(runs(jobs.build)).toContain('--publish never')
    expect(runs(jobs.build)).toContain('node scripts/release-smoke.mjs')
    expect(runs(jobs.build)).toContain('xvfb-run')
  })

  it('publishes to the same repository with GITHUB_TOKEN, notes from CHANGELOG.md, a -beta tag as a prerelease', () => {
    const publish = runs(jobs.publish)
    expect(publish).toContain('node scripts/release.mjs files "$VERSION" dist')
    expect(publish).toContain('node scripts/release-notes.mjs "$VERSION"')
    expect(jobs.publish.env?.REPO).toBe('${{ github.repository }}')
    const step = (jobs.publish.steps ?? []).find((s) => s.run?.includes('gh release create'))
    expect(step?.env).toEqual({ GH_TOKEN: '${{ github.token }}' })
    expect(publish).toMatch(/if \[ "\$KIND" = "prerelease" \]; then\n\s+gh release edit .*--prerelease --latest=false/)
    expect(publish).toMatch(/--prerelease=false --latest/)
    expect(workflowFile('release.yml')).not.toMatch(/RELEASES_TOKEN|agent-releases/)
    expect([...workflowFile('release.yml').matchAll(/secrets\.\w+/g)].map((m) => m[0])).toEqual([
      'secrets.SIGNPATH_API_TOKEN'
    ])
  })

  it('gives write access to the publish job only and pins every action by SHA', () => {
    expect(workflow.permissions).toEqual({})
    for (const [name, job] of Object.entries(jobs))
      expect({ name, permissions: job.permissions }).toEqual({
        name,
        permissions:
          name === 'sign' ? { contents: 'read', actions: 'read' } : { contents: name === 'publish' ? 'write' : 'read' }
      })
    for (const file of ['release.yml', 'ci.yml', 'branch-flow.yml']) {
      const text = workflowFile(file)
      const actions = [...text.matchAll(/^\s*-?\s*uses:\s*(\S+)/gm)].map((m) => m[1]).filter((u) => !u.startsWith('./'))
      for (const action of actions) expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/)
      expect(text.split('\n').filter((l) => /^\s*#/.test(l))).toEqual([])
    }
  })
})

describe('CI', () => {
  it('runs npm run check on pull requests with read-only permissions', () => {
    const ci = parsed('ci.yml')
    expect(Object.keys(ci.on)).toContain('pull_request')
    expect(Object.keys(ci.on)).toContain('workflow_call')
    expect(ci.permissions).toEqual({})
    expect(ci.jobs.check.permissions).toEqual({ contents: 'read' })
    expect(runs(ci.jobs.check)).toContain('npm run check')
  })

  it('runs the end-to-end specs on pull requests on macOS, Windows and Linux, under xvfb on Linux', () => {
    const ci = parsed('ci.yml')
    const e2e = ci.jobs.e2e as Job & { if?: string; strategy?: { matrix: { os: string[] } } }
    expect(e2e.if).toBe("github.event_name == 'pull_request'")
    expect(e2e.permissions).toEqual({ contents: 'read' })
    expect(e2e.strategy?.matrix.os).toEqual(['macos-latest', 'windows-latest', 'ubuntu-latest'])
    expect(runs(e2e)).toContain('npm run build')
    expect(runs(e2e)).toMatch(/xvfb-run .*npm run test:e2e/)
    expect(runs(e2e).split('\n')).toContain('npm run test:e2e')
  })
})

describe('release files', () => {
  it('fails on a missing installer and names it', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-test-'))
    try {
      for (const name of requiredFiles(VERSION).filter((n) => !n.endsWith('.rpm')))
        fs.writeFileSync(path.join(dir, name), name)
      expect(() => prepareFiles(dir, VERSION)).toThrow(`Skribly-${VERSION}-x86_64.rpm`)
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('writes every fixed name and a SHA256SUMS.txt over every file', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'release-test-'))
    try {
      for (const name of [...requiredFiles(VERSION), `Skribly-Setup-${VERSION}.exe.blockmap`])
        fs.writeFileSync(path.join(dir, name), name)
      const files = prepareFiles(dir, VERSION)
      for (const f of FIXED) {
        const versioned = f.versioned.replaceAll('{version}', VERSION)
        expect(fs.readFileSync(path.join(dir, f.fixed), 'utf8')).toBe(versioned)
      }
      const sums = fs.readFileSync(path.join(dir, SUMS), 'utf8').trim().split('\n')
      expect(sums).toHaveLength(files.length - 1)
      for (const line of sums) {
        const [hash, name] = line.split('  ')
        expect(
          createHash('sha256')
            .update(fs.readFileSync(path.join(dir, name)))
            .digest('hex')
        ).toBe(hash)
      }
      expect(files).toEqual(expect.arrayContaining([...FEEDS, SUMS, ...FIXED.map((f) => f.fixed)]))
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })

  it('accepts only v plus the package.json version on main', () => {
    expect(checkTag({ tag: 'v1.1.0', version: '1.1.0', onMain: true })).toEqual([])
    expect(checkTag({ tag: 'v1.1.0', version: '1.0.37', onMain: true })).toHaveLength(1)
    expect(checkTag({ tag: 'v1.1.0', version: '1.1.0', onMain: false })).toHaveLength(1)
    expect(checkTag({ tag: '1.1.0', version: '1.1.0', onMain: true }).length).toBeGreaterThan(0)
    expect(checkTag({ tag: 'v1.1.0-rc.1', version: '1.1.0-rc.1', onMain: true })).toHaveLength(1)
    expect(checkTag({ tag: 'v1.1.0-beta.0', version: '1.1.0-beta.0', onMain: true })).toEqual([])
    expect(isPrerelease('v1.1.0-beta.0')).toBe(true)
    expect(isPrerelease('v1.1.0')).toBe(false)
  })
})

const CHANGELOG = [
  '# Changelog',
  '',
  '## [Unreleased]',
  '',
  '- Next thing.',
  '',
  '## [1.1.0] - 2026-11-20',
  '',
  '### Added',
  '',
  '- The public release.',
  '',
  '## [1.0.37] - 2026-11-06',
  '',
  '- Old.'
].join('\n')

describe('the release notes', () => {
  it('are the CHANGELOG.md section of the version; a prerelease falls back to its version, then Unreleased', () => {
    expect(changelogSection(CHANGELOG, '1.1.0')).toBe('### Added\n\n- The public release.')
    expect(changelogSection(CHANGELOG, '1.1.0-beta.1')).toBe('### Added\n\n- The public release.')
    expect(changelogSection(CHANGELOG, '1.2.0-beta.0')).toBe('- Next thing.')
    expect(() => changelogSection(CHANGELOG, '1.2.0')).toThrow('no section for 1.2.0')
  })

  it('open with the short text in English and Polish when the version has one', () => {
    const notes = releaseNotes(CHANGELOG, '1.1.0', '### In short\n\nHello.\n\n### W skrócie\n\nCześć.\n')
    expect(notes.startsWith('### In short\n\nHello.\n\n### W skrócie\n\nCześć.\n\n### Added\n')).toBe(true)
  })

  it('say plainly that the app is unsigned and how to check the checksums', () => {
    const notes = releaseNotes(CHANGELOG, '1.1.0')
    expect(notes.startsWith('### Added\n\n- The public release.\n')).toBe(true)
    expect(notes).toContain('https://github.com/skribly/agent/blob/v1.1.0/CHANGELOG.md')
    for (const text of [
      'Open Anyway',
      'Otwórz mimo to',
      'More info',
      'Run anyway',
      'xattr -dr com.apple.quarantine',
      'shasum -a 256 -c SHA256SUMS.txt --ignore-missing',
      'Get-FileHash',
      'curl -fsSL https://agent.skribly.pl/install.sh | bash',
      'irm https://agent.skribly.pl/install.ps1 | iex',
      'brew install --cask skribly/tap/skribly-agent',
      ...FIXED.map((f) => f.fixed)
    ])
      expect(notes).toContain(text)
  })
})
