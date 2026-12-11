/*
 * This test file verifies Codex server configuration and MCP integration prompt and environment handling.
 * It protects configuration generation for supported agent integrations.
 */

import { describe, expect, it, vi } from 'vitest'
import { must } from './helpers/must'
import {
  codexSection,
  designPrompt,
  mcpConfig,
  parseCodexServers,
  safeMcpEntry,
  setCodexEnabled
} from '../src/main/services/integrations'

vi.mock('electron', () => import('./helpers/electron'))
vi.mock('../src/main/services/pty', () => ({ createTerminal: vi.fn<(...args: unknown[]) => unknown>() }))
vi.mock('../src/main/services/agents', () => ({ resolveAgent: vi.fn<() => undefined>(() => undefined) }))

const FILE = '/home/user/.codex/config.toml'

const CONFIG = `model = "gpt-5"
approval_policy = "on-request"

[mcp_servers.github]
url = "https://api.githubcopilot.com/mcp/"
bearer_token_env_var = "GITHUB_TOKEN"

[mcp_servers.playwright]
command = "npx"
args = ["-y", "@playwright/mcp@latest"]
enabled = false # wyłączony na chwilę

[mcp_servers.playwright.env]
command = "nie-powinno-przeciec"
DEBUG = "pw:*"

[mcp_servers."docs.server"]
command = 'uvx'
args = ['docs-mcp', '--allow=a,b', "--port", "8080"]

[profiles.fast]
model = "gpt-5-mini"
command = "nie-serwer"
`

describe('parseCodexServers', () => {
  it('czyta serwery MCP z config.toml Codeksa', () => {
    expect(parseCodexServers(CONFIG, FILE)).toEqual([
      {
        name: 'github',
        agent: 'codex',
        scope: 'user',
        enabled: true,
        transport: 'http',
        target: 'https://api.githubcopilot.com/mcp/',
        file: FILE
      },
      {
        name: 'playwright',
        agent: 'codex',
        scope: 'user',
        enabled: false,
        transport: 'stdio',
        target: 'npx -y @playwright/mcp@latest',
        file: FILE
      },
      {
        name: 'docs.server',
        agent: 'codex',
        scope: 'user',
        enabled: true,
        transport: 'stdio',
        target: 'uvx docs-mcp --allow=a,b --port 8080',
        file: FILE
      }
    ])
  })

  it('obsługuje CRLF, spacje w nagłówku i komentarz po nagłówku', () => {
    const text = '[ mcp_servers.a ]  # pierwszy\r\ncommand = "node"\r\nargs = ["server.js"]\r\n'
    expect(parseCodexServers(text, FILE)).toMatchObject([{ name: 'a', target: 'node server.js', enabled: true }])
  })

  it('pusty albo bez serwerów plik daje pustą listę', () => {
    expect(parseCodexServers('', FILE)).toEqual([])
    expect(parseCodexServers('model = "o3"\n[profiles.x]\ncommand = "x"\n', FILE)).toEqual([])
  })
})

