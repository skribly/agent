/*
 * Parsing the task list an agent keeps (Claude Code's TodoWrite): last good list wins, short or foreign lines are skipped.
 */
import { describe, expect, it } from 'vitest'
import { parseTodos, todoProgress, todosFromMessages, todosFromTool } from '../src/shared/agent-todos'

const list = {
  todos: [
    { content: 'Napisz testy', status: 'completed' },
    { content: 'Wdróż zmianę', status: 'in_progress', activeForm: 'Wdrażam zmianę' },
    { content: 'Zrób opis', status: 'pending' }
  ]
}

describe('agent todos', () => {
  it('reads a TodoWrite payload and counts progress', () => {
    expect(parseTodos(list)).toEqual([
      { content: 'Napisz testy', status: 'completed' },
      { content: 'Wdróż zmianę', status: 'in_progress', activeForm: 'Wdrażam zmianę' },
      { content: 'Zrób opis', status: 'pending' }
    ])
    expect(todoProgress(parseTodos(list) ?? [])).toEqual({ done: 1, total: 3, running: 1 })
  })

  it('skips unknown tools, truncated JSON and empty items', () => {
    expect(todosFromTool('Bash', '{"todos":[]}')).toBeUndefined()
    expect(todosFromTool('TodoWrite', '{"todos":[')).toBeUndefined()
    expect(parseTodos({ todos: [{ status: 'pending' }, 'x'] })).toEqual([])
  })

  it('takes the last well-formed list from the chat tools', () => {
    expect(
      todosFromMessages([
        { role: 'tool', text: 'TodoWrite: {"todos":[{"content":"Stare","status":"pending"}]}' },
        { role: 'tool', text: 'TodoWrite: {"todos":' },
        { role: 'tool', text: 'Bash: ls' },
        { role: 'tool', text: 'TodoWrite: {"todos":[{"content":"Nowe","status":"completed"}]}' }
      ])
    ).toEqual([{ content: 'Nowe', status: 'completed' }])
  })
})
