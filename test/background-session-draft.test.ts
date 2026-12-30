/*
 * Verifies launching a composer draft in the background while immediately
 * opening a fresh draft with the same project, agent, model, and effort settings.
 */

import { describe, expect, it } from 'vitest'
import { launchDraftInBackground } from '../src/shared/background-session-draft'

describe('background-session-draft', () => {
  it('splits a populated draft into a background launch and a fresh clone draft', () => {
    const result = launchDraftInBackground(
      {
        id: 'd1',
        projectId: 'p1',
        agent: 'claude',
        model: 'claude-sonnet-4',
        effort: 'high',
        worktree: true,
        text: '  Add telemetry export  ',
        attachments: ['/tmp/spec.md']
      },
      'd2'
    )

    if (!result) throw new Error('expected launch result')
    expect(result.launch.prompt).toBe('Add telemetry export')
    expect(result.launch.startedInBackground).toBe(true)
    expect(result.launch.attachments).toEqual(['/tmp/spec.md'])
    expect(result.nextDraft).toEqual({
      id: 'd2',
      projectId: 'p1',
      agent: 'claude',
      model: 'claude-sonnet-4',
      effort: 'high',
      worktree: true,
      text: '',
      attachments: []
    })
  })

  it('returns undefined when draft has neither text nor attachments', () => {
    expect(launchDraftInBackground({ id: 'd1', agent: 'claude', text: '   ', attachments: [] }, 'd2')).toBeUndefined()
  })
})
