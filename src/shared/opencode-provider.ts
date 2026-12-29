/*
 * An OpenAI-compatible provider for OpenCode: the checks of what the person types and the provider entry that goes into
 * OpenCode's own configuration. The key is never written: the entry holds `{env:NAME}`, the name of an environment
 * variable that OpenCode reads when it starts, so a secret stays in the person's environment. Pure.
 */

export interface OpencodeProviderInput {
  id: string
  name: string
  baseUrl: string
  apiKeyEnv: string
  models: string[]
}

export interface OpencodeProviderInfo extends OpencodeProviderInput {
  owned: boolean
}

export interface OpencodeProviderState {
  file: string
  exists: boolean
  providers: OpencodeProviderInfo[]
  preview?: { replaces: boolean; entry: string }
}

export type OpencodeProviderAction = 'list' | 'preview' | 'apply' | 'remove'

const ID = /^[a-z][a-z0-9-]{1,31}$/
const ENV = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/
const MODEL = /^[\w.:/@+-]{1,100}$/
export const NPM_PACKAGE = '@ai-sdk/openai-compatible'

export function cleanModels(text: string | string[]): string[] {
  const list = Array.isArray(text) ? text : text.split(/[,\n]/)
  return [...new Set(list.map((m) => m.trim()).filter(Boolean))]
}

const textOrList = (value: unknown): boolean =>
  value === undefined ||
  value === null ||
  typeof value === 'string' ||
  (Array.isArray(value) && value.every((m) => typeof m === 'string'))

function withoutFinalSlashes(value: string): string {
  let end = value.length
  while (end > 0 && value[end - 1] === '/') end -= 1
  return value.slice(0, end)
}

export function validateProvider(input: OpencodeProviderInput): OpencodeProviderInput {
  if (typeof input !== 'object' || input === null || !textOrList(input.models))
    throw new Error('Niepoprawne dane dostawcy.')
  const id = String(input.id || '').trim()
  const name = String(input.name || '').trim() || id
  const baseUrl = withoutFinalSlashes(String(input.baseUrl || '').trim())
  const apiKeyEnv = String(input.apiKeyEnv || '').trim()
  const models = cleanModels(input.models || [])
  if (!ID.test(id)) throw new Error('Identyfikator: małe litery, cyfry i „-”, zaczyna się od litery, do 32 znaków.')
  if (name.length > 80) throw new Error('Nazwa dostawcy jest za długa.')
  let url: URL
  try {
    url = new URL(baseUrl)
  } catch {
    throw new Error('Adres API musi być pełnym adresem, np. https://api.example.com/v1.')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.username || url.password) throw new Error('Adres API nie może zawierać nazwy użytkownika ani hasła.')
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local))
    throw new Error('Adres API musi zaczynać się od https:// (http:// tylko dla localhost).')
  if (apiKeyEnv && !ENV.test(apiKeyEnv)) throw new Error('Nazwa zmiennej środowiskowej: litery, cyfry i „_”.')
  if (!models.length) throw new Error('Podaj co najmniej jeden model.')
  if (models.some((m) => !MODEL.test(m))) throw new Error('Nazwa modelu zawiera niedozwolone znaki.')
  return { id, name, baseUrl: withoutFinalSlashes(url.href), apiKeyEnv, models }
}

export function providerEntry(input: OpencodeProviderInput): Record<string, unknown> {
  return {
    npm: NPM_PACKAGE,
    name: input.name,
    options: { baseURL: input.baseUrl, ...(input.apiKeyEnv ? { apiKey: `{env:${input.apiKeyEnv}}` } : {}) },
    models: Object.fromEntries(input.models.map((m) => [m, { name: m }]))
  }
}

export function readProvider(id: string, value: unknown): OpencodeProviderInfo | undefined {
  if (!value || typeof value !== 'object') return undefined
  const v = value as Record<string, unknown>
  const options = (v.options && typeof v.options === 'object' ? v.options : {}) as Record<string, unknown>
  const key = typeof options.apiKey === 'string' ? /^\{env:([A-Za-z_][A-Za-z0-9_]*)\}$/.exec(options.apiKey) : null
  const models = v.models && typeof v.models === 'object' ? Object.keys(v.models) : []
  return {
    id,
    name: typeof v.name === 'string' ? v.name : id,
    baseUrl: typeof options.baseURL === 'string' ? options.baseURL : '',
    apiKeyEnv: key?.[1] ?? '',
    models,
    owned: v.npm === NPM_PACKAGE && (typeof options.apiKey !== 'string' || key !== null)
  }
}
