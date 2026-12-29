/*
 * Tests the `skribly` command without run-as-node (.docs/adr/0001-cli-without-run-as-node.md).
 *
 * The shim on macOS, Linux and Windows calls the app's headless mode in the form scripts/release-smoke.mjs writes
 * (`exec '<app>' --skribly-cli "$@"`, `"<app>" --skribly-cli %*`), with the app folder after the Electron binary in
 * development, and nothing in the source sets ELECTRON_RUN_AS_NODE any more. The headless mode reads its arguments
 * after the flag, runs only the bundled skribly.mjs whatever the arguments say (also with no agent-skills installed: `agent-skills` is
 * an ordinary argument of skribly.mjs, never a second script), and runs the real skribly.mjs in a worker: `skribly mcp` answers initialize and tools/list over the piped input and the
 * app exits 0 when the input ends. On Windows, where the Electron main process gets a contentless stand-in for stdin,
 * the mode reads descriptor 0 itself; any other stream (a pipe, terminal or file stream) is used as it is. The Skills view installs
 * through a worker (script-worker.ts), not this entry.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { PassThrough, Readable } from 'node:stream'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const ROOT = path.resolve(__dirname, '..')

const h = vi.hoisted(() => ({ packaged: true, exit: vi.fn<(code?: number) => void>() }))

vi.mock('electron', () => ({
  app: {
    get isPackaged() {
      return h.packaged
    },
    getAppPath: () => ROOT,
    getPath: () => os.tmpdir(),
    exit: h.exit,
    dock: undefined
  }
}))

const platform = Object.getOwnPropertyDescriptor(process, 'platform') ?? { value: process.platform }
const execPath = process.execPath
const resourcesPath = (process as { resourcesPath?: string }).resourcesPath
let data = ''

async function load(system: NodeJS.Platform) {
  Object.defineProperty(process, 'platform', { value: system })
  vi.resetModules()
  return {
    shim: await import('../src/main/services/cli-shim'),
    mode: await import('../src/main/cli-mode')
  }
}

beforeEach(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-cli-'))
  process.env.SKRIBLY_DATA_DIR = data
  Object.assign(process, { resourcesPath: path.join(ROOT, 'resources') })
  h.packaged = true
  h.exit.mockReset()
})

afterEach(() => {
  Object.defineProperty(process, 'platform', platform)
  process.execPath = execPath
  Object.assign(process, { resourcesPath })
  delete process.env.SKRIBLY_DATA_DIR
  fs.rmSync(data, { recursive: true, force: true })
  vi.restoreAllMocks()
})

const smoke = fs.readFileSync(path.join(ROOT, 'scripts', 'release-smoke.mjs'), 'utf8')

describe('the skribly shim', () => {
  it.each([
    ['darwin', ''],
    ['linux', '--ozone-platform=headless ']
  ] as const)('calls the headless mode on %s, in the form of the release smoke test', async (system, noDisplay) => {
    const { shim } = await load(system)
    process.execPath = "/Applications/Skribly Agent.app/Contents/MacOS/Skribly's Agent"
    expect(shim.shimContent()).toBe(
      [
        '#!/bin/sh',
        '# Skribly Agent — polecenie skribly (wygenerowane przez aplikację)',
        `exec '/Applications/Skribly Agent.app/Contents/MacOS/Skribly'\\''s Agent' ${noDisplay}--skribly-cli "$@"`,
        ''
      ].join('\n')
    )
    expect(smoke).toContain(
      "`#!/bin/sh\\nexec '${binary.replace(/'/g, `'\\\\''`)}' ${noDisplay}--skribly-cli \"$@\"\\n`"
    )
    expect(smoke).toContain("process.platform === 'linux' ? '--ozone-platform=headless ' : ''")
  })

  it('calls the headless mode on Windows, in the form of the release smoke test', async () => {
    const { shim } = await load('win32')
    process.execPath = 'C:\\Program Files\\Skribly Agent\\Skribly Agent.exe'
    expect(shim.shimContent()).toBe(
      [
        '@echo off',
        'rem Skribly Agent — polecenie skribly (wygenerowane przez aplikację)',
        '"C:\\Program Files\\Skribly Agent\\Skribly Agent.exe" --skribly-cli %*',
        ''
      ].join('\r\n')
    )
    expect(smoke).toContain('`@echo off\\r\\n"${binary}" --skribly-cli %*\\r\\n`')
  })

  it('puts the app folder after the Electron binary in development', async () => {
    h.packaged = false
    const { shim } = await load('linux')
    process.execPath = '/repo/node_modules/electron/dist/electron'
    expect(shim.shimContent()).toContain(
      `exec '/repo/node_modules/electron/dist/electron' '${ROOT}' --ozone-platform=headless --skribly-cli "$@"`
    )
  })

  it('keeps the skills install out of the headless mode', async () => {
    const skills = fs.readFileSync(path.join(ROOT, 'src/main/services/skills.ts'), 'utf8')
    expect(skills).toContain('runScriptWorker(cli, args')
    expect(skills.split('*/').slice(1).join('*/')).not.toMatch(/cliCommand|--skribly-cli/)
  })

  it.each(['darwin', 'linux', 'win32'] as const)('leaves run-as-node out of the %s shim', async (system) => {
    const { shim } = await load(system)
    expect(shim.shimContent()).not.toMatch(/ELECTRON_RUN_AS_NODE|skribly\.mjs/)
  })

  it('leaves run-as-node out of the source', () => {
    const files = fs.readdirSync(path.join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
    const offenders = files
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8').includes('ELECTRON_RUN_AS_NODE'))
    expect(offenders).toEqual([])
  })
})

