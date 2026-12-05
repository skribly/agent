/*
 * The headless mode of the app binary: `<app> --skribly-cli <args>` runs the `skribly` command inside the app process,
 * so the command needs no Node.js of its own while the RunAsNode fuse is off (.docs/adr/0001-cli-without-run-as-node.md).
 *
 * index.ts calls runCli before it takes the single-instance lock, opens a window or sets a Chromium switch. The script
 * runs in a worker thread: its process.argv is [app, script, ...args], its stdout and stderr flow to the process's own
 * and the process's stdin is piped into it, so `skribly mcp` speaks JSON-RPC over stdin and stdout. On Windows the
 * Electron main process gets Node's contentless stand-in for process.stdin, which ends at once although descriptor 0
 * holds the inherited pipe or file, so there the input is read from descriptor 0 itself (cliInput). The worker ends when
 * the script is done or calls process.exit, and its exit code becomes the app's once the output is flushed. Only the
 * bundled skribly.mjs can run, chosen here, so no argument names a file and nothing in the data folder is startable.
 */
import { app } from 'electron'
import fs from 'node:fs'
import path from 'node:path'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'
import { CLI_FLAG, cliScript } from './services/cli-shim'

export { CLI_FLAG }

export function cliArgs(argv: readonly string[] = process.argv): string[] | undefined {
  const at = argv.indexOf(CLI_FLAG)
  return at < 0 ? undefined : argv.slice(at + 1)
}

export interface CliTarget {
  script: string
  argv: string[]
}

export function cliTarget(args: readonly string[]): CliTarget {
  return { script: cliScript(), argv: [...args] }
}

export function cliInput(stdin: Readable = process.stdin, platform: string = process.platform): Readable {
  if (platform !== 'win32' || Object.getPrototypeOf(stdin) !== Readable.prototype) return stdin
  return fs.createReadStream('', { fd: 0, autoClose: false })
}

let exiting = false

function exit(code: number): void {
  if (exiting) return
  exiting = true
  process.stdout.write('', () => process.stderr.write('', () => app.exit(code)))
}

export function runCli(args: readonly string[], input: Readable = cliInput()): void {
  app.dock?.hide()
  let target: CliTarget
  try {
    target = cliTarget(args)
  } catch (error) {
    process.stderr.write(`${JSON.stringify({ error: (error as Error).message })}\n`)
    return exit(2)
  }
  const worker = new Worker(pathToFileURL(path.resolve(target.script)), { argv: target.argv, stdin: true })
  const sink = worker.stdin
  if (sink) {
    input.on('error', () => sink.end())
    sink.on('error', () => undefined)
    input.pipe(sink)
  }
  worker.on('error', (error: unknown) => {
    process.stderr.write(`${JSON.stringify({ error: error instanceof Error ? error.message : String(error) })}\n`)
    exit(1)
  })
  worker.on('exit', (code) => exit(code))
}
