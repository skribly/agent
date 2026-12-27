/*
 * The dated price table behind the cost estimates: data, not code. Every entry is one model of one provider, in
 * USD per million tokens, copied by hand from the provider's own pricing page on the date in `checked` (the URL is
 * in `url`). Nothing here comes from memory, a blog or a guess; a model that is not in this list has no price and
 * the interface says "no price".
 *
 * - input, output, cacheRead: the standard (global, non-batch, non-fast) prices. A missing cacheRead means the page
 *   lists no cached price for the model.
 * - write, writeLong: cache write prices, for the shorter and the longer cache lifetime of the provider
 *   (Anthropic 5 minutes and 1 hour, OpenAI 30 minutes and 12 hours, see CACHE_TTL). Missing means not listed.
 * - long: prices for a request whose prompt (input, cache write and cache read together) is over `above` tokens,
 *   where the provider prices such requests differently. Each request is priced on its own.
 * - aliases: the exact model names, after modelKey() of cost.ts (lower case, a trailing [1m] style tag and a
 *   trailing -YYYYMMDD date taken off), that the session files carry for this model. Mapping is explicit and
 *   tested; a name that is not listed is not matched by a near spelling.
 * - note: a fact from the pricing page that changes how the price is read (a promotion with an end date).
 *
 * Batch, fast mode, data residency (1.1x) and cloud platforms (Bedrock, Vertex) are not applied: the session
 * files do not say which of them a request used, so the estimate uses the standard first-party price.
 */

export type PriceProvider = 'anthropic' | 'openai'

export interface TierPrice {
  input: number
  output: number
  cacheRead?: number
  write?: number
  writeLong?: number
}

export interface ModelPrice extends TierPrice {
  id: string
  provider: PriceProvider
  name: string
  aliases: string[]
  long?: TierPrice & { above: number }
  checked: string
  url: string
  note?: string
}

export const PRICES_CHECKED = '2026-11-14'

export const PRICE_URL: Record<PriceProvider, string> = {
  anthropic: 'https://platform.claude.com/docs/en/about-claude/pricing',
  openai: 'https://developers.openai.com/api/docs/pricing'
}

export const CACHE_TTL: Record<PriceProvider, { write: string; writeLong: string }> = {
  anthropic: { write: '5 min', writeLong: '1 h' },
  openai: { write: '30 min', writeLong: '12 h' }
}

const A = PRICE_URL.anthropic
const O = PRICE_URL.openai
const D = PRICES_CHECKED

