/*
 * Checks a body the app sends to Skribly Tracker about an agent session against the inputs of the API, copied from core
 * into `test/fixtures/core/agent-sessions.json`. `misfits` lists what the Tracker would refuse, and a field the API does not
 * name, which the Tracker would drop without a word. It knows the few keywords these schemas use and fails on any other.
 */
import { readFileSync } from 'node:fs'
import path from 'node:path'

interface Schema {
  $ref?: string
  oneOf?: Schema[]
  anyOf?: Schema[]
  type?: string
  const?: unknown
  enum?: unknown[]
  pattern?: string
  minLength?: number
  maxLength?: number
  minimum?: number
  maximum?: number
  maxItems?: number
  items?: Schema
  properties?: Record<string, Schema>
  required?: string[]
}

const file = path.join(import.meta.dirname, '../fixtures/core/agent-sessions.json')
const { schemas } = (JSON.parse(readFileSync(file, 'utf8')) as { components: { schemas: Record<string, Schema> } })
  .components
const INPUTS: Record<string, string> = {
  'agent-sessions': 'StartAgentSessionInput',
  activity: 'PostAgentActivityInput',
  usage: 'PostWorkUsageInput',
  approvals: 'PostWorkApprovalInput',
  rules: 'PostWorkRulesInput',
  finish: 'FinishAgentSessionInput'
}
const KNOWN = new Set(
  '$ref oneOf anyOf type const enum pattern minLength maxLength minimum maximum maxItems items properties required additionalProperties format default'.split(
    ' '
  )
)

const typeOf = (value: unknown): string => {
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return Number.isInteger(value) ? 'integer' : typeof value
}

function misfits(schema: Schema, value: unknown, at: string): string[] {
  const unknown = Object.keys(schema).filter((name) => !KNOWN.has(name))
  if (unknown.length > 0) return [`${at}: the check does not know the keyword ${unknown.join(', ')}`]
  if (schema.$ref) return misfits(schemas[schema.$ref.split('/').at(-1) ?? ''] ?? {}, value, at)
  const ways = schema.oneOf ?? schema.anyOf
  if (ways) {
    const tried = ways.map((way) => misfits(way, value, at))
    return tried.some((found) => found.length === 0) ? [] : tried.flat()
  }
  const type = typeOf(value)
  if (type !== schema.type) return [`${at}: is ${type}, not ${schema.type}`]
  const found: string[] = []
  const need = (holds: boolean, what: string) => {
    if (!holds) found.push(`${at}: ${what}`)
  }
  if ('const' in schema) need(value === schema.const, `is not ${String(schema.const)}`)
  if (schema.enum) need(schema.enum.includes(value), `is not one of ${schema.enum.join(', ')}`)
  if (typeof value === 'string') {
    need(
      value.length >= (schema.minLength ?? 0) && value.length <= (schema.maxLength ?? Infinity),
      'has a wrong length'
    )
    if (schema.pattern) need(new RegExp(schema.pattern, 'u').test(value), 'does not fit the pattern')
  }
  if (typeof value === 'number')
    need(value >= (schema.minimum ?? -Infinity) && value <= (schema.maximum ?? Infinity), 'is out of range')
  if (Array.isArray(value)) {
    need(value.length <= (schema.maxItems ?? Infinity), 'has too many entries')
    found.push(...value.flatMap((entry, index) => misfits(schema.items ?? {}, entry, `${at}[${index}]`)))
  } else if (typeof value === 'object' && value !== null) {
    for (const name of schema.required ?? []) need(name in value, `has no ${name}`)
    for (const [name, part] of Object.entries(value)) {
      const known = schema.properties?.[name]
      if (known) found.push(...misfits(known, part, `${at}.${name}`))
      else need(false, `the API does not know ${name}`)
    }
  }
  return found
}

export function contractMisfits(route: string, body: unknown): string[] {
  const input = INPUTS[route.split('/').at(-1) ?? '']
  const schema = input ? schemas[input] : undefined
  return schema ? misfits(schema, body, route) : [`the API has no input for ${route}`]
}
