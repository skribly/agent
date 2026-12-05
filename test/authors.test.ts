/*
 * The authors list of src/shared/authors.ts and the files that repeat it. Five authors with unique slugs, https
 * links and a bundled photo each; the README authors table, the README licence line and the AUTHORS.md table say
 * the same names, roles and links in the same order, so editing one place without the others fails here.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { AUTHORS, authorNames, authorPhotoUrl, authorsMarkdownRow, readmeAuthorCell } from '../src/shared/authors'

const root = path.resolve(__dirname, '..')
const read = (file: string): string => fs.readFileSync(path.join(root, file), 'utf8')
const squash = (row: string): string => row.replace(/\s*\|\s*/g, '|').trim()

describe('authors', () => {
  it('lists five authors with unique slugs and names', () => {
    expect(AUTHORS).toHaveLength(5)
    expect(new Set(AUTHORS.map((a) => a.slug)).size).toBe(5)
    expect(new Set(AUTHORS.map((a) => a.name)).size).toBe(5)
  })

  it('gives every author a role, https links and a bundled photo', () => {
    for (const a of AUTHORS) {
      expect(a.role.trim()).not.toBe('')
      expect(a.github).toMatch(/^https:\/\/github\.com\/[\w-]+$/)
      expect(a.profile.url).toMatch(/^https:\/\//)
      expect(a.slug).toMatch(/^[a-z]+(?:-[a-z]+)+$/)
      expect(fs.existsSync(path.join(root, 'src/renderer/src/assets/authors', `${a.slug}.webp`))).toBe(true)
      expect(authorPhotoUrl(a)).toBe(`https://skribly.pl/img/authors/${a.slug}.webp`)
    }
  })

  it('joins the names the way the licence line reads', () => {
    expect(authorNames()).toBe('Dawid Olko, Piotr Smoła, Konrad Pluta, Michał Pilecki and Mateusz Olko')
    expect(authorNames(AUTHORS.slice(0, 1))).toBe('Dawid Olko')
    expect(authorNames([])).toBe('')
  })

  it('matches the authors table and the licence line of README.md', () => {
    const readme = read('README.md')
    const cells = readme
      .split('\n')
      .filter((l) => l.startsWith('<td align="center" width="20%"><img src="https://skribly.pl/img/authors/'))
    expect(cells).toEqual(AUTHORS.map(readmeAuthorCell))
    expect(readme).toContain(`[MIT](LICENSE) © ${authorNames()}`)
  })

  it('matches the table of AUTHORS.md', () => {
    const rows = read('AUTHORS.md')
      .split('\n')
      .filter((l) => l.startsWith('| ') && !l.startsWith('| Name') && !l.startsWith('| --'))
      .map(squash)
    expect(rows).toEqual(AUTHORS.map((a) => squash(authorsMarkdownRow(a))))
  })

  it('names every author in LICENSE', () => {
    const licence = read('LICENSE')
    for (const a of AUTHORS) expect(licence).toContain(a.name)
  })
})