function capture(): { text: () => string } {
  let out = ''
  vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: string | Uint8Array, ...rest: unknown[]) => {
    out += typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
    const done = rest.find((r) => typeof r === 'function') as (() => void) | undefined
    done?.()
    return true
  }) as typeof process.stdout.write)
  return { text: () => out }
}

describe('the headless mode', () => {
  it('reads the arguments after the flag, in a build and in development', async () => {
    const { mode } = await load('darwin')
    expect(mode.cliArgs(['/app/Skribly Agent', '--skribly-cli', 'mcp', '--project', 'x'])).toEqual([
      'mcp',
      '--project',
      'x'
    ])
    expect(mode.cliArgs(['/electron', '/repo', '--skribly-cli'])).toEqual([])
    expect(mode.cliArgs(['/app/Skribly Agent', '--self-test-secrets'])).toBeUndefined()
  })

  it('runs only the bundled script, never a file named by an argument or an agent-skills CLI', async () => {
    const { mode } = await load('darwin')
    const bundled = path.join(ROOT, 'resources', 'cli', 'skribly.mjs')
    expect(mode.cliTarget(['mcp'])).toEqual({ script: bundled, argv: ['mcp'] })
    expect(mode.cliTarget(['/tmp/other.mjs', 'x'])).toEqual({ script: bundled, argv: ['/tmp/other.mjs', 'x'] })
    const cli = path.join(data, 'agent-skills', 'cli', 'agent-skills.mjs')
    fs.mkdirSync(path.dirname(cli), { recursive: true })
    fs.writeFileSync(cli, '')
    expect(mode.cliTarget(['agent-skills', 'install'])).toEqual({ script: bundled, argv: ['agent-skills', 'install'] })
  })

  it('reads descriptor 0 on Windows when stdin is a contentless stand-in, and keeps a real stream', async () => {
    const { mode } = await load('darwin')
    const standIn = new Readable({
      read() {
        this.push(null)
      }
    })
    expect(mode.cliInput(standIn, 'darwin')).toBe(standIn)
    expect(mode.cliInput(standIn, 'linux')).toBe(standIn)
    const pipe = new PassThrough()
    expect(mode.cliInput(pipe, 'win32')).toBe(pipe)
    const fd0 = mode.cliInput(standIn, 'win32') as fs.ReadStream & { fd: number | null }
    expect(fd0).toBeInstanceOf(fs.ReadStream)
    expect(fd0.fd).toBe(0)
    expect(mode.cliInput(fd0, 'win32')).toBe(fd0)
  })

  it('answers `skribly mcp` over the piped input with the real script and exits 0 when the input ends', async () => {
    const { mode } = await load('darwin')
    const out = capture()
    const requests = [
      {
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } }
      },
      { jsonrpc: '2.0', method: 'notifications/initialized' },
      { jsonrpc: '2.0', id: 2, method: 'tools/list' }
    ].map((m) => `${JSON.stringify(m)}\n`)
    mode.runCli(['mcp', '--read-only'], Readable.from(requests))
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalled(), { timeout: 20_000 })
    expect(h.exit).toHaveBeenCalledWith(0)
    const replies = out
      .text()
      .split('\n')
      .filter((l) => l.startsWith('{'))
      .map((l) => JSON.parse(l))
    expect(replies.find((r) => r.id === 1)?.result.serverInfo.name).toBe('skribly')
    const tools = replies.find((r) => r.id === 2)?.result.tools ?? []
    expect(tools.length).toBeGreaterThan(0)
    expect(tools.every((t: { annotations: { readOnlyHint: boolean } }) => t.annotations.readOnlyHint)).toBe(true)
  })

  it('runs headless with no agent-skills installed and passes the script exit code through', async () => {
    expect(fs.existsSync(path.join(data, 'agent-skills'))).toBe(false)
    const first = await load('darwin')
    const out = capture()
    first.mode.runCli(['--version'], Readable.from([]))
    await vi.waitFor(() => expect(h.exit).toHaveBeenCalled(), { timeout: 20_000 })
    expect(h.exit).toHaveBeenCalledWith(0)
    expect(out.text().trim()).toMatch(/^\d+\.\d+\.\d+/)
  })
})

describe('the script worker', () => {
  it('returns the output and exit code of a script, and stops one that outlives the limit', async () => {
    const { runScriptWorker } = await import('../src/main/services/script-worker')
    const ok = path.join(data, 'ok.mjs')
    fs.writeFileSync(
      ok,
      "console.log('hello ' + process.argv.slice(2).join(' ')); console.error('warn'); process.exit(3)\n"
    )
    expect(await runScriptWorker(ok, ['a', 'b'], 10_000)).toEqual({ code: 3, stdout: 'hello a b\n', stderr: 'warn\n' })
    const slow = path.join(data, 'slow.mjs')
    fs.writeFileSync(slow, 'setInterval(() => undefined, 1000)\n')
    const r = await runScriptWorker(slow, [], 300)
    expect(r.code).toBe(124)
  })
})
