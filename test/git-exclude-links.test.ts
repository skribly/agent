/*
 * excludeLocally and symbolic links: a pattern is added to a plain `.git/info/exclude`, also when the file does not
 * exist yet, but a linked `exclude` file or a linked `info` folder is left alone, so nothing is appended outside `.git`.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { excludeLocally } from '../src/main/services/git'

const dirs: string[] = []
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-exclude-'))
  dirs.push(dir)
  return dir
}
const repo = () => {
  const dir = temp()
  execFileSync('git', ['init', '-q'], { cwd: dir })
  return dir
}
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

describe('excludeLocally', () => {
  it('adds the pattern once to a plain exclude file', async () => {
    const dir = repo()
    await excludeLocally(dir, '.skribly/')
    await excludeLocally(dir, '.skribly/')
    const text = fs.readFileSync(path.join(dir, '.git', 'info', 'exclude'), 'utf8')
    expect(text.split('\n').filter((line) => line === '.skribly/')).toHaveLength(1)
  })

  it('creates the exclude file when it is missing', async () => {
    const dir = repo()
    fs.rmSync(path.join(dir, '.git', 'info', 'exclude'))
    await excludeLocally(dir, '.skribly/')
    expect(fs.readFileSync(path.join(dir, '.git', 'info', 'exclude'), 'utf8')).toBe('.skribly/\n')
  })

  it('leaves a linked exclude file alone', async () => {
    const dir = repo()
    const outside = temp()
    const file = path.join(dir, '.git', 'info', 'exclude')
    fs.rmSync(file)
    fs.symlinkSync(path.join(outside, 'exclude'), file)
    await excludeLocally(dir, '.skribly/')
    expect(fs.existsSync(path.join(outside, 'exclude'))).toBe(false)
    fs.writeFileSync(path.join(outside, 'exclude'), 'keep\n')
    await excludeLocally(dir, '.skribly/')
    expect(fs.readFileSync(path.join(outside, 'exclude'), 'utf8')).toBe('keep\n')
  })

  it('leaves a linked info folder alone', async () => {
    const dir = repo()
    const outside = temp()
    fs.rmSync(path.join(dir, '.git', 'info'), { recursive: true })
    fs.symlinkSync(outside, path.join(dir, '.git', 'info'))
    await excludeLocally(dir, '.skribly/')
    expect(fs.existsSync(path.join(outside, 'exclude'))).toBe(false)
  })
})