export const PRICES: readonly ModelPrice[] = [
  {
    id: 'claude-fable-5-2',
    provider: 'anthropic',
    name: 'Claude Fable 5.2',
    aliases: ['claude-fable-5-2', 'claude-fable-5.2'],
    input: 8,
    output: 40,
    cacheRead: 0.2,
    write: 10,
    writeLong: 16,
    checked: D,
    url: A
  },
  {
    id: 'claude-mythos-5-2',
    provider: 'anthropic',
    name: 'Claude Mythos 5.2',
    aliases: ['claude-mythos-5-2', 'claude-mythos-5.2'],
    input: 8,
    output: 40,
    cacheRead: 0.2,
    write: 10,
    writeLong: 16,
    checked: D,
    url: A
  },
  {
    id: 'claude-fable-5-1',
    provider: 'anthropic',
    name: 'Claude Fable 5.1',
    aliases: ['claude-fable-5-1', 'claude-fable-5.1'],
    input: 10,
    output: 50,
    cacheRead: 0.25,
    write: 12.5,
    writeLong: 20,
    checked: D,
    url: A
  },
  {
    id: 'claude-mythos-5-1',
    provider: 'anthropic',
    name: 'Claude Mythos 5.1',
    aliases: ['claude-mythos-5-1', 'claude-mythos-5.1'],
    input: 10,
    output: 50,
    cacheRead: 0.25,
    write: 12.5,
    writeLong: 20,
    checked: D,
    url: A
  },
  {
    id: 'claude-fable-5',
    provider: 'anthropic',
    name: 'Claude Fable 5',
    aliases: ['claude-fable-5'],
    input: 10,
    output: 50,
    cacheRead: 1,
    write: 12.5,
    writeLong: 20,
    checked: D,
    url: A
  },
  {
    id: 'claude-mythos-5',
    provider: 'anthropic',
    name: 'Claude Mythos 5',
    aliases: ['claude-mythos-5'],
    input: 10,
    output: 50,
    cacheRead: 1,
    write: 12.5,
    writeLong: 20,
    checked: D,
    url: A
  },
  {
    id: 'claude-opus-5-6',
    provider: 'anthropic',
    name: 'Claude Opus 5.6',
    aliases: ['claude-opus-5-6', 'claude-opus-5.6'],
    input: 4,
    output: 20,
    cacheRead: 0.2,
    write: 5,
    writeLong: 8,
    checked: '2026-12-26',
    url: A
  },
  {
    id: 'claude-opus-5-5',
    provider: 'anthropic',
    name: 'Claude Opus 5.5',
    aliases: ['claude-opus-5-5', 'claude-opus-5.5'],
    input: 4,
    output: 20,
    cacheRead: 0.2,
    write: 5,
    writeLong: 8,
    checked: D,
    url: A
  },
  {
    id: 'claude-opus-5',
    provider: 'anthropic',
    name: 'Claude Opus 5',
    aliases: ['claude-opus-5'],
    input: 5,
    output: 25,
    cacheRead: 0.5,
    write: 6.25,
    writeLong: 10,
    checked: D,
    url: A
  },
  {
    id: 'claude-opus-4-8',
    provider: 'anthropic',
    name: 'Claude Opus 4.8',
    aliases: ['claude-opus-4-8', 'claude-opus-4.8'],
    input: 5,
    output: 25,
    cacheRead: 0.5,
    write: 6.25,
    writeLong: 10,
    checked: D,
    url: A
  },
  {
    id: 'claude-opus-4-7',
    provider: 'anthropic',
    name: 'Claude Opus 4.7',
    aliases: ['claude-opus-4-7', 'claude-opus-4.7'],
    input: 5,
    output: 25,
    cacheRead: 0.5,
    write: 6.25,
    writeLong: 10,
    checked: D,
    url: A
  },
  {
    id: 'claude-opus-4-6',
    provider: 'anthropic',
    name: 'Claude Opus 4.6',
    aliases: ['claude-opus-4-6', 'claude-opus-4.6'],
    input: 5,
    output: 25,
    cacheRead: 0.5,
    write: 6.25,
    writeLong: 10,
    checked: D,
    url: A
  },
  {
    id: 'claude-opus-4-5',
    provider: 'anthropic',
    name: 'Claude Opus 4.5',
    aliases: ['claude-opus-4-5', 'claude-opus-4.5'],
    input: 5,
    output: 25,
    cacheRead: 0.5,
    write: 6.25,
    writeLong: 10,
    checked: D,
    url: A
  },
  {
    id: 'claude-opus-4-1',
    provider: 'anthropic',
    name: 'Claude Opus 4.1',
    aliases: ['claude-opus-4-1', 'claude-opus-4.1'],
    input: 15,
    output: 75,
    cacheRead: 1.5,
    write: 18.75,
    writeLong: 30,
    checked: D,
    url: A
  },
  {
    id: 'claude-opus-4',
    provider: 'anthropic',
    name: 'Claude Opus 4',
    aliases: ['claude-opus-4'],
    input: 15,
    output: 75,
    cacheRead: 1.5,
    write: 18.75,
    writeLong: 30,
    checked: D,
    url: A
  },
  {
    id: 'claude-sonnet-5-6',
    provider: 'anthropic',
    name: 'Claude Sonnet 5.6',
    aliases: ['claude-sonnet-5-6', 'claude-sonnet-5.6'],
    input: 2,
    output: 10,
    cacheRead: 0.1,
    write: 2.5,
    writeLong: 4,
    checked: '2026-12-26',
    url: A
  },
  {
    id: 'claude-sonnet-5-5',
    provider: 'anthropic',
    name: 'Claude Sonnet 5.5',
    aliases: ['claude-sonnet-5-5', 'claude-sonnet-5.5'],
    input: 2,
    output: 10,
    cacheRead: 0.1,
    write: 2.5,
    writeLong: 4,
    checked: D,
    url: A
  },
  {
    id: 'claude-sonnet-5',
    provider: 'anthropic',
    name: 'Claude Sonnet 5',
    aliases: ['claude-sonnet-5'],
    input: 2,
    output: 10,
    cacheRead: 0.2,
    write: 2.5,
    writeLong: 4,
    checked: D,
    url: A
  },
  {
    id: 'claude-sonnet-4-6',
    provider: 'anthropic',
    name: 'Claude Sonnet 4.6',
    aliases: ['claude-sonnet-4-6', 'claude-sonnet-4.6'],
    input: 3,
    output: 15,
    cacheRead: 0.3,
    write: 3.75,
    writeLong: 6,
    checked: D,
    url: A
  },
  {
    id: 'claude-sonnet-4-5',
    provider: 'anthropic',
    name: 'Claude Sonnet 4.5',
    aliases: ['claude-sonnet-4-5', 'claude-sonnet-4.5'],
    input: 3,
    output: 15,
    cacheRead: 0.3,
    write: 3.75,
    writeLong: 6,
    checked: D,
    url: A
  },
  {
    id: 'claude-sonnet-4',
    provider: 'anthropic',
    name: 'Claude Sonnet 4',
    aliases: ['claude-sonnet-4'],
    input: 3,
    output: 15,
    cacheRead: 0.3,
    write: 3.75,
    writeLong: 6,
    checked: D,
    url: A
  },
  {
    id: 'claude-haiku-5-5',
    provider: 'anthropic',
    name: 'Claude Haiku 5.5',
    aliases: ['claude-haiku-5-5', 'claude-haiku-5.5'],
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    write: 0.125,
    writeLong: 0.2,
    long: { above: 100_000, input: 0.5, output: 2.5, cacheRead: 0.05, write: 0.625, writeLong: 1 },
    checked: D,
    url: A
  },
  {
    id: 'claude-haiku-4-5',
    provider: 'anthropic',
    name: 'Claude Haiku 4.5',
    aliases: ['claude-haiku-4-5', 'claude-haiku-4.5'],
    input: 1,
    output: 5,
    cacheRead: 0.1,
    write: 1.25,
    writeLong: 2,
    checked: D,
    url: A
  },

  {
    id: 'gpt-6-astra',
    provider: 'openai',
    name: 'GPT-6 Astra',
    aliases: ['gpt-6-astra'],
    input: 10,
    output: 50,
    cacheRead: 1,
    write: 12.5,
    writeLong: 25,
    long: { above: 272_000, input: 20, output: 75, cacheRead: 2, write: 25, writeLong: 50 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-6.1-sol',
    provider: 'openai',
    name: 'GPT-6.1 Sol',
    aliases: ['gpt-6.1-sol'],
    input: 2,
    output: 10,
    cacheRead: 0.1,
    write: 2.5,
    writeLong: 5,
    long: { above: 272_000, input: 4, output: 15, cacheRead: 0.2, write: 5, writeLong: 10 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-6.1-terra',
    provider: 'openai',
    name: 'GPT-6.1 Terra',
    aliases: ['gpt-6.1-terra'],
    input: 1,
    output: 5,
    cacheRead: 0.05,
    write: 1.25,
    writeLong: 2.5,
    long: { above: 272_000, input: 2, output: 7.5, cacheRead: 0.1, write: 2.5, writeLong: 5 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-6-luna',
    provider: 'openai',
    name: 'GPT-6 Luna',
    aliases: ['gpt-6-luna'],
    input: 0.1,
    output: 0.5,
    cacheRead: 0.01,
    write: 0.125,
    writeLong: 0.25,
    long: { above: 272_000, input: 0.2, output: 0.75, cacheRead: 0.02, write: 0.25, writeLong: 0.5 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-6-sol',
    provider: 'openai',
    name: 'GPT-6 Sol',
    aliases: ['gpt-6-sol'],
    input: 2,
    output: 10,
    cacheRead: 0.2,
    write: 2.5,
    writeLong: 5,
    long: { above: 272_000, input: 4, output: 15, cacheRead: 0.4, write: 5, writeLong: 10 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.6-sol',
    provider: 'openai',
    name: 'GPT-5.6 Sol',
    aliases: ['gpt-5.6-sol'],
    input: 4,
    output: 20,
    cacheRead: 0.4,
    write: 5,
    writeLong: 10,
    long: { above: 272_000, input: 8, output: 30, cacheRead: 0.8, write: 10, writeLong: 20 },
    checked: D,
    url: O,
    note: 'Promotional pricing until 2026-11-30.'
  },
  {
    id: 'gpt-5.6-terra',
    provider: 'openai',
    name: 'GPT-5.6 Terra',
    aliases: ['gpt-5.6-terra'],
    input: 2,
    output: 12,
    cacheRead: 0.2,
    write: 2.5,
    writeLong: 5,
    long: { above: 272_000, input: 4, output: 18, cacheRead: 0.4, write: 5, writeLong: 10 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.6-luna',
    provider: 'openai',
    name: 'GPT-5.6 Luna',
    aliases: ['gpt-5.6-luna'],
    input: 0.2,
    output: 1.2,
    cacheRead: 0.02,
    write: 0.25,
    writeLong: 0.5,
    long: { above: 272_000, input: 0.4, output: 1.8, cacheRead: 0.04, write: 0.5, writeLong: 1 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.5',
    provider: 'openai',
    name: 'GPT-5.5',
    aliases: ['gpt-5.5'],
    input: 5,
    output: 30,
    cacheRead: 0.5,
    long: { above: 272_000, input: 10, output: 45, cacheRead: 1 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.5-pro',
    provider: 'openai',
    name: 'GPT-5.5 Pro',
    aliases: ['gpt-5.5-pro'],
    input: 30,
    output: 180,
    long: { above: 272_000, input: 60, output: 270 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.4',
    provider: 'openai',
    name: 'GPT-5.4',
    aliases: ['gpt-5.4'],
    input: 2.5,
    output: 15,
    cacheRead: 0.25,
    long: { above: 272_000, input: 5, output: 22.5, cacheRead: 0.5 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.4-pro',
    provider: 'openai',
    name: 'GPT-5.4 Pro',
    aliases: ['gpt-5.4-pro'],
    input: 30,
    output: 180,
    long: { above: 272_000, input: 60, output: 270 },
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.4-mini',
    provider: 'openai',
    name: 'GPT-5.4 mini',
    aliases: ['gpt-5.4-mini'],
    input: 0.75,
    output: 4.5,
    cacheRead: 0.075,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.4-nano',
    provider: 'openai',
    name: 'GPT-5.4 nano',
    aliases: ['gpt-5.4-nano'],
    input: 0.2,
    output: 1.25,
    cacheRead: 0.02,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.3-codex',
    provider: 'openai',
    name: 'GPT-5.3 Codex',
    aliases: ['gpt-5.3-codex'],
    input: 1.75,
    output: 14,
    cacheRead: 0.175,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.2',
    provider: 'openai',
    name: 'GPT-5.2',
    aliases: ['gpt-5.2'],
    input: 1.75,
    output: 14,
    cacheRead: 0.175,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.2-pro',
    provider: 'openai',
    name: 'GPT-5.2 Pro',
    aliases: ['gpt-5.2-pro'],
    input: 21,
    output: 168,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5.1',
    provider: 'openai',
    name: 'GPT-5.1',
    aliases: ['gpt-5.1'],
    input: 1.25,
    output: 10,
    cacheRead: 0.125,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5',
    provider: 'openai',
    name: 'GPT-5',
    aliases: ['gpt-5'],
    input: 1.25,
    output: 10,
    cacheRead: 0.125,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5-mini',
    provider: 'openai',
    name: 'GPT-5 mini',
    aliases: ['gpt-5-mini'],
    input: 0.25,
    output: 2,
    cacheRead: 0.025,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5-nano',
    provider: 'openai',
    name: 'GPT-5 nano',
    aliases: ['gpt-5-nano'],
    input: 0.05,
    output: 0.4,
    cacheRead: 0.005,
    checked: D,
    url: O
  },
  {
    id: 'gpt-5-pro',
    provider: 'openai',
    name: 'GPT-5 Pro',
    aliases: ['gpt-5-pro'],
    input: 15,
    output: 120,
    checked: D,
    url: O
  },
  {
    id: 'gpt-4.1',
    provider: 'openai',
    name: 'GPT-4.1',
    aliases: ['gpt-4.1'],
    input: 2,
    output: 8,
    cacheRead: 0.5,
    checked: D,
    url: O
  },
  {
    id: 'gpt-4.1-mini',
    provider: 'openai',
    name: 'GPT-4.1 mini',
    aliases: ['gpt-4.1-mini'],
    input: 0.4,
    output: 1.6,
    cacheRead: 0.1,
    checked: D,
    url: O
  },
  {
    id: 'gpt-4o',
    provider: 'openai',
    name: 'GPT-4o',
    aliases: ['gpt-4o'],
    input: 2.5,
    output: 10,
    cacheRead: 1.25,
    checked: D,
    url: O
  },
  {
    id: 'gpt-4o-mini',
    provider: 'openai',
    name: 'GPT-4o mini',
    aliases: ['gpt-4o-mini'],
    input: 0.15,
    output: 0.6,
    cacheRead: 0.075,
    checked: D,
    url: O
  },
  { id: 'o3-pro', provider: 'openai', name: 'o3-pro', aliases: ['o3-pro'], input: 20, output: 80, checked: D, url: O },
  { id: 'o3', provider: 'openai', name: 'o3', aliases: ['o3'], input: 2, output: 8, cacheRead: 0.5, checked: D, url: O }
]
