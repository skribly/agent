/*
 * Reads the commit rules a repository states for itself, so a commit message suggestion can follow them:
 * the commit related parts of AGENTS.md, CLAUDE.md and CONTRIBUTING.md, a commitlint configuration and .gitmessage.
 * Only files inside the repository root are read (a symbolic link that leaves the root is skipped), each file is
 * size limited, and the text kept per source and in total has a fixed cap. No git access here: the recent commit
 * subjects used as examples are collected by commit-context.ts.
 */
import fs from 'node:fs'
import path from 'node:path'

export type RuleKind = 'instructions' | 'contributing' | 'commitlint' | 'template'

export interface RuleSource {
  file: string
  kind: RuleKind
  text: string
}

const MAX_FILE_BYTES = 256 * 1024
const SOURCE_CAP = 1800
const TOTAL_CAP = 6000

const MARKDOWN_FILES: Array<[string, RuleKind]> = [
  ['AGENTS.md', 'instructions'],
  ['CLAUDE.md', 'instructions'],
  ['CONTRIBUTING.md', 'contributing'],
  ['.github/CONTRIBUTING.md', 'contributing'],
  ['docs/CONTRIBUTING.md', 'contributing']
]

const COMMITLINT_FILES = [
  'commitlint.config.js',
  'commitlint.config.cjs',
  'commitlint.config.mjs',
  'commitlint.config.ts',
  '.commitlintrc',
  '.commitlintrc.json',
  '.commitlintrc.yml',
  '.commitlintrc.yaml',
  '.commitlintrc.js',
  '.commitlintrc.cjs',
  '.commitlintrc.mjs',
  '.commitlintrc.ts'
]

const HEADING = /^(#{1,6})\s+(.*)$/
const COMMIT_HEADING = /commit|conventional|changelog|\bgit\b|co-authored|trailer/i
const COMMIT_LINE = /commit|co-authored-by|generated with/i

export function readInside(root: string, relative: string): string | undefined {
  try {
    const full = path.join(root, relative)
    const real = fs.realpathSync(full)
    const realRoot = fs.realpathSync(root)
    if (real !== realRoot && !real.startsWith(realRoot + path.sep)) return undefined
    const stat = fs.statSync(real)
    if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return undefined
    return fs.readFileSync(real, 'utf8')
  } catch {
    return undefined
  }
}

const clip = (text: string, limit: number): string =>
  text.length <= limit ? text : `${text.slice(0, limit - 1).trimEnd()}…`

export function commitSections(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const headings: Array<{ index: number; level: number; title: string }> = []
  let fenced = false
  const outside: boolean[] = []
  lines.forEach((line, index) => {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      outside.push(false)
      return
    }
    outside.push(!fenced)
    const match = !fenced ? HEADING.exec(line) : null
    if (match) headings.push({ index, level: match[1].length, title: match[2] })
  })
  const blocks: string[] = []
  let covered = -1
  for (const heading of headings) {
    if (heading.index <= covered || !COMMIT_HEADING.test(heading.title)) continue
    const next = headings.find((h) => h.index > heading.index && h.level <= heading.level)
    const end = next ? next.index : lines.length
    blocks.push(lines.slice(heading.index, end).join('\n').trim())
    covered = end - 1
  }
  if (blocks.length) return blocks.join('\n\n')
  const mentions = lines.filter((line, index) => outside[index] && line.trim() && COMMIT_LINE.test(line))
  return mentions.slice(0, 14).join('\n').trim()
}

export function readCommitRules(root: string): RuleSource[] {
  const found: RuleSource[] = []
  for (const [file, kind] of MARKDOWN_FILES) {
    const raw = readInside(root, file)
    const text = raw ? commitSections(raw) : ''
    if (text) found.push({ file, kind, text: clip(text, SOURCE_CAP) })
  }
  const lint = COMMITLINT_FILES.find((file) => readInside(root, file) !== undefined)
  if (lint)
    found.push({ file: lint, kind: 'commitlint', text: clip((readInside(root, lint) || '').trim(), SOURCE_CAP) })
  else {
    const pkg = readInside(root, 'package.json')
    try {
      const config = pkg ? JSON.parse(pkg).commitlint : undefined
      if (config)
        found.push({
          file: 'package.json (commitlint)',
          kind: 'commitlint',
          text: clip(JSON.stringify(config, null, 2), SOURCE_CAP)
        })
    } catch {}
  }
  const template = readInside(root, '.gitmessage')
  if (template?.trim()) found.push({ file: '.gitmessage', kind: 'template', text: clip(template.trim(), 800) })
  let left = TOTAL_CAP
  const kept: RuleSource[] = []
  for (const source of found) {
    if (left <= 0) break
    const text = clip(source.text, left)
    kept.push({ ...source, text })
    left -= text.length
  }
  return kept
}

export function formatRules(sources: RuleSource[]): string {
  return sources.map((source) => `--- ${source.file} (${source.kind}) ---\n${source.text}`).join('\n\n')
}
