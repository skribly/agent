/*
 * Tests of the importers on made-up home folders, never the real one: one fixture per source (Herdr app, Herdr
 * terminal, the agents' own files), a broken file, an unknown version, a link that points outside the home folder
 * (refused), and a secret in a source file (masked in the preview and never stored). A recording sink stands in for
 * the stores, so apply() is checked by what it was asked to add.
 */
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { must } from '../helpers/must'
import { IMPORTERS, sourceApply, sourcePreview, sourcesList } from '../../src/main/services/importers'
import type { ExtensionDraft, ImportSink } from '../../src/main/services/importers/types'
import { MASK, type SessionPreset } from '../../src/shared/transfer'
import { put, tmp } from './helpers'

const block = (t: string) => ({ type: 'block', id: `p-${t}`, content: { terminal: t } })

const herdrAppHome = (version: unknown = 30) => {
  const home = tmp('home')
  const work = path.join(home, 'work', 'shop')
  fs.mkdirSync(work, { recursive: true })
  const core = path.join(home, '.local', 'state', 'herdr-core', 'default')
  put(
    path.join(core, 'docs.json'),
    JSON.stringify({
      'herdr-app': {
        version,
        value: {
          spaces: [
            {
              id: 'sp1',
              name: 'Shop',
              folder: work,
              tabs: [
                {
                  id: 'tb1',
                  name: 'ui',
                  root: { type: 'row', children: [block('t1'), { type: 'col', children: [block('t2')] }] }
                },
                { id: 'tb2', name: '', root: { type: 'row', children: [block('t3')] } }
              ]
            },
            {
              id: 'sp2',
              name: '',
              folder: '/Volumes/elsewhere/legacy',
              tabs: [{ id: 'tb3', name: 'x', root: { type: 'row', children: [block('t3')] } }]
            }
          ]
        }
      }
    })
  )
  put(
    path.join(core, 'terminals.json'),
    JSON.stringify({
      terminals: {
        '1': {
          address: 't1',
          argv: ['claude', ['Do the task with token sk-ant-', 'api03-abcdefghijklmnopqrstuvwxyz0123456789'].join('')],
          cwd: work,
          labels: { task: 'checkout' },
          template: null
        },
        '2': { address: 't2', argv: ['/bin/zsh', '-l'], cwd: work, labels: {}, template: 'dev' },
        '3': { address: 't3', argv: ['/usr/local/bin/codex'], cwd: work, labels: {}, template: null }
      }
    })
  )
  put(
    path.join(home, '.config', 'herdr-app', 'shared.json'),
    JSON.stringify({
      'new-menu.agents': {
        '': [
          { key: 'claude', name: 'Claude Code', run: ['claude'], installed: true },
          { key: 'codex', name: 'Codex', run: ['codex'], installed: false }
        ]
      }
    })
  )
  return { home, work }
}

const sinkOf = () => {
  const added = {
    projects: [] as Array<[string, string]>,
    presets: [] as SessionPreset[],
    extensions: [] as ExtensionDraft[]
  }
  const sink: ImportSink = {
    hasProject: (d) => added.projects.some(([p]) => p === d),
    addProject: (d, n) => void added.projects.push([d, n]),
    hasPreset: (id) => added.presets.some((p) => p.id === id),
    addPreset: (p) => void added.presets.push(p),
    hasExtension: (k, n, a) => added.extensions.some((e) => e.kind === k && e.name === n && e.scope.id === a),
    addExtension: (d) => void added.extensions.push(d)
  }
  return { added, sink }
}

