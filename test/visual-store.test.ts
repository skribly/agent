/*
 * Tests of the screenshot store of the visual regression check (src/main/services/visual-store.ts) on temporary
 * folders: a baseline and an after capture are kept apart per page and width, any address maps to one safe file
 * name, a project's shots are cleared together, and a bad project id, a too large file or a symbolic link in the
 * folder is refused while the file outside stays untouched.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createVisualStore, pageKey, SHOT_LIMIT } from '../src/main/services/visual-store'

let tmp: string
let root: string
const URL_A = 'https://skribly.pl/agent?ref=x'

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'visual-'))
  root = path.join(tmp, 'data', 'visual')
})

afterEach(() => fs.rmSync(tmp, { recursive: true, force: true }))

describe('visual store', () => {
  it('keeps the baseline and the after capture per page and width', () => {
    const store = createVisualStore(root)
    store.save('p1', URL_A, 1366, 'baseline', Buffer.from('before'))
    store.save('p1', URL_A, 1366, 'after', Buffer.from('after'))
    store.save('p1', URL_A, 390, 'baseline', Buffer.from('narrow'))
    expect(store.read('p1', URL_A, 1366, 'baseline')?.toString()).toBe('before')
    expect(store.read('p1', URL_A, 1366, 'after')?.toString()).toBe('after')
    expect(store.read('p1', URL_A, 390, 'baseline')?.toString()).toBe('narrow')
    expect(store.read('p1', 'https://skribly.pl/', 1366, 'baseline')).toBeUndefined()
    store.save('p1', URL_A, 1366, 'baseline', Buffer.from('new'))
    expect(store.read('p1', URL_A, 1366, 'baseline')?.toString()).toBe('new')
  })

  it('maps any address to one safe file name', () => {
    expect(pageKey(URL_A, 1366)).toMatch(/^skribly-pl-agent-[0-9a-f]{10}-1366$/)
    expect(pageKey(URL_A, 1366)).not.toBe(pageKey('https://skribly.pl/agent?ref=y', 1366))
    expect(pageKey('https://x.test/../../etc/passwd', 390)).toMatch(/^x-test-etc-passwd-[0-9a-f]{10}-390$/)
  })

  it('clears a project and refuses bad ids, big files and links', () => {
    const store = createVisualStore(root)
    store.save('p1', URL_A, 1366, 'baseline', Buffer.from('x'))
    expect(store.clear('p1')).toBe(true)
    expect(store.read('p1', URL_A, 1366, 'baseline')).toBeUndefined()
    expect(() => store.save('../p', URL_A, 1366, 'baseline', Buffer.from('x'))).toThrow('the project id is not valid')
    expect(() => store.save('p1', URL_A, 1366, 'baseline', Buffer.alloc(SHOT_LIMIT + 1))).toThrow('larger than 20 MB')
    const outside = path.join(tmp, 'outside')
    fs.mkdirSync(outside)
    fs.mkdirSync(root, { recursive: true })
    fs.symlinkSync(outside, path.join(root, 'p2'), 'dir')
    expect(() => store.save('p2', URL_A, 1366, 'baseline', Buffer.from('x'))).toThrow(/dowiązanie symboliczne/)
    expect(fs.readdirSync(outside)).toEqual([])
  })
})
