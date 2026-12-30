/*
 * Verifies attaching and removing secondary project folder references in the
 * composer while preventing self-references and duplicates.
 */

import { describe, expect, it } from 'vitest'
import {
  addProjectReference,
  formatReferencedProjectsContext,
  removeProjectReference
} from '../src/shared/composer-project-ref'

describe('composer-project-ref', () => {
  it('adds secondary project refs, skips primary/duplicate refs, and formats context', () => {
    let refs = addProjectReference([], { id: 'p1', name: 'Agent', folder: '/repo/agent' }, 'p1')
    expect(refs).toEqual([])

    refs = addProjectReference(refs, { id: 'p2', name: 'Core', folder: '/repo/core' }, 'p1')
    refs = addProjectReference(refs, { id: 'p2', name: 'Core dup', folder: '/repo/core' }, 'p1')
    refs = addProjectReference(refs, { id: 'p3', name: 'MCP', folder: '/repo/mcp' }, 'p1')

    expect(refs.map((r) => r.id)).toEqual(['p2', 'p3'])
    expect(formatReferencedProjectsContext(refs)).toContain('- Core: /repo/core')
    expect(formatReferencedProjectsContext(refs)).toContain('- MCP: /repo/mcp')

    refs = removeProjectReference(refs, 'p2')
    expect(refs.map((r) => r.id)).toEqual(['p3'])
  })
})
