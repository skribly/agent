/*
 * Small parts of the Agent work view: the tokens and the cost of a set of usage rows, and useWorkDetail, which reads one
 * session once and tells loading, an error and the result apart.
 */
import { useEffect, useState } from 'react'
import { addCost, emptyCost } from '@shared/cost'
import type { WorkDetail, WorkSession } from '@shared/session-work'
import type { UsageRow } from '@shared/types'
import { sumKinds, USAGE_KINDS } from '@shared/usage'
import { tr } from '../../i18n/current'
import { api } from '../../lib/api'
import { useCost } from '../../lib/cost'
import { tokens } from '../../lib/format'
import { CostAmount } from '../Cost'

export function WorkTokens({ rows }: { rows: readonly UsageRow[] }) {
  if (!rows.length) return null
  const sum = rows.reduce((total, row) => total + sumKinds(row, USAGE_KINDS), 0)
  return (
    <span title="Tokeny z ostatnich 14 dni: wejście, wyjście i cache">
      {tokens(sum)} {tr('tokenów')}
    </span>
  )
}

export function WorkCost({ rows }: { rows: readonly UsageRow[] }) {
  const tools = useCost('board')
  if (!tools.shown || !rows.length) return null
  const agents = new Set(rows.map((r) => r.agent))
  return (
    <CostAmount
      cost={rows.reduce((sum, row) => addCost(sum, tools.price(row, row.agent, row.model)), emptyCost())}
      tools={tools}
      agent={agents.size === 1 ? rows[0].agent : ''}
      models={rows.map((r) => r.model)}
    />
  )
}

export type Reading = { detail?: WorkDetail; error?: string }

export function useWorkDetail(session: WorkSession): Reading {
  const { agent, id } = session
  const [reading, setReading] = useState<Reading>({})
  useEffect(() => {
    let alive = true
    api.workSession(agent, id).then(
      (detail) => alive && setReading({ detail }),
      (error: Error) => alive && setReading({ error: error.message })
    )
    return () => {
      alive = false
    }
  }, [agent, id])
  return reading
}
