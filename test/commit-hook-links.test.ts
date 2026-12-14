/*
 * installHook and symbolic links: the commit-msg hook is written into a plain `.git/hooks`, a project hook is set aside
 * as before, a linked `commit-msg` is replaced without writing through it, and a linked `hooks` folder is refused.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { COMMIT_MSG_HOOK, installHook } from '../src/main/services/commit'

const dirs: string[] = []
const temp = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'commit-hook-'))
  dirs.push(dir)
  return dir
}
afterEach(() => dirs.splice(0).forEach((d) => fs.rmSync(d, { recursive: true, force: true })))

describe('installHook', () => {
  it('writes the hook and sets a project hook aside', () => {
    const gitDir = temp()
    fs.mkdirSync(path.join(gitDir, 'hooks'))
    fs.writeFileSync(path.join(gitDir, 'hooks', 'commit-msg'), '#!/bin/sh\necho mine\n')
    const file = installHook(gitDir)
    expect(fs.readFileSync(file, 'utf8')).toBe(COMMIT_MSG_HOOK)
    expect(fs.readFileSync(`${file}.przed-skribly`, 'utf8')).toBe('#!/bin/sh\necho mine\n')
    installHook(gitDir)
    expect(fs.readFileSync(file, 'utf8')).toBe(COMMIT_MSG_HOOK)
  })

  it('replaces a linked commit-msg without writing through it', () => {
    const gitDir = temp()
    const outside = temp()
    fs.mkdirSync(path.join(gitDir, 'hooks'))
    const target = path.join(outside, 'hook')
    fs.symlinkSync(target, path.join(gitDir, 'hooks', 'commit-msg'))
    installHook(gitDir)
    expect(fs.existsSync(target)).toBe(false)
    fs.writeFileSync(target, 'keep\n')
    fs.rmSync(path.join(gitDir, 'hooks', 'commit-msg'))
    fs.symlinkSync(target, path.join(gitDir, 'hooks', 'commit-msg'))
    installHook(gitDir)
    expect(fs.readFileSync(target, 'utf8')).toBe('keep\n')
    expect(fs.lstatSync(path.join(gitDir, 'hooks', 'commit-msg')).isSymbolicLink()).toBe(false)
  })

  it('refuses a linked hooks folder', () => {
    const gitDir = temp()
    const outside = temp()
    fs.symlinkSync(outside, path.join(gitDir, 'hooks'))
    expect(() => installHook(gitDir)).toThrow(/symbolicznym/)
    expect(fs.readdirSync(outside)).toEqual([])
  })
})