describe('setCodexEnabled', () => {
  it('zmienia istniejący klucz enabled i nie rusza reszty pliku', () => {
    const next = must(setCodexEnabled(CONFIG, 'playwright', true))
    expect(next).toBe(CONFIG.replace('enabled = false # wyłączony na chwilę', 'enabled = true'))
    expect(parseCodexServers(next, FILE).find((s) => s.name === 'playwright')?.enabled).toBe(true)
  })

  it('dopisuje enabled tuż pod nagłówkiem, gdy go nie ma', () => {
    const next = must(setCodexEnabled(CONFIG, 'github', false))
    expect(next).toContain('[mcp_servers.github]\nenabled = false\nurl = ')
    expect(parseCodexServers(next, FILE).find((s) => s.name === 'github')?.enabled).toBe(false)
  })

  it('znajduje serwer z nazwą w cudzysłowie i znakami specjalnymi', () => {
    expect(setCodexEnabled(CONFIG, 'docs.server', false)).toContain('[mcp_servers."docs.server"]\nenabled = false\n')
    const special = '[mcp_servers."a+b(1)"]\ncommand = "x"\n'
    expect(setCodexEnabled(special, 'a+b(1)', false)).toBe('[mcp_servers."a+b(1)"]\nenabled = false\ncommand = "x"\n')
    expect(setCodexEnabled('[mcp_servers.aab1]\ncommand = "x"\n', 'a+b(1)', false)).toBeUndefined()
  })

  it('enabled w podtabeli nie jest brany za klucz serwera', () => {
    const text = '[mcp_servers.a]\ncommand = "x"\n\n[mcp_servers.a.tools.search]\nenabled = true\n'
    expect(setCodexEnabled(text, 'a', false)).toBe(
      '[mcp_servers.a]\nenabled = false\ncommand = "x"\n\n[mcp_servers.a.tools.search]\nenabled = true\n'
    )
  })

  it('zachowuje CRLF i działa z komentarzem po nagłówku', () => {
    const text = '[mcp_servers.a] # serwer\r\ncommand = "x"\r\nenabled = true\r\n'
    expect(setCodexEnabled(text, 'a', false)).toBe('[mcp_servers.a] # serwer\r\ncommand = "x"\r\nenabled = false\r\n')
    expect(setCodexEnabled('[ mcp_servers.a ]\r\ncommand = "x"\r\n', 'a', false)).toBe(
      '[ mcp_servers.a ]\r\nenabled = false\r\ncommand = "x"\r\n'
    )
  })

  it('brak serwera → undefined', () => {
    expect(setCodexEnabled(CONFIG, 'nope', true)).toBeUndefined()
    expect(setCodexEnabled('', 'nope', true)).toBeUndefined()
  })
})

describe('designPrompt', () => {
  it('wskazuje paczkę, liczbę plików i plik startowy', () => {
    const prompt = designPrompt('.skribly/design/landing-202610291200', 12, 'handoff.md')
    expect(prompt).toContain(
      'W .skribly/design/landing-202610291200 jest paczka z Claude Design (12 plików, zacznij od handoff.md).'
    )
    expect(prompt).toContain('poczekaj na moje „ok”')
    expect(prompt).toContain('bez stopek Co-Authored-By')
  })

  it('bez pliku startowego nie podaje „zacznij od”', () => {
    const prompt = designPrompt('.skribly/design/x', 3)
    expect(prompt).toContain('W .skribly/design/x jest paczka z Claude Design (3 plików).')
    expect(prompt).not.toContain('zacznij od')
  })
})

