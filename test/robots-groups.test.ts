/*
 * Tests that robotsDisallowsAll attributes a rule to the group it stands in: a Disallow of the whole site under a
 * named robot is not a block for every robot, and a group shared by several user agents counts when it includes the
 * star. It also reads what real files carry: a byte order mark, comments, indented lines and old Mac line endings.
 */
import { describe, expect, it } from 'vitest'
import { robotsDisallowsAll } from '../src/main/services/audits/seo'

describe('robotsDisallowsAll groups', () => {
  it('does not take the rule of a later group for the star group', () => {
    expect(robotsDisallowsAll('User-agent: *\nAllow: /\n\nUser-agent: badbot\nDisallow: /\n')).toBe(false)
    expect(robotsDisallowsAll('User-agent: *\nDisallow: /private\nUser-agent: other\nDisallow: /\n')).toBe(false)
  })

  it('counts a group that several user agents share', () => {
    expect(robotsDisallowsAll('User-agent: Googlebot\nUser-agent: *\nDisallow: /\n')).toBe(true)
    expect(robotsDisallowsAll('User-agent: *\nUser-agent: Googlebot\nDisallow: /\n')).toBe(true)
  })

  it('finds the rule of the star group when it is not the first group', () => {
    expect(robotsDisallowsAll('User-agent: bot\nDisallow: /a\n\nUser-agent: *\nDisallow: /\n')).toBe(true)
  })

  it('reads a byte order mark, comments, indented lines and old Mac line endings', () => {
    expect(robotsDisallowsAll('\ufeffUser-agent: *\nDisallow: /\n')).toBe(true)
    expect(robotsDisallowsAll('User-agent: * # all robots\nDisallow: / # everything\n')).toBe(true)
    expect(robotsDisallowsAll('  User-agent: *\n  Disallow: /\n')).toBe(true)
    expect(robotsDisallowsAll('User-agent: *\rDisallow: /\r')).toBe(true)
  })

  it('does not take a commented rule for a rule', () => {
    expect(robotsDisallowsAll('User-agent: *\n# Disallow: /\n')).toBe(false)
  })

  it('stays linear on a long file', () => {
    const started = Date.now()
    expect(robotsDisallowsAll('User-agent: *\nUser-agent: bot\n'.repeat(15000))).toBe(false)
    expect(Date.now() - started).toBeLessThan(1000)
  })
})