describe('Herdr app importer', () => {
  it('turns spaces into projects and layout proposals, keeps only the program, never its arguments', () => {
    const { home, work } = herdrAppHome()
    const { sink, added } = sinkOf()
    const importer = must(IMPORTERS.find((i) => i.id === 'herdr-app'))
    expect(importer.detect({ home, sink }).found).toBe(true)
    const { items } = importer.preview({ home, sink })
    const byId = Object.fromEntries(items.map((i) => [i.id, i]))
    expect(byId[`project:${work}`]).toMatchObject({ status: 'new', label: 'Shop' })
    expect(byId['project:/Volumes/elsewhere/legacy'].status).toBe('blocked')
    expect(byId['preset:sp1'].detail).toContain('ui: checkout (claude)')
    expect(byId['preset:launcher-claude'].status).toBe('new')
    expect(byId['preset:launcher-codex']).toBeUndefined()
    expect(byId['preset:template-dev']).toBeDefined()
    expect(JSON.stringify(items)).not.toContain('sk-ant')
    const result = importer.apply({ home, sink }, [
      `project:${work}`,
      'preset:sp1',
      'project:/Volumes/elsewhere/legacy',
      'preset:nope'
    ])
    expect(result).toMatchObject({ projects: 1, presets: 1 })
    expect(result.skipped).toHaveLength(2)
    expect(added.projects).toEqual([[work, 'Shop']])
    expect(JSON.stringify(added.presets)).not.toContain('sk-ant')
    expect(added.presets[0].panes.map((p) => p.kind)).toEqual(['claude', 'shell', 'codex'])
  })

  it('warns about a newer layout version, refuses one without a version, and survives a broken file', () => {
    const { sink } = sinkOf()
    const newer = herdrAppHome(31)
    const importer = must(IMPORTERS.find((i) => i.id === 'herdr-app'))
    const p = importer.preview({ home: newer.home, sink })
    expect(p.warnings[0]).toMatch(/nowszą wersję/)
    expect(p.items.length).toBeGreaterThan(0)
    const none = herdrAppHome('x')
    expect(importer.preview({ home: none.home, sink })).toMatchObject({ items: expect.any(Array) })
    expect(importer.preview({ home: none.home, sink }).warnings[0]).toMatch(/numeru wersji/)
    const broken = herdrAppHome()
    put(path.join(broken.home, '.local', 'state', 'herdr-core', 'default', 'docs.json'), '{oops')
    const out = importer.preview({ home: broken.home, sink })
    expect(out.warnings[0]).toMatch(/Nie da się odczytać/)
  })

  it('refuses a core folder that is a link out of the home folder', () => {
    const { home } = herdrAppHome()
    const outside = tmp('outside')
    put(
      path.join(outside, 'default', 'docs.json'),
      JSON.stringify({ 'herdr-app': { version: 30, value: { spaces: [{ id: 'x', folder: outside, tabs: [] }] } } })
    )
    fs.rmSync(path.join(home, '.local', 'state', 'herdr-core'), { recursive: true })
    fs.symlinkSync(outside, path.join(home, '.local', 'state', 'herdr-core'))
    const { sink } = sinkOf()
    const out = must(IMPORTERS.find((i) => i.id === 'herdr-app')).preview({ home, sink })
    expect(out.items.filter((i) => !i.id.includes('launcher'))).toEqual([])
    expect(out.warnings.join(' ')).toMatch(/Odmowa/)
  })
})

const agentHome = () => {
  const h = tmp('home')
  const dir = path.join(h, 'code', 'api')
  fs.mkdirSync(dir, { recursive: true })
  put(
    path.join(h, '.config', 'herdr', 'session.json'),
    JSON.stringify({
      version: 3,
      workspaces: [
        {
          id: 'w1',
          custom_name: 'API',
          identity_cwd: dir,
          tabs: [{ custom_name: null, panes: { '1': { cwd: dir, label: 'codex: docs in Polish' }, '2': { cwd: dir } } }]
        }
      ]
    })
  )
  return { h, dir }
}

describe('Herdr terminal importer', () => {
  it('reads workspaces and pane labels', () => {
    const { h, dir } = agentHome()
    const { sink, added } = sinkOf()
    const importer = must(IMPORTERS.find((i) => i.id === 'herdr-terminal'))
    expect(importer.detect({ home: h, sink }).found).toBe(true)
    const items = importer.preview({ home: h, sink }).items
    expect(items.map((i) => i.id)).toEqual([`project:${dir}`, 'preset:w1'])
    importer.apply(
      { home: h, sink },
      items.map((i) => i.id)
    )
    expect(added.presets[0].panes).toEqual([
      { tab: 'Karta 1', title: 'codex: docs in Polish', kind: 'codex', cwd: dir },
      { tab: 'Karta 1', title: 'Panel 2', kind: 'shell', cwd: dir }
    ])
  })

  it('is not found without the file and warns on an unknown version', () => {
    const { sink } = sinkOf()
    const importer = must(IMPORTERS.find((i) => i.id === 'herdr-terminal'))
    expect(importer.detect({ home: tmp('empty'), sink }).found).toBe(false)
    const { h } = agentHome()
    const file = path.join(h, '.config', 'herdr', 'session.json')
    fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('"version":3', '"version":4'))
    expect(importer.preview({ home: h, sink }).warnings[0]).toMatch(/nowszą wersję/)
  })
})

