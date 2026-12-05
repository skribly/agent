/*
 * The cost settings of the interface in one hook: the price table in force (the shipped one with the user's
 * overrides, rebuilt only when they change), the rate of the chosen currency, whether cost is on for a place, and
 * the functions that price a usage row and format an amount in the interface language. Everything is computed from
 * the settings already in the store, so no place reads a file or the network for it.
 */
import { useMemo } from 'react'
import type { UsageAgent, UsageCounts, UsageCost, UsageExtra } from '@shared/types'
import {
  DEFAULT_COST,
  costLabel,
  costRate,
  costShown,
  effectivePrices,
  findPrice,
  formatMoney,
  requestUsd,
  rowCost,
  toCurrency,
  type CostLabel,
  type CostPlace,
  type CostRate,
  type CostSettings,
  type PricedModel
} from '@shared/cost'
import { currentLocale } from '../i18n/current'
import { useApp } from '../store/app'

export interface CostTools {
  cost: CostSettings
  prices: PricedModel[]
  rate: CostRate
  shown: boolean
  money: (usd: number) => string
  local: (value: number) => string
  price: (row: UsageCounts & UsageExtra, agent: UsageAgent, model: string) => UsageCost
  label: (agent: string) => CostLabel
  find: (model: string) => PricedModel | undefined
}

export function useCost(place: CostPlace): CostTools {
  const cost = useApp((s) => s.settings?.cost) ?? DEFAULT_COST
  const key = JSON.stringify(cost.overrides)
  const prices = useMemo(() => effectivePrices(JSON.parse(key) as CostSettings['overrides']), [key])
  return useMemo(() => {
    const rate = costRate(cost)
    const perRequest = requestUsd(cost)
    const local = (value: number) =>
      formatMoney(value, {
        currency: rate.currency,
        locale: currentLocale(),
        decimals: cost.decimals,
        tiny: cost.tiny
      })
    return {
      cost,
      prices,
      rate,
      shown: costShown(cost, place),
      money: (usd: number) => local(toCurrency(usd, rate)),
      local,
      price: (row, agent, model) => rowCost(row, agent, model, prices, perRequest),
      label: (agent) => costLabel(agent, cost),
      find: (model) => findPrice(model, prices)
    }
  }, [cost, prices, place])
}
