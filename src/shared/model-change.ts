/*
 * The small row in the chat where the model or the reasoning effort was switched: it names what changed, from which
 * value to which. An empty value means the agent's default. The row is written in the interface language of that moment.
 */

export interface ModelChange {
  model?: string
  effort?: string
}

const name = (value: string | undefined, fallback: string): string => value?.trim() || fallback

export interface ModelChangeWords {
  model: string
  effort: string
  fallback: string
}

export function modelChangeText(before: ModelChange, after: ModelChange, words: ModelChangeWords): string | undefined {
  const parts: string[] = []
  if ('model' in after && (after.model || '') !== (before.model || ''))
    parts.push(`${words.model}: ${name(before.model, words.fallback)} → ${name(after.model, words.fallback)}`)
  if ('effort' in after && (after.effort || '') !== (before.effort || ''))
    parts.push(`${words.effort}: ${name(before.effort, words.fallback)} → ${name(after.effort, words.fallback)}`)
  return parts.length ? parts.join(' · ') : undefined
}
