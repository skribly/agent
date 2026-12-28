/*
 * The small row in the chat where the model or the reasoning effort was switched: it names what changed, from which
 * value to which. An empty value means the agent's default.
 */

export interface ModelChange {
  model?: string
  effort?: string
}

const name = (value: string | undefined, fallback: string): string => value?.trim() || fallback

export function modelChangeText(before: ModelChange, after: ModelChange, fallback = 'domyślny'): string | undefined {
  const parts: string[] = []
  if ('model' in after && (after.model || '') !== (before.model || ''))
    parts.push(`Model: ${name(before.model, fallback)} → ${name(after.model, fallback)}`)
  if ('effort' in after && (after.effort || '') !== (before.effort || ''))
    parts.push(`Wysiłek: ${name(before.effort, fallback)} → ${name(after.effort, fallback)}`)
  return parts.length ? parts.join(' · ') : undefined
}
