/*
 * check-standard reads the README, the catalog and AGENTS.md in one pass:
 * the earlier patterns read the same text again for many unclosed image tags, blank lines or spaces.
 */
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const source = readFileSync(new URL('../.tools/check-standard.mjs', import.meta.url), 'utf8')

const run = (files: Record<string, string>) => {
  const part = source
    .slice(source.indexOf('function standardSpace'), source.indexOf('function git('))
    .replaceAll('export function', 'function')
  const check = new Function(
    'files',
    `const DOC_FILES = []
const isFile = (path) => path in files
const read = (path) => files[path]
const join = (dir, name) => name
const stripCode = (text) => text
const README_SECTIONS = [['quick start', true], ['development', true]]
const DOCS_ONLY_SECTIONS = README_SECTIONS
const AUTHORS = []
${part}
return { checkDocs, checkTitle, checkReadme }`
  )(files) as {
    checkDocs: (dir: string, problems: string[]) => void
    checkReadme: (dir: string, problems: string[]) => void
  }
  const problems: string[] = []
  check.checkDocs('', problems)
  if ('README.md' in files) check.checkReadme('', problems)
  return problems
}

const title = (readme: string) =>
  run({ 'README.md': readme }).some((problem) => problem.startsWith('README.md must open'))

const catalog = (text: string) => run({ 'catalog-info.yaml': text }).filter((problem) => problem.includes('spec.'))

const sections = (readme: string) =>
  run({ 'README.md': readme }).filter(
    (problem) => problem.includes('README.md lacks') || problem.includes('out of order')
  )

describe('repository standard checks in one pass', () => {
  it('keeps recognizing titles with and without a logo', () => {
    expect(title('<p align="center"><img src="logo.svg"></p>\n<h1>Name</h1>')).toEqual(false)
    expect(title('<p align="center"></p><img></p><h1>Name</h1>')).toEqual(true)
    expect(title('# Name')).toEqual(false)
  })

  it('keeps recognizing indented catalog fields', () => {
    expect(catalog('spec:\n  owner: team\n  lifecycle: production\n  system: core\n')).toEqual([])
    expect(catalog('owner: team\nlifecycle:\nsystem: core')).toEqual([
      'catalog-info.yaml lacks spec.owner',
      'catalog-info.yaml lacks spec.lifecycle',
      'catalog-info.yaml lacks spec.system'
    ])
    expect(catalog('\towner:\n team\ncatalog\n  lifecycle: x')).toEqual(['catalog-info.yaml lacks spec.system'])
  })

  it('keeps recognizing README sections and their order', () => {
    expect(sections('# Name\n\n## Quick Start  \r\n## Development\t')).toEqual([])
    expect(sections('# Name\n## Development\n## Quick Start')).toEqual(["README.md has '## development' out of order"])
    expect(sections('# Name\n## Quick Start\n##Development')).toEqual(["README.md lacks the section '## development'"])
  })

  it('reads long files without repeated scans', () => {
    const started = Date.now()
    const problems = run({
      'README.md': `<p align="center">${'<img x '.repeat(20_000)}</p>\n## ${' '.repeat(20_000)}x${' '.repeat(20_000)}z`,
      'catalog-info.yaml': '\n'.repeat(40_000),
      'AGENTS.md': `${'\n'.repeat(40_000)}line${'\n'.repeat(40_000)}`
    })
    expect(Date.now() - started).toBeLessThan(1000)
    expect(problems.includes('catalog-info.yaml lacks spec.owner')).toBe(true)
  })
})
