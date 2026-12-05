/*
 * The broker answers the context calls of one plugin in the app's process (.docs/adr/0002-plugin-api.md). A call is
 * done only when both the manifest declares it and the person granted it (src/shared/plugin-permissions.ts); every
 * refusal is logged with the plugin's name and the reason, and the plugin gets the reason back. Files are read and
 * written inside the plugin's folder through the containment helper (no symbolic link, nothing outside, at most
 * 1 MB); a request goes through the request function the app hands in (where the app's network switch and the
 * privacy sheet stand in front of it) without
 * following redirects, so a declared host cannot send the plugin to an undeclared one, and the answer is cut at
 * 1 MB; a program runs through the runner the app hands in, with an argument list and never a shell, in the plugin's
 * folder or a folder inside it. Log lines are passed on with the plugin's name. No Electron import, so it is tested
 * on temporary folders with fakes.
 */
import path from 'node:path'
import { insidePlugin, type PluginPermission } from '@shared/plugin-api'
import { mayReachHost, mayRunProgram, mayUseFile, type PermissionCheck } from '@shared/plugin-permissions'
import { readInside, replaceFile } from '../services/contained'
import type { ContextCall } from '@shared/plugin-host-protocol'

export const FILE_LIMIT = 1024 * 1024
export const RESPONSE_LIMIT = 1024 * 1024
export const MAX_ARGS = 64
export const PROGRAM_TIMEOUT_MS = 60_000

export type BrokerRequest = (
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string; redirect: 'manual' }
) => Promise<{ status: number; headers: Record<string, string>; text: string }>

export type BrokerRun = (
  program: string,
  args: string[],
  options: { cwd: string; timeoutMs: number; env?: Record<string, string | undefined> }
) => Promise<{ code: number; stdout: string; stderr: string }>

export type BrokerLog = (level: 'info' | 'warn' | 'error', message: string, fields: Record<string, unknown>) => void

export interface BrokerOptions {
  name: string
  folder: string
  declared: PluginPermission[]
  granted: PluginPermission[]
  request: BrokerRequest
  run: BrokerRun
  log: BrokerLog
}

export class PluginRefused extends Error {}

const METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE'])

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const stringRecord = (value: unknown): Record<string, string> =>
  isObject(value)
    ? (Object.fromEntries(Object.entries(value).filter(([, v]) => typeof v === 'string')) as Record<string, string>)
    : {}

export function createPluginBroker(options: BrokerOptions): (call: ContextCall, args: unknown[]) => Promise<unknown> {
  const refuse = (reason: string): never => {
    options.log('warn', 'plugin call refused', { plugin: options.name, reason })
    throw new PluginRefused(reason)
  }
  const both = (check: (permissions: PluginPermission[]) => PermissionCheck): void => {
    const declared = check(options.declared)
    if (!declared.ok) refuse(declared.reason)
    const granted = check(options.granted)
    if (!granted.ok) refuse(granted.reason.replace('declared', 'granted'))
  }
  const text = (value: unknown, what: string): string =>
    typeof value === 'string' ? value : refuse(`${what} must be text`)

  const handlers: Record<ContextCall, (args: unknown[]) => Promise<unknown>> = {
    'files.read': async ([file]) => {
      const wanted = text(file, 'the path')
      both((p) => mayUseFile(p, wanted, false))
      let raw: Buffer | undefined
      try {
        raw = readInside(options.folder, wanted.split('/'), FILE_LIMIT)
      } catch {
        return refuse(`the path ${wanted} is a symbolic link, leaves the plugin or is larger than 1 MB`)
      }
      return raw === undefined ? refuse(`the path ${wanted} does not exist`) : raw.toString('utf8')
    },
    'files.write': async ([file, body]) => {
      const wanted = text(file, 'the path')
      const content = text(body, 'the content')
      both((p) => mayUseFile(p, wanted, true))
      if (Buffer.byteLength(content) > FILE_LIMIT) refuse('the content is larger than 1 MB')
      try {
        replaceFile(options.folder, wanted.split('/'), content)
      } catch {
        refuse(`the path ${wanted} goes through a symbolic link or leaves the plugin`)
      }
      return null
    },
    http: async ([url, init]) => {
      const target = text(url, 'the address')
      both((p) => mayReachHost(p, target))
      const given = isObject(init) ? init : {}
      const method = typeof given.method === 'string' ? given.method.toUpperCase() : 'GET'
      if (!METHODS.has(method)) refuse(`the method ${method} is not allowed`)
      const body = given.body === undefined ? undefined : text(given.body, 'the body')
      const answer = await options.request(target, {
        method,
        headers: stringRecord(given.headers),
        redirect: 'manual',
        ...(body === undefined ? {} : { body })
      })
      return { ...answer, text: answer.text.slice(0, RESPONSE_LIMIT) }
    },
    'programs.run': async ([program, args, settings]) => {
      const name = text(program, 'the program')
      both((p) => mayRunProgram(p, name))
      if (!Array.isArray(args) || args.length > MAX_ARGS || !args.every((arg) => typeof arg === 'string'))
        refuse(`the arguments must be a list of at most ${MAX_ARGS} texts`)
      const given = isObject(settings) ? settings : {}
      const cwd = given.cwd === undefined ? '.' : text(given.cwd, 'the folder')
      if (cwd !== '.' && !insidePlugin(cwd)) refuse(`the folder ${cwd} leaves the plugin`)
      const timeoutMs =
        typeof given.timeoutMs === 'number' && given.timeoutMs > 0
          ? Math.min(given.timeoutMs, PROGRAM_TIMEOUT_MS)
          : PROGRAM_TIMEOUT_MS
      return options.run(name, args as string[], { cwd: path.join(options.folder, cwd), timeoutMs })
    },
    log: async ([level, message]) => {
      const kind = level === 'warn' || level === 'error' ? level : 'info'
      options.log(kind, text(message, 'the message').slice(0, 2000), { plugin: options.name })
      return null
    }
  }

  return async (call, args) => {
    const handler = handlers[call]
    return handler ? handler(Array.isArray(args) ? args : []) : refuse(`the call ${String(call)} does not exist`)
  }
}
