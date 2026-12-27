/*
 * Calls the optional OpenAI-compatible endpoint for short text, set in Settings → Agenci, to give a chat a title.
 * It is used by the chat title IPC. Without an address and a model nothing is sent.
 *
 * The request goes through netFetch with the privacy entry `short-text`, so the switch "no network calls by the app"
 * stops it unless the endpoint is on this machine. No key is sent and the answer is cut to one short line.
 */
import { cleanTitle, completionsUrl, normalizeShortText, parseCompletion, titleRequest } from '@shared/short-text'
import { netFetch } from './network'
import { getSettings } from './settings'

export async function shortTextTitle(question: string, answer: string): Promise<string | null> {
  const model = normalizeShortText(getSettings().shortText)
  if (!model) return null
  const res = await netFetch('short-text', completionsUrl(model), {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(titleRequest(model, question, answer, getSettings().titleInstruction)),
    signal: AbortSignal.timeout(20_000)
  })
  if (!res.ok) throw new Error(`Model do krótkich tekstów odpowiedział ${res.status}.`)
  const title = cleanTitle(parseCompletion(await res.json()))
  return title || null
}