describe('MCP entries that name environment variables', () => {
  it('writes variables as ${NAME} references for JSON agents and never as values', () => {
    const spec = {
      name: 'docs',
      transport: 'stdio' as const,
      command: 'npx',
      args: ['-y', 'docs-mcp'],
      envVars: ['DOCS_TOKEN']
    }
    expect(mcpConfig('claude', spec)).toEqual({
      type: 'stdio',
      command: 'npx',
      args: ['-y', 'docs-mcp'],
      env: { DOCS_TOKEN: '${DOCS_TOKEN}' }
    })
    expect(mcpConfig('gemini', spec)).toEqual({
      command: 'npx',
      args: ['-y', 'docs-mcp'],
      env: { DOCS_TOKEN: '${DOCS_TOKEN}' }
    })
  })

  it('writes ${env:NAME} for Cursor, which does not expand a bare ${NAME}', () => {
    const stdio = {
      name: 'docs',
      transport: 'stdio' as const,
      command: 'npx',
      args: ['-y', 'docs-mcp'],
      envVars: ['DOCS_TOKEN']
    }
    expect(mcpConfig('cursor', stdio)).toEqual({
      command: 'npx',
      args: ['-y', 'docs-mcp'],
      env: { DOCS_TOKEN: '${env:DOCS_TOKEN}' }
    })
    const remote = { name: 'r', transport: 'http' as const, url: 'https://x.example/mcp', bearerTokenEnv: 'R_TOKEN' }
    expect(mcpConfig('cursor', remote)).toEqual({
      url: 'https://x.example/mcp',
      headers: { Authorization: 'Bearer ${env:R_TOKEN}' }
    })
  })

  it('writes a bearer token of a remote server as an Authorization header reference', () => {
    const spec = { name: 'r', transport: 'http' as const, url: 'https://x.example/mcp', bearerTokenEnv: 'R_TOKEN' }
    expect(mcpConfig('claude', spec)).toEqual({
      type: 'http',
      url: 'https://x.example/mcp',
      headers: { Authorization: 'Bearer ${R_TOKEN}' }
    })
    expect(mcpConfig('gemini', spec)).toEqual({
      httpUrl: 'https://x.example/mcp',
      headers: { Authorization: 'Bearer ${R_TOKEN}' }
    })
  })

  it('gives Codex env_vars and bearer_token_env_var, which it reads from the environment', () => {
    expect(codexSection({ name: 'docs', transport: 'stdio', command: 'npx', args: ['x'], envVars: ['A', 'B'] })).toBe(
      '[mcp_servers.docs]\ncommand = "npx"\nargs = ["x"]\nenv_vars = ["A", "B"]\n'
    )
    expect(
      codexSection({ name: 'r', transport: 'http', url: 'https://x.example/mcp', bearerTokenEnv: 'R_TOKEN' })
    ).toBe('[mcp_servers.r]\nurl = "https://x.example/mcp"\nbearer_token_env_var = "R_TOKEN"\n')
  })

  it('leaves entries without variables as they were', () => {
    expect(mcpConfig('claude', { name: 'a', transport: 'stdio', command: 'x' })).toEqual({
      type: 'stdio',
      command: 'x',
      args: []
    })
  })
})

describe('safeMcpEntry defaults per agent (W3-A-T19)', () => {
  const baseSpec = {
    name: 'skribly',
    transport: 'stdio' as const,
    command: 'skribly',
    args: ['mcp', '--allow-writes']
  }
  const projectPath = '/workspace/demo-repo'

  it('produces read-only, project-scoped defaults for Claude Code', () => {
    expect(safeMcpEntry('claude', baseSpec, { projectPath })).toEqual({
      type: 'stdio',
      command: 'skribly',
      args: ['mcp'],
      env: {
        SKRIBLY_MCP_READ_ONLY: '1',
        SKRIBLY_MCP_RISKY_TOOLS: 'off',
        SKRIBLY_MCP_PROJECT: projectPath
      }
    })
  })

  it('produces read-only, project-scoped defaults for Codex', () => {
    expect(safeMcpEntry('codex', baseSpec, { projectPath })).toBe(
      [
        '[mcp_servers.skribly]',
        'command = "skribly"',
        'args = ["mcp"]',
        '',
        '[mcp_servers.skribly.env]',
        'SKRIBLY_MCP_READ_ONLY = "1"',
        'SKRIBLY_MCP_RISKY_TOOLS = "off"',
        'SKRIBLY_MCP_PROJECT = "/workspace/demo-repo"',
        ''
      ].join('\n')
    )
  })

  it('produces read-only, untrusted, project-scoped defaults for Gemini CLI', () => {
    expect(safeMcpEntry('gemini', baseSpec, { projectPath })).toEqual({
      command: 'skribly',
      args: ['mcp'],
      trust: false,
      env: {
        SKRIBLY_MCP_READ_ONLY: '1',
        SKRIBLY_MCP_RISKY_TOOLS: 'off',
        SKRIBLY_MCP_PROJECT: projectPath
      }
    })
  })

  it('produces read-only, empty autoApprove, project-scoped defaults for Cursor', () => {
    expect(safeMcpEntry('cursor', baseSpec, { projectPath })).toEqual({
      command: 'skribly',
      args: ['mcp'],
      autoApprove: [],
      env: {
        SKRIBLY_MCP_READ_ONLY: '1',
        SKRIBLY_MCP_RISKY_TOOLS: 'off',
        SKRIBLY_MCP_PROJECT: projectPath
      }
    })
  })
})
