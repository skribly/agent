/*
 * Tests of the self-knowledge pack (scripts/knowledge.mjs, resources/cli/knowledge/): the committed pack is what the
 * script writes for this version, the build writes it, every extension point names files and a guide that exist,
 * every kind of addition and every tool of `skribly mcp` is in the pack, every relative link of its pages reaches a file,
 * the skill has the spec fields, and
 * `skribly mcp` lists and reads every file of the pack as a resource and refuses any other address.
 */
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { ADDITION_KINDS } from '../src/shared/additions'
import {
  EXTENSION_POINTS,
  headerSentence,
  onDisk,
  PACK_DIR,
  render,
  section,
  SKILL_NAME,
  URI_PREFIX
} from '../scripts/knowledge.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const read = (file: string) => fs.readFileSync(path.join(ROOT, file), 'utf8')
const files = render(ROOT)
const all = [...files.values()].join('\n')

describe('self-knowledge pack', () => {
  it('is the committed pack of this version and the build writes it', () => {
    expect([...onDisk(ROOT).keys()].toSorted()).toEqual([...files.keys()].toSorted())
    for (const [file, text] of files) expect(read(path.join(PACK_DIR, file))).toBe(text)
    const pkg = JSON.parse(read('package.json')) as { version: string; scripts: Record<string, string> }
    expect(pkg.scripts.build).toContain('node scripts/knowledge.mjs && ')
    const pack = JSON.parse(files.get('pack.json') ?? '{}') as { version: string; files: Array<{ path: string }> }
    expect(pack.version).toBe(pkg.version)
    expect(pack.files.map((f) => f.path).toSorted()).toEqual(
      [...files.keys()].filter((f) => f !== 'pack.json').toSorted()
    )
    expect(read('electron-builder.yml')).toMatch(/- from: resources\/cli\n {4}to: cli/)
  })

  it('names files and a guide that exist for every extension point, each once', () => {
    const ids = EXTENSION_POINTS.map((p) => p.id)
    expect(new Set(ids).size).toBe(ids.length)
    const doc = files.get(`${SKILL_NAME}/references/extension-points.md`) ?? ''
    for (const point of EXTENSION_POINTS) {
      for (const file of [...point.files, point.docs])
        expect(fs.existsSync(path.join(ROOT, file)) ? file : `missing ${file}`).toBe(file)
      expect(doc).toContain(`Id: \`${point.id}\``)
    }
  })

  it('has an extension point for every kind of addition of the Extensions tab', () => {
    for (const kind of ADDITION_KINDS) expect(EXTENSION_POINTS.map((p) => p.id)).toContain(`addition-${kind}`)
  })

  it('names every tool of skribly mcp', () => {
    const tools = [...read('resources/cli/skribly.mjs').matchAll(/name: '(skribly_[a-z_]+)'/g)].map((m) => m[1])
    expect(tools.length).toBeGreaterThan(20)
    for (const tool of tools) expect(all).toContain(tool)
  })

  it('carries a skill with the spec fields and the version', () => {
    const skill = files.get(`${SKILL_NAME}/SKILL.md`) ?? ''
    const version = (JSON.parse(read('package.json')) as { version: string }).version
    expect(skill).toMatch(new RegExp(`^---\\nname: ${SKILL_NAME}\\ndescription: .{20,1024}\\nlicense: MIT\\n`))
    expect(skill).toContain(`  version: ${version}\n---\n`)
    const references = [...files.keys()].filter((file) => file.startsWith(`${SKILL_NAME}/references/`))
    expect(references.length).toBeGreaterThan(5)
    for (const file of references) expect(skill).toContain(file.slice(SKILL_NAME.length + 1))
  })

  it('reads the first sentence of a header and a section of a guide', () => {
    expect(headerSentence('#!/usr/bin/env node\n/*\n * Does one thing. And more.\n */\n')).toBe('Does one thing.')
    expect(headerSentence('/*\n * Two\n * lines, no stop\n */')).toBe('Two lines, no stop')
    expect(headerSentence('const a = 1')).toBe('')
    expect(section('# A\n\n## B\n\ntext\n\n### C\n\nmore\n\n## D\n', 'B')).toBe('text\n\n### C\n\nmore')
    expect(section('## B\n', 'X')).toBeNull()
  })
})

it('links every relative link of the committed pack to a file that exists', () => {
  const dir = path.join(ROOT, 'resources', 'cli', 'knowledge')
  const broken: string[] = []
  let links = 0
  for (const file of fs.readdirSync(dir, { recursive: true, encoding: 'utf8' })) {
    if (!file.endsWith('.md')) continue
    const full = path.join(dir, file)
    const text = fs
      .readFileSync(full, 'utf8')
      .replace(/^(```|~~~)[^\n]*\n[\s\S]*?^\1[^\n]*$/gm, '')
      .replace(/`[^`\n]*`/g, '')
    for (const match of text.matchAll(/\[[^\]\n]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
      const target = match[1] ?? ''
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(target)) continue
      const rel = decodeURIComponent(target.split('#')[0]?.split('?')[0] ?? '')
      if (rel === '') continue
      links += 1
      if (!fs.existsSync(path.resolve(path.dirname(full), rel))) broken.push(`${file}: ${target}`)
    }
  }
  expect(links).toBeGreaterThan(10)
  expect(broken).toEqual([])
})

const ask = (messages: object[]) =>
  new Promise<Array<{ id: number; result?: Record<string, unknown>; error?: { code: number } }>>((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'resources/cli/skribly.mjs'), 'mcp'], { cwd: ROOT })
    let out = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (data: string) => {
      out += data
      const lines = out.split('\n').filter(Boolean)
      if (lines.length === messages.length) {
        child.kill()
        resolve(lines.map((line) => JSON.parse(line)))
      }
    })
    for (const message of messages) child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`)
  })

describe('skribly mcp resources', () => {
  it('lists and reads every file of the pack and refuses other addresses', async () => {
    const paths = [...files.keys()].filter((f) => f !== 'pack.json').toSorted()
    const replies = await ask([
      { id: 1, method: 'initialize', params: {} },
      { id: 2, method: 'resources/list' },
      ...paths.map((file, i) => ({ id: 10 + i, method: 'resources/read', params: { uri: URI_PREFIX + file } })),
      { id: 3, method: 'resources/read', params: { uri: `${URI_PREFIX}../skribly.mjs` } },
      { id: 4, method: 'resources/read', params: { uri: `${URI_PREFIX}pack.json` } }
    ])
    const byId = new Map(replies.map((r) => [r.id, r]))
    const capabilities = byId.get(1)?.result?.capabilities as { resources?: object } | undefined
    expect(capabilities?.resources).toBeDefined()
    const listed = byId.get(2)?.result?.resources as Array<{ uri: string; mimeType: string }>
    expect(listed.map((r) => r.uri).toSorted()).toEqual(paths.map((f) => URI_PREFIX + f))
    paths.forEach((file, i) => {
      const contents = byId.get(10 + i)?.result?.contents as Array<{ text: string }>
      expect(contents[0].text).toBe(files.get(file))
    })
    expect(byId.get(3)?.error?.code).toBe(-32002)
    expect(byId.get(4)?.error?.code).toBe(-32002)
  })
})
