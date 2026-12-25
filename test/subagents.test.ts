/*
 * Tests the subagent list of a session: reading the call, the states a run goes through, the limit, the order of the
 * list, and the events of the headless stream that feed it.
 */
import { describe, expect, it } from 'vitest'
import { parseLine } from '../src/main/services/headless'
import {
  endSubagent,
  MAX_SUBAGENTS,
  startSubagent,
  stopSubagents,
  subagentCall,
  subagentOrder,
  type SubagentRun
} from '../src/shared/subagents'

const run = (id: string, state: SubagentRun['state'] = 'working'): SubagentRun => ({ id, title: id, state })

describe('subagentCall', () => {
  it('names the run by its description, then its prompt, then its kind', () => {
    expect(subagentCall({ description: ' Find\n uses ', prompt: 'long', subagent_type: 'Explore' })).toEqual({
      title: 'Find uses',
      kind: 'Explore'
    })
    expect(subagentCall({ prompt: 'Read the docs' }).title).toBe('Read the docs')
    expect(subagentCall({ subagent_type: 'Explore' })).toEqual({ title: 'Explore', kind: 'Explore' })
  })

  it('survives a payload that is not an object and cuts a long title between characters', () => {
    expect(subagentCall(null)).toEqual({ title: 'Subagent' })
    expect(subagentCall({ description: 7 })).toEqual({ title: 'Subagent' })
    expect(Array.from(subagentCall({ description: '😀'.repeat(200) }).title)).toHaveLength(120)
  })
})

describe('the states of a run', () => {
  it('goes from working to done or failed with its times', () => {
    const list = startSubagent([], { id: 'a', title: 'A', at: 10 })
    expect(list).toEqual([{ id: 'a', title: 'A', state: 'working', startedAt: 10 }])
    expect(endSubagent(list, 'a', { at: 30 })[0]).toMatchObject({ state: 'done', endedAt: 30 })
    expect(endSubagent(list, 'a', { failed: true, at: 30 })[0].state).toBe('failed')
    expect(endSubagent(list, 'other', { at: 30 })).toEqual(list)
  })

  it('does not call a background run finished when its call answers', () => {
    const list = startSubagent([], { id: 'a', title: 'A', background: true })
    const answered = endSubagent(list, 'a', { at: 30 })
    expect(answered[0].state).toBe('background')
    expect(answered[0].endedAt).toBeUndefined()
    expect(endSubagent(list, 'a', { failed: true })[0].state).toBe('failed')
  })

  it('stops only the runs that still work and keeps a finished one as it is', () => {
    expect(stopSubagents([run('a'), run('b', 'done')]).map((s) => s.state)).toEqual(['stopped', 'done'])
    expect(endSubagent([run('b', 'stopped')], 'b', {})[0].state).toBe('stopped')
  })

  it('adds a run once and keeps only the newest', () => {
    const once = startSubagent(startSubagent([], run('a')), run('a'))
    expect(once).toHaveLength(1)
    let list: SubagentRun[] = []
    for (let i = 0; i < MAX_SUBAGENTS + 5; i++) list = startSubagent(list, run(`s${i}`))
    expect(list).toHaveLength(MAX_SUBAGENTS)
    expect(list[0].id).toBe('s5')
  })

  it('lists working runs first, newest first', () => {
    const list = [run('a', 'done'), run('b'), run('c', 'failed'), run('d')]
    expect(subagentOrder(list).map((s) => s.id)).toEqual(['d', 'b', 'c', 'a'])
  })
})

describe('the headless stream', () => {
  it('gives the call with its id and the end of a tool', () => {
    const start = JSON.stringify({
      type: 'assistant',
      message: { content: [{ type: 'tool_use', id: 't1', name: 'Task', input: { description: 'Find uses' } }] }
    })
    expect(parseLine(start)).toEqual([
      expect.objectContaining({ t: 'tool', id: 't1', subagent: { title: 'Find uses' } })
    ])
    const end = JSON.stringify({
      type: 'user',
      message: { content: [{ type: 'tool_result', tool_use_id: 't1', is_error: true }] }
    })
    expect(parseLine(end)).toEqual([{ t: 'tool-end', id: 't1', failed: true }])
  })

  it('keeps other tools and a user line with plain text as before', () => {
    const bash = { type: 'assistant', message: { content: [{ type: 'tool_use', id: 'x', name: 'Bash', input: {} }] } }
    expect(parseLine(JSON.stringify(bash))[0]).not.toHaveProperty('id')
    expect(parseLine(JSON.stringify({ type: 'user', message: { content: 'hi' } }))).toEqual([])
    expect(parseLine(JSON.stringify({ type: 'user', message: { content: [null] } }))).toEqual([])
  })
})
