/*
 * Stands in for Claude Code and OpenCode in test/e2e/session-mcp.spec.ts: it finds the Skribly MCP server where the real
 * agent would (the file of --mcp-config, or OPENCODE_CONFIG_CONTENT), starts it by its command and, as Codex does,
 * without the display of the desktop, asks it for its tools and adds one line with its own name, the folder, the names
 * of the tools and what the server said on stderr to FAKE_AGENT_LOG. No server, or one that ends: no tools.
 * An empty line, which Electron prints first on Windows, is passed over, as the agents do.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import readline from 'node:readline'

const [name, ...args] = process.argv.slice(2)
const at = args.indexOf('--mcp-config')
const servers =
  name === 'opencode'
    ? JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}').mcp
    : at < 0
      ? undefined
      : JSON.parse(fs.readFileSync(args[at + 1], 'utf8')).mcpServers
let said = ''
const done = (tools) => {
  fs.appendFileSync(process.env.FAKE_AGENT_LOG, `${JSON.stringify({ name, cwd: process.cwd(), tools, said })}\n`)
  process.exit(0)
}

const entry = servers?.skribly
if (!entry) done([])
const [command, ...words] = [entry.command, entry.args ?? []].flat()
const { DISPLAY: _x11, WAYLAND_DISPLAY: _wayland, ...env } = process.env
const server = spawn(command, words, {
  env,
  stdio: ['pipe', 'pipe', 'pipe'],
  shell: process.platform === 'win32'
})
server.stderr.on('data', (chunk) => (said += chunk))
server.on('close', () => done([]))
server.stdin.on('error', () => undefined)
const send = (message) => server.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
readline.createInterface({ input: server.stdout }).on('line', (line) => {
  if (!line.trim()) return
  const { id, result } = JSON.parse(line)
  if (id === 1) send({ id: 2, method: 'tools/list' })
  if (id === 2) done(result.tools.map((tool) => tool.name))
})
const clientInfo = { name: 'fake', version: '1' }
send({ id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo } })
