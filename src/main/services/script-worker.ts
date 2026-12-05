/*
 * Runs one script in a worker thread of the running app and collects its output.
 * The Skills view installs through the agent-skills CLI of the synced skills repository this way, only when the person
 * asks for it: no child process, no Node.js install, no run-as-node. The script's process.exit ends the worker, and its
 * code is the result. A script that outlives the time limit is terminated. Nothing here is reachable from the headless
 * `--skribly-cli` mode (.docs/adr/0001-cli-without-run-as-node.md).
 */
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { Worker } from 'node:worker_threads'

export interface ScriptResult {
  code: number
  stdout: string
  stderr: string
}

export function runScriptWorker(script: string, args: readonly string[], timeoutMs: number): Promise<ScriptResult> {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let settled = false
    const worker = new Worker(pathToFileURL(path.resolve(script)), { argv: [...args], stdout: true, stderr: true })
    const finish = (code: number): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    }
    const timer = setTimeout(() => {
      stderr += `\nTimed out after ${timeoutMs} ms`
      void worker.terminate()
      finish(124)
    }, timeoutMs)
    worker.stdout.on('data', (d: Buffer) => (stdout += d.toString('utf8')))
    worker.stderr.on('data', (d: Buffer) => (stderr += d.toString('utf8')))
    worker.on('error', (error: unknown) => {
      stderr += error instanceof Error ? error.message : String(error)
      finish(1)
    })
    worker.on('exit', (code) => finish(code))
  })
}
