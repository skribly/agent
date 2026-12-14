/*
 * Tests of the query of searchTasks: a query that is not a text, such as a list or a number, finds nothing, the same as an
 * empty query, instead of throwing "query.trim is not a function". No tracker account is read for such a query.
 */
import { describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => import('./helpers/electron'))
const { searchTasks } = await import('../src/main/services/trackers/index')

describe('searchTasks query type', () => {
  it('finds nothing for a query that is a list', async () => {
    await expect(searchTasks(['x'] as unknown as string)).resolves.toEqual([])
  })

  it('finds nothing for a query that is a number', async () => {
    await expect(searchTasks(5 as unknown as string)).resolves.toEqual([])
  })

  it('still finds nothing for an empty text query', async () => {
    await expect(searchTasks('  ')).resolves.toEqual([])
  })
})