describe('agent files importer', () => {
  const SECRET = ['ghp_', 'abcdefghijklmnopqrstuvwxyz0123456789ABCD'].join('')
  const home = () => {
    const h = tmp('home')
    put(path.join(h, '.claude', 'CLAUDE.md'), 'Reply in the language of the question.\n')
    put(
      path.join(h, '.claude', 'commands', 'review.md'),
      '---\ndescription: Review the diff\n---\nReview the staged diff.\n'
    )
    put(
      path.join(h, '.claude', 'skills', 'lint', 'SKILL.md'),
      '---\nname: lint\ndescription: Lint things\n---\nRun the linter.\n'
    )
    put(
      path.join(h, '.claude.json'),
      JSON.stringify({
        mcpServers: {
          docs: { command: 'npx', args: ['-y', 'docs-mcp'], env: { DOCS_TOKEN: SECRET, REGION: 'eu' } },
          remote: {
            type: 'http',
            url: 'https://mcp.example.com/mcp',
            headers: { Authorization: 'Bearer ${REMOTE_TOKEN}' }
          },
          leaky: { type: 'http', url: `https://mcp.example.com/mcp?token=${SECRET}` }
        }
      })
    )
    put(path.join(h, '.codex', 'AGENTS.md'), `Use this token ${SECRET} for deploys.\n`)
    put(
      path.join(h, '.codex', 'config.toml'),
      'model = "x"\n[mcp_servers.fetch]\ncommand = "uvx"\nargs = ["mcp-server-fetch"]\n[mcp_servers.fetch.env]\nAPI_KEY = "' +
        SECRET +
        '"\n'
    )
    put(path.join(h, '.cursor', 'rules', 'style.mdc'), '---\ndescription: Style\nalwaysApply: true\n---\nUse tabs.\n')
    put(
      path.join(h, '.cursor', 'mcp.json'),
      JSON.stringify({ mcpServers: { files: { command: 'node', args: ['srv.js'] } } })
    )
    put(path.join(h, '.gemini', 'GEMINI.md'), 'Be brief.\n')
    put(path.join(h, '.gemini', 'commands', 'plan.toml'), 'description = "Plan"\nprompt = """\nPlan the change.\n"""\n')
    put(
      path.join(h, '.config', 'opencode', 'opencode.json'),
      JSON.stringify({
        mcp: {
          search: { type: 'remote', url: 'https://search.example.com/mcp' },
          local: { type: 'local', command: ['bunx', 'thing'], environment: { K: 'v' } }
        }
      })
    )
    put(path.join(h, '.copilot', 'copilot-instructions.md'), 'Prefer small functions.\n')
    return h
  }
  const importer = must(IMPORTERS.find((i) => i.id === 'agent-files'))

  it('offers rules, commands, skills and MCP entries of six agents, with the source named', () => {
    const h = home()
    const { sink } = sinkOf()
    const { items } = importer.preview({ home: h, sink })
    const byId = Object.fromEntries(items.map((i) => [i.id, i]))
    for (const id of [
      'ext:claude:rule:CLAUDE.md',
      'ext:claude:prompt:review',
      'ext:claude:skill:lint',
      'ext:claude:mcp:docs',
      'ext:claude:mcp:remote',
      'ext:codex:mcp:fetch',
      'ext:cursor:rule:style',
      'ext:cursor:mcp:files',
      'ext:gemini:rule:GEMINI.md',
      'ext:gemini:prompt:plan',
      'ext:opencode:mcp:search',
      'ext:opencode:mcp:local',
      'ext:copilot:rule:copilot-instructions.md'
    ])
      expect(byId[id]?.status).toBe('new')
    expect(byId['ext:claude:prompt:review'].from).toBe(path.join(h, '.claude', 'commands', 'review.md'))
    expect(byId['ext:gemini:prompt:plan'].detail).toBe('Plan the change.')
  })

  it('masks a secret in the preview and never stores it', () => {
    const h = home()
    const { sink, added } = sinkOf()
    const { items } = importer.preview({ home: h, sink })
    expect(JSON.stringify(items)).not.toContain(SECRET)
    const codex = must(items.find((i) => i.id === 'ext:codex:rule:AGENTS.md'))
    expect(codex).toMatchObject({ status: 'blocked', detail: MASK })
    expect(items.find((i) => i.id === 'ext:claude:mcp:leaky')?.status).toBe('blocked')
    const result = importer.apply(
      { home: h, sink },
      items.map((i) => i.id)
    )
    expect(result.skipped.length).toBeGreaterThanOrEqual(2)
    expect(JSON.stringify(added.extensions)).not.toContain(SECRET)
    expect(added.extensions.some((e) => e.name === 'AGENTS.md')).toBe(false)
  })

  it('keeps only the names of environment variables and the reference of a Bearer header', () => {
    const h = home()
    const { sink, added } = sinkOf()
    importer.apply({ home: h, sink }, [
      'ext:claude:mcp:docs',
      'ext:claude:mcp:remote',
      'ext:codex:mcp:fetch',
      'ext:opencode:mcp:local'
    ])
    const by = Object.fromEntries(added.extensions.map((e) => [`${e.scope.id}:${e.name}`, e]))
    expect(by['claude:docs'].mcp).toEqual({
      transport: 'stdio',
      command: 'npx',
      args: ['-y', 'docs-mcp'],
      envVars: ['DOCS_TOKEN', 'REGION']
    })
    expect(by['claude:remote'].mcp).toMatchObject({ transport: 'http', bearerTokenEnv: 'REMOTE_TOKEN' })
    expect(by['codex:fetch'].mcp?.envVars).toEqual(['API_KEY'])
    expect(by['opencode:local'].mcp).toMatchObject({ command: 'bunx', args: ['thing'], envVars: ['K'] })
  })

  it('applies only what a preview can produce, and only items that are new', () => {
    const h = home()
    const { sink, added } = sinkOf()
    const result = importer.apply({ home: h, sink }, [
      'ext:claude:rule:CLAUDE.md',
      'ext:claude:rule:CLAUDE.md',
      'ext:claude:rule:Nope',
      '../../etc/passwd'
    ])
    expect(result.extensions).toBe(1)
    expect(result.skipped).toHaveLength(3)
    expect(added.extensions).toHaveLength(1)
  })

  it('refuses a file that is a link out of the home folder, and survives a broken JSON', () => {
    const h = home()
    const outside = tmp('outside')
    put(path.join(outside, 'secret.md'), 'Outside text.')
    fs.rmSync(path.join(h, '.gemini', 'GEMINI.md'))
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(h, '.gemini', 'GEMINI.md'))
    fs.rmSync(path.join(h, '.cursor', 'mcp.json'))
    put(path.join(h, '.cursor', 'mcp.json'), '{oops')
    const { sink } = sinkOf()
    const { items, warnings } = importer.preview({ home: h, sink })
    expect(items.some((i) => i.id === 'ext:gemini:rule:GEMINI.md')).toBe(false)
    expect(JSON.stringify(items)).not.toContain('Outside text')
    expect(warnings.some((w) => w.startsWith('Odmowa'))).toBe(true)
    expect(warnings.some((w) => w.includes('mcp.json'))).toBe(true)
    expect(items.some((i) => i.id === 'ext:claude:rule:CLAUDE.md')).toBe(true)
  })

  it('skips an agent that is not installed and is not found on an empty home', () => {
    const { sink } = sinkOf()
    const empty = tmp('empty')
    expect(importer.detect({ home: empty, sink }).found).toBe(false)
    expect(importer.preview({ home: empty, sink }).items).toEqual([])
  })
})

describe('source list', () => {
  it('lists every importer and rejects an unknown one', () => {
    const { sink } = sinkOf()
    const list = sourcesList({ home: tmp('empty'), sink })
    expect(list.map((s) => s.id)).toEqual(['herdr-app', 'herdr-terminal', 'agent-files'])
    expect(() => sourcePreview({ home: tmp('empty'), sink }, 'nope')).toThrow('Nieznane źródło importu')
    expect(() => sourceApply({ home: tmp('empty'), sink }, 'nope', [])).toThrow('Nieznane źródło importu')
  })
})
