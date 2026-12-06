/*
 * Tests that Cursor project rules are never read, written or removed through a symbolic link: a `.cursor/rules`
 * folder that links outside the project lists nothing and takes no new rule, a rule file that links to a file
 * outside is neither shown nor deleted, and a plain rules folder still works.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

let root = ''
vi.mock('../src/main/services/projects', () => ({ getProject: () => ({ id: 'p1', name: 'Demo', path: root }) }))
vi.mock('../src/main/services/settings', () => ({ getSettings: () => ({}), setSettings: () => ({}) }))

const { cursorRuleRemove, cursorRuleSave, cursorRules } = await import('../src/main/services/cursor')

const fresh = (): { project: string; outside: string } => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-links-'))
  const project = path.join(base, 'project')
  const outside = path.join(base, 'outside')
  fs.mkdirSync(project)
  fs.mkdirSync(outside)
  root = project
  return { project, outside }
}
const rule = { name: 'Style', description: 'House style', globs: '*.ts', alwaysApply: false, body: 'Be brief.' }

describe('Cursor rules', () => {
  it('saves, lists and removes a rule in a plain folder', () => {
    fresh()
    const saved = cursorRuleSave('p1', rule)
    expect(saved.file).toBe('.cursor/rules/style.mdc')
    expect(cursorRules('p1').map((r) => r.name)).toEqual(['style'])
    cursorRuleRemove('p1', saved.file)
    expect(cursorRules('p1')).toEqual([])
  })

  it('takes no rule into a rules folder that links outside the project', () => {
    const { project, outside } = fresh()
    fs.writeFileSync(path.join(outside, 'secret.mdc'), '---\ndescription: outside\n---\nsecret\n')
    fs.mkdirSync(path.join(project, '.cursor'))
    fs.symlinkSync(outside, path.join(project, '.cursor', 'rules'))
    expect(cursorRules('p1')).toEqual([])
    expect(() => cursorRuleSave('p1', { ...rule, name: 'New' })).toThrow(/dowiązanie/)
    expect(fs.readdirSync(outside)).toEqual(['secret.mdc'])
  })

  it('neither shows nor deletes a rule file that links to a file outside', () => {
    const { project, outside } = fresh()
    const secret = path.join(outside, 'notes.mdc')
    fs.writeFileSync(secret, '---\ndescription: outside\n---\nsecret\n')
    fs.mkdirSync(path.join(project, '.cursor', 'rules'), { recursive: true })
    fs.symlinkSync(secret, path.join(project, '.cursor', 'rules', 'notes.mdc'))
    expect(cursorRules('p1')).toEqual([])
    expect(() => cursorRuleRemove('p1', '.cursor/rules/notes.mdc')).toThrow(/dowiązanie/)
    expect(() => cursorRuleSave('p1', { ...rule, file: '.cursor/rules/notes.mdc' })).toThrow(/dowiązanie/)
    expect(fs.readFileSync(secret, 'utf8')).toContain('secret')
  })
})
