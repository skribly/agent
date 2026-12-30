/*
 * Detects model and reasoning-effort switches across ordered chat turns and
 * formats compact inline switch marker rows in Polish and English.
 */

export interface TurnModelMeta {
  turnId: string
  index: number
  at: number
  model?: string
  effort?: string
}

export interface ModelSwitchMarker {
  beforeTurnId: string
  beforeIndex: number
  at: number
  previousModel?: string
  nextModel?: string
  previousEffort?: string
  nextEffort?: string
  changed: ('model' | 'effort')[]
}

export function detectModelSwitchMarkers(turns: readonly TurnModelMeta[]): ModelSwitchMarker[] {
  const markers: ModelSwitchMarker[] = []
  let prevModel: string | undefined
  let prevEffort: string | undefined
  let hasSeenTurn = false

  for (const turn of turns) {
    const model = turn.model?.trim() || undefined
    const effort = turn.effort?.trim() || undefined

    if (hasSeenTurn) {
      const changed: ('model' | 'effort')[] = []
      if (model && prevModel && model !== prevModel) changed.push('model')
      if (effort && prevEffort && effort !== prevEffort) changed.push('effort')

      if (changed.length > 0) {
        markers.push({
          beforeTurnId: turn.turnId,
          beforeIndex: turn.index,
          at: turn.at,
          previousModel: prevModel,
          nextModel: model,
          previousEffort: prevEffort,
          nextEffort: effort,
          changed
        })
      }
    }

    if (model) prevModel = model
    if (effort) prevEffort = effort
    hasSeenTurn = true
  }

  return markers
}

export function formatModelSwitchMarker(marker: ModelSwitchMarker, locale: 'pl' | 'en' = 'en'): string {
  const parts: string[] = []
  if (marker.changed.includes('model') && marker.previousModel && marker.nextModel) {
    parts.push(
      locale === 'pl'
        ? `Model: ${marker.previousModel} -> ${marker.nextModel}`
        : `Model: ${marker.previousModel} -> ${marker.nextModel}`
    )
  }
  if (marker.changed.includes('effort') && marker.previousEffort && marker.nextEffort) {
    parts.push(
      locale === 'pl'
        ? `Wysilek: ${marker.previousEffort} -> ${marker.nextEffort}`
        : `Effort: ${marker.previousEffort} -> ${marker.nextEffort}`
    )
  }
  return parts.join(' · ')
}
