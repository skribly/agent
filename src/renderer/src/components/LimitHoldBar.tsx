/*
 * Compact status line and override button shown wherever an automatic Claude job waits for the subscription limit
 * brake (the start queue, schedules and pipeline runs). Clicking the button lifts the hold for that one item only.
 */

import { Timer } from 'lucide-react'
import { useState } from 'react'
import type { LimitBrakeTarget, LimitHold } from '@shared/limit-brake'
import { Button } from '@skribly/ui/actions'
import { tr } from '../i18n/current'
import { api } from '../lib/api'
import { formatLimitHold } from '../lib/limit-brake-text'
import { attempt } from '../store/app'

export function LimitHoldBar({
  hold,
  target,
  itemName
}: {
  hold: LimitHold
  target: LimitBrakeTarget
  itemName: string
}) {
  const [lifting, setLifting] = useState(false)
  const label = itemName ? `${tr('Uruchom mimo to')}: ${itemName}` : tr('Uruchom mimo to')

  const lift = () => {
    if (lifting) return
    setLifting(true)
    void attempt(async () => {
      try {
        await api.limitBrakeLift(target)
      } finally {
        setLifting(false)
      }
    })
  }

  return (
    <div className="row wrap tiny muted" style={{ gap: 6, alignItems: 'center' }}>
      <Timer size={12} aria-hidden="true" style={{ color: 'var(--warn)', flex: 'none' }} />
      <span className="grow">{formatLimitHold(hold)}</span>
      <Button variant="outline" size="sm" isDisabled={lifting} aria-label={label} onPress={lift}>
        Uruchom mimo to
      </Button>
    </div>
  )
}
