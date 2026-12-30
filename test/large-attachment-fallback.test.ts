/*
 * Verifies that any oversized composer attachment (not only images) falls back
 * to inserting its local file path into the draft text while keeping small files.
 */

import { describe, expect, it } from 'vitest'
import { applyLargeAttachmentFallback } from '../src/shared/large-attachment-fallback'

describe('large-attachment-fallback', () => {
  it('keeps small files attached and inserts quoted/unquoted paths for oversized files', () => {
    const result = applyLargeAttachmentFallback(
      'Inspect these artefacts:',
      [
        { name: 'small.json', path: '/tmp/small.json', sizeBytes: 512, mimeType: 'application/json' },
        { name: 'dump.sql', path: '/tmp/db dump.sql', sizeBytes: 5_000, mimeType: 'application/sql' },
        { name: 'trace.zip', path: '/tmp/trace.zip', sizeBytes: 8_000, mimeType: 'application/zip' }
      ],
      1_024
    )

    expect(result.attached.map((a) => a.name)).toEqual(['small.json'])
    expect(result.insertedPaths).toEqual(['/tmp/db dump.sql', '/tmp/trace.zip'])
    expect(result.draftText).toBe('Inspect these artefacts:\n"/tmp/db dump.sql"\n/tmp/trace.zip')
  })
})
