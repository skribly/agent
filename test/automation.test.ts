/*
 * Tests the automation levels of a project: normalizing, the variable and sentence agents get, and which git commands
 * the guard hook sees as a commit, a push or a merge.
 */

import { describe, expect, it } from 'vitest'
import {
  DEFAULT_AUTOMATION,
  automationEnv,
  automationInstruction,
  isDefaultAutomation,
  normalizeAutomation,
  withAutomation
} from '../src/shared/automation'
import { classifyGitAction } from '../resources/hooks/guard-classify.mjs'

describe('automation levels', () => {
  it('falls back to ask for anything that is not a level', () => {
    expect(normalizeAutomation(undefined)).toEqual(DEFAULT_AUTOMATION)
    expect(normalizeAutomation({ commit: 'auto', push: 'yes', merge: 'never' })).toEqual({
      commit: 'auto',
      push: 'ask',
      merge: 'never'
    })
  })

  it('says nothing for the defaults and names every level otherwise', () => {
    expect(isDefaultAutomation(DEFAULT_AUTOMATION)).toBe(true)
    expect(automationInstruction(DEFAULT_AUTOMATION)).toBe('')
    const levels = { commit: 'auto', push: 'never', merge: 'ask' } as const
    expect(automationEnv(levels)).toBe('commit=auto,push=never,merge=ask')
    const text = automationInstruction(levels)
    expect(text).toContain('nigdy nie rób: push')
    expect(text).toContain('rób bez pytania: commit')
    expect(text).toContain('zapytaj najpierw o: merge')
  })

  it('adds the sentence to a plain prompt and never to a slash command or an empty prompt', () => {
    const levels = { commit: 'auto', push: 'never', merge: 'ask' } as const
    expect(withAutomation('Zrób zadanie.', levels)).toContain('Poziomy automatyzacji')
    expect(withAutomation('/task ABC-1', levels)).toBe('/task ABC-1')
    expect(withAutomation('$task ABC-1', levels)).toBe('$task ABC-1')
    expect(withAutomation(undefined, levels)).toBeUndefined()
    expect(withAutomation('Zrób.', DEFAULT_AUTOMATION)).toBe('Zrób.')
  })
})

const nested = (depth: number): string => '$('.repeat(depth) + 'git push' + ')'.repeat(depth)

describe('classifyGitAction', () => {
  it('spends a bounded amount of work on a hostile command', () => {
    const started = Date.now()
    const hostile = 'sudo a b c d e f g h i j k l m n o p q r s t u v w x y z '.repeat(60) + 'git push'
    expect(classifyGitAction(hostile).some((a) => a === 'unknown' || a === 'push')).toBe(true)
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('stays fast and fails closed on a long chain of sudo', () => {
    const started = Date.now()
    expect(classifyGitAction('sudo '.repeat(40) + 'git push')).toContain('push')
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('spends a bounded amount of work on nested command substitutions', () => {
    const started = Date.now()
    expect(classifyGitAction(nested(40))).toContain('push')
    expect(classifyGitAction(nested(3)).toSorted()).toEqual(['push', 'unknown'])
    expect(Date.now() - started).toBeLessThan(2000)
  })

  it('fails closed when the nesting is too deep', () => {
    const deep = 'eval '.repeat(12) + 'git push'
    expect(classifyGitAction(deep)).toContain('unknown')
  })

  it.each([
    ['git commit -m x', ['commit']],
    ['git -C ../x push origin main', ['push']],
    ['git add . && git commit -m x && git push', ['commit', 'push']],
    ['gh pr merge 12 --squash', ['merge']],
    ['bash -c "git merge feat/x"', ['merge']],
    ['FOO=1 git commit -m x', ['commit']],
    ['git status', []],
    ['git log --oneline', []],
    ['echo git push', []],
    ['nohup git push origin main', ['push']],
    ['env FOO=1 git commit -m x', ['commit']],
    ['git -c core.editor=true push', ['push']],
    ['git pull origin main', ['commit', 'merge']],
    ['eval "git push"', ['push']],
    ['sh -c "echo hi; git commit -am x"', ['commit']],
    ['gh api -X PUT repos/o/r/pulls/3/merge', ['merge']],
    ['xargs git push', ['push']],
    ['git cherry-pick abc', ['commit']],
    ['sudo -u deploy git push', ['push']],
    ['gh -R o/r pr merge 3', ['merge']],
    ['gh api graphql -f query=mutation{mergePullRequest}', ['merge']],
    ['python3 -c "import os; os.system(\'git push\')"', ['push']],
    ['echo $(git push)', ['push']],
    ['echo $(echo $(git commit -m x))', ['commit']],
    ['$CMD push', ['unknown']],
    ['git co', ['unknown']],
    ['echo push | xargs git', ['unknown']],
    ['echo push | xargs sudo git', ['unknown']],
    ['git', ['unknown']],
    ['find . -exec echo {} \\; -exec git push \\;', ['push']],
    ['find . -exec git push', ['push', 'unknown']],
    ['find . -exec git push + ; git commit -m x', ['commit', 'push', 'unknown']],
    ['find . -exec git push {} +', ['push']],
    ['xargs -I{} git {}', ['unknown']],
    ['find . -name x -exec git push \\;', ['push']],
    ['sudo --user deploy git push', ['push']],
    ['sudo -iu deploy git commit -m x', ['commit']],
    ['echo $(git commit -m "x")', ['commit', 'unknown']],
    ['echo $(git push', ['push', 'unknown']]
  ])('%s', (command, expected) => {
    expect(classifyGitAction(command).toSorted()).toEqual(expected)
  })
})
