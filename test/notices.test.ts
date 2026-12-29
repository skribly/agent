/*
 * Tests of the third-party notices (scripts/notices.mjs, THIRD_PARTY_NOTICES.md): every runtime dependency of
 * `npm ls --omit=dev --all` is in the shipped table with its licence and is named
 * above a licence text (or the note that the package has no licence file), the vendored @skribly packages
 * are MIT and listed among the built-in packages, the committed file is what the script writes, electron-builder
 * ships it and the build writes it first.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { collect, NOTICES_FILE, render, runtimeNames } from '../scripts/notices.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const notices = collect(ROOT)
const file = read(NOTICES_FILE)
const builtText = (name: string) => notices.built.find((p) => p.name === name)?.text

describe('third-party notices', () => {
  it('list every runtime dependency with a licence and a text', () => {
    const runtime = runtimeNames(ROOT)
    expect(runtime.length).toBeGreaterThan(10)
    expect(notices.shipped.map((p) => p.name).toSorted()).toEqual(runtime)
    const shipped = file.slice(file.indexOf('## Shipped packages'), file.indexOf('## Packages built into'))
    for (const name of runtime) expect(shipped).toContain(`| \`${name}\` |`)
    for (const p of notices.shipped) {
      expect(p.licence).not.toBe('UNKNOWN')
      expect(file).toContain(`- ${p.name}@${p.version}`)
    }
  })

  it('carry the vendored core and ui builds under MIT among the built-in packages', () => {
    for (const name of ['@skribly/core', '@skribly/ui']) {
      const entry = notices.built.find((p) => p.name === name)
      expect(entry?.licence).toBe('MIT')
      expect(entry?.text).toContain('Permission is hereby granted, free of charge')
    }
    expect(notices.built.some((p) => p.name === 'react')).toBe(true)
    expect(notices.built.some((p) => p.name.startsWith('@types/'))).toBe(false)
  })

  it('carry the notices a package gives for the code it took from others', () => {
    const mermaid = notices.built.find((p) => p.name === 'mermaid')
    expect(mermaid?.text).toContain('Permission is hereby granted, free of charge')
    expect(mermaid?.text).toContain('Mike Bostock')
  })

  it('carry the licence of the fonts a package brings', () => {
    expect(builtText('katex')).toContain('with Reserved Font Names KaTeX_AMS')
    expect(builtText('@skribly/ui')).toContain('SIL OPEN FONT LICENSE Version 1.1')
    expect(builtText('@skribly/ui')).toContain('The Inter Project Authors')
  })

  it('are the committed file, shipped by electron-builder and written by the build', () => {
    expect(render(notices)).toBe(file)
    expect(read('electron-builder.yml')).toMatch(/- from: THIRD_PARTY_NOTICES\.md\n {4}to: THIRD_PARTY_NOTICES\.md/)
    const pkg = JSON.parse(read('package.json')) as { scripts: Record<string, string> }
    expect(pkg.scripts.build.startsWith('node scripts/notices.mjs && ')).toBe(true)
  })
})
