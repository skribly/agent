#!/usr/bin/env node
/*
 * Writes the self-knowledge pack of Skribly Agent into resources/cli/knowledge/: a versioned description of how the
 * Agent works and how it is extended, for coding agents that change or extend it.
 *
 *   node scripts/knowledge.mjs           write the pack
 *   node scripts/knowledge.mjs --check   exit 1 when the pack on disk differs from what would be written
 *
 * The pack is generated from the repository and never written by hand: the rules are AGENTS.md, the architecture,
 * CLI and settings pages come from .docs/reference/, the code map is the first sentence of the header comment of each
 * source file, the worked examples are the "Adding ..." sections of the development and language guides, and the
 * extension points are the list below, each with the files and the page that prove it. The relative links of a copied
 * page are rewritten for the folder of the pack, so they reach the same repository files (or the copy of a page that is
 * copied too); links inside code stay as they are. It is served three ways: as
 * the skill extend-skribly-agent (SKILL.md with references/), as MCP resources of `skribly mcp` (pack.json lists the
 * files) and as llms.txt. electron-builder ships resources/cli, so the installed app carries the pack next to the
 * `skribly` command, and the build runs this script, so every release has the pack of its own version.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

export const PACK_DIR = 'resources/cli/knowledge'
export const SKILL_NAME = 'extend-skribly-agent'
export const URI_PREFIX = 'skribly://knowledge/'

const CODE_DIRS = [
  ['src/main', 'Main process: window, tray, IPC, store and start-up.'],
  ['src/main/services', 'One module per feature of the main process.'],
  ['src/main/services/audits', 'Security, WCAG and SEO audits.'],
  ['src/main/services/trackers', 'Tracker clients behind one TrackerClient interface.'],
  ['src/main/services/importers', 'Imports from other tools and from the agents’ own files.'],
  ['src/main/services/transfer', 'Export and import of the data archive.'],
  ['src/preload', 'The bridge between the renderer and the main process.'],
  ['src/shared', 'Types and pure helpers compiled into both processes; no Node or Electron import.'],
  ['src/renderer/src/views', 'One file per screen of the activity bar.'],
  ['src/renderer/src/components', 'Shared React components.'],
  ['src/renderer/src/components/code', 'Components of the Code and changes view.'],
  ['src/renderer/src/store', 'Zustand stores of the renderer.'],
  ['src/renderer/src/lib', 'Renderer helpers, the IPC proxy and the demo API.'],
  ['resources/cli', 'The `skribly` command and the `skribly mcp` server.'],
  ['scripts', 'Build, release, screenshot and documentation scripts.']
]
const CODE_EXT = /\.(?:ts|tsx|mjs)$/

export const EXTENSION_POINTS = [
  {
    id: 'addition-prompt',
    title: 'A saved prompt',
    what: 'Reusable text a person sends into an agent pane with one click, per agent, technology or project.',
    files: ['src/shared/additions.ts', 'src/main/services/additions.ts'],
    docs: '.docs/how-to/extensions.md',
    how: 'Add it in Plugins & MCP → Extensions with the kind Prompt; it is a plain file in the extensions folder of the data folder.'
  },
  {
    id: 'addition-rule',
    title: 'A rule for the agent’s instructions',
    what: 'Text added to TASK.md when a task is started from the app, for the agents and projects it is switched on for.',
    files: ['src/shared/additions.ts', 'src/main/services/additions.ts'],
    docs: '.docs/how-to/extensions.md',
    how: 'Add it in Extensions with the kind Rule and switch it on per project.'
  },
  {
    id: 'addition-skill',
    title: 'A skill folder',
    what: 'A folder with a SKILL.md, copied into .claude/skills or .agents/skills of a project when it is switched on there.',
    files: ['src/shared/additions.ts', 'src/main/services/additions.ts', 'src/main/services/skills.ts'],
    docs: '.docs/how-to/extensions.md',
    how: 'Import the folder in Extensions with the kind Skill; switching it off removes only the copy Skribly wrote.'
  },
  {
    id: 'addition-mcp',
    title: 'An MCP server entry',
    what: 'A stdio command or an http or sse address written into the configuration of the agents a person ticks.',
    files: ['src/shared/additions.ts', 'src/main/services/additions.ts', 'src/main/services/integrations.ts'],
    docs: '.docs/how-to/mcp-servers.md',
    how: 'Add it in Extensions with the kind MCP server; it holds names of environment variables, never their values.'
  },
  {
    id: 'addition-command',
    title: 'A shell command',
    what: 'A command kept as text and typed into a new terminal of the project only after the person confirms the exact text.',
    files: ['src/shared/additions.ts', 'src/main/services/additions.ts'],
    docs: '.docs/how-to/extensions.md',
    how: 'Add it in Extensions with the kind Command.'
  },
  {
    id: 'plugin',
    title: 'A plugin of the extension API',
    what: 'A folder with skribly-plugin.json and an ES module: commands, status items, task and tracker hooks, pipeline steps, audit rules, views, settings sections and languages, run in a hidden sandboxed window with declared and granted permissions only.',
    files: ['src/shared/plugin-api.ts', 'src/shared/plugin-sdk.ts', 'src/main/services/plugins.ts'],
    docs: '.docs/how-to/plugins.md',
    how: 'Write it in extensions/<name>/ of the data folder against @skribly/agent-plugin, then review and enable it; nothing runs before that.'
  },
  {
    id: 'agent',
    title: 'A coding agent',
    what: 'A built-in agent definition, or a person’s own agent command (custom:<id>) with its start and resume arguments.',
    files: ['src/main/services/agents.ts', 'src/main/services/detect.ts'],
    docs: '.docs/how-to/development.md',
    how: 'Own commands are added in Settings → Agents; a built-in agent follows "Adding an agent" in the worked examples.'
  },
  {
    id: 'tracker',
    title: 'An issue tracker',
    what: 'A TrackerClient (whoami, mine, get) behind the Tasks view, with its environment variables for agents.',
    files: ['src/main/services/trackers/index.ts', 'src/main/services/trackers/env.ts'],
    docs: '.docs/how-to/tasks-and-trackers.md',
    how: 'Follow "Adding a tracker" in the worked examples.'
  },
  {
    id: 'audit-rule',
    title: 'An audit rule',
    what: 'A secret or code pattern, a lock file format, an SEO check or a WCAG fix hint of the Audits view.',
    files: [
      'src/main/services/audits/rules.ts',
      'src/main/services/audits/security.ts',
      'src/main/services/audits/seo.ts'
    ],
    docs: '.docs/how-to/audits.md',
    how: 'Follow "Adding an audit rule" in the worked examples, with a positive and a negative test.'
  },
  {
    id: 'pipeline',
    title: 'A pipeline',
    what: 'Several agents working on one goal in stages and parallel steps, handing over through handoff.md.',
    files: ['src/main/services/pipelines.ts'],
    docs: '.docs/how-to/pipelines.md',
    how: 'Build it in the Pipelines view; it is stored per project and needs no code.'
  },
  {
    id: 'skills',
    title: 'agent-skills skills per project',
    what: 'The skills of agent-skills installed, enabled and trained per project through the agent-skills CLI.',
    files: ['src/main/services/skills.ts', 'src/main/services/skills-cli.ts'],
    docs: '.docs/how-to/skills.md',
    how: 'Use the Skills view; the Agent reads everything from the CLI’s JSON output, so it and the CLI always agree.'
  },
  {
    id: 'mcp-servers',
    title: 'The MCP servers of every agent',
    what: 'One list of the MCP servers each agent has configured, a health check and copying an entry to another agent.',
    files: ['src/main/services/integrations.ts', 'src/main/services/mcp-health.ts'],
    docs: '.docs/how-to/mcp-servers.md',
    how: 'Use Plugins & MCP → MCP servers; every write makes a backup first.'
  },
  {
    id: 'theme',
    title: 'A theme',
    what: 'The kit’s light, dark and contrast themes and editor themes from VS Code, Cursor, Windsurf, VSCodium and Open VSX.',
    files: ['src/shared/themes.ts', 'src/main/services/themes.ts'],
    docs: '.docs/how-to/themes.md',
    how: 'Pick or import one in the Themes view; a new built-in theme must pass the contrast tests in test/themes.test.ts.'
  },
  {
    id: 'language',
    title: 'A language file',
    what: 'A translation of the interface, shipped in src/renderer/src/i18n/locales/ or added by a person in Settings.',
    files: [
      'src/renderer/src/i18n/en.json',
      'src/renderer/src/i18n/locales/index.ts',
      'src/main/services/user-languages.ts'
    ],
    docs: '.docs/how-to/languages.md',
    how: 'Follow "Languages and translation" in the worked examples; every key of en.json, with the same placeholders.'
  },
  {
    id: 'setting',
    title: 'A setting',
    what: 'A choice saved in settings.json with a default and a reset, found by the Settings search and carried by an export.',
    files: ['src/shared/preferences.ts', 'src/main/services/settings.ts'],
    docs: '.docs/reference/settings.md',
    how: 'Add the key with its default, its control in the matching Settings section and its line in the settings reference.'
  },
  {
    id: 'agent-guard',
    title: 'The agent guard',
    what: 'The hook that asks before dangerous commands and the command groups agents may run without asking.',
    files: ['src/shared/agent-guard.ts', 'src/main/services/agent-guard.ts'],
    docs: '.docs/how-to/agent-guard.md',
    how: 'Change the groups in Settings; a new agent format follows the existing writers in agent-guard.ts.'
  },
  {
    id: 'cli',
    title: 'The skribly command and skribly mcp',
    what: 'Control of the app from a terminal, a script or another agent, and the MCP server with read tools by default.',
    files: ['resources/cli/skribly.mjs', 'src/main/services/control.ts'],
    docs: '.docs/reference/cli-and-mcp.md',
    how: 'A new command or tool is a method of the control API in control.ts and an entry in skribly.mjs; read tools stay read-only.'
  },
  {
    id: 'tray',
    title: 'The tray icon and menu',
    what: 'The tray icon with the state of the agents and its menu.',
    files: ['src/main/tray-menu.ts', 'src/main/services/tray-state.ts'],
    docs: '.docs/reference/settings.md',
    how: 'The tray is switched in Settings; its menu items live in tray-menu.ts with their texts in the language files.'
  },
  {
    id: 'api-method',
    title: 'An API method between the interface and the main process',
    what: 'A typed IPC method: the Api type, its handler and its demo counterpart.',
    files: ['src/shared/types.ts', 'src/main/ipc.ts', 'src/renderer/src/lib/mock.ts'],
    docs: '.docs/how-to/development.md',
    how: 'A change of the Agent’s own source: follow "Adding an API method" in the worked examples; a missing place fails the typecheck.'
  },
  {
    id: 'view',
    title: 'A view',
    what: 'A screen of the activity bar, one file per view, built on the @skribly/ui kit.',
    files: ['src/renderer/src/views/Home.tsx', 'src/renderer/src/App.tsx'],
    docs: '.docs/reference/architecture.md',
    how: 'A change of the Agent’s own source: a new file in views/, the kit’s controls, keyboard use and axe in every theme.'
  }
]

const EXAMPLES = [
  ['.docs/how-to/development.md', 'Adding an API method'],
  ['.docs/how-to/development.md', 'Adding an agent'],
  ['.docs/how-to/development.md', 'Adding a tracker'],
  ['.docs/how-to/development.md', 'Adding an audit rule'],
  ['.docs/how-to/languages.md', 'For developers', 'Languages and translation'],
  ['.docs/how-to/extensions.md', 'Kinds of addition', 'An addition in the Extensions tab']
]

const COPIED = [
  [
    'rules.md',
    'AGENTS.md',
    'Rules of the code',
    'Build, test, folder map, code rules, accessibility, safety and commits.'
  ],
  [
    'architecture.md',
    '.docs/reference/architecture.md',
    'Architecture',
    'Processes, the IPC contract, the service map and the data files.'
  ],
  [
    'cli-and-mcp.md',
    '.docs/reference/cli-and-mcp.md',
    'CLI and MCP',
    'The skribly command and every tool of skribly mcp.'
  ],
  ['settings.md', '.docs/reference/settings.md', 'Settings', 'Every setting with its default.']
]

const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8')

const LINK = /(!?\[[^\]\n]*\]\(\s*<?)([^)\s>]+)((?:\s+"[^"]*")?\s*\))/g
const CODE = /(^(```|~~~)[^\n]*\n[\s\S]*?^\2[^\n]*$|`[^`\n]*`)/gm

function relinkPart(part, root, source, target) {
  const from = path.posix.dirname(source)
  const to = path.posix.join(PACK_DIR, path.posix.dirname(target))
  const copied = new Map(COPIED.map(([name, src]) => [src, `${to}/${name}`]))
  return part.replace(LINK, (all, open, href, close) => {
    if (/^(?:[a-z][a-z0-9+.-]*:|#|\/)/i.test(href)) return all
    const cut = href.search(/[#?]/)
    const file = cut === -1 ? href : href.slice(0, cut)
    const suffix = cut === -1 ? '' : href.slice(cut)
    if (file === '') return all
    const resolved = path.posix.normalize(path.posix.join(from, decodeURIComponent(file)))
    if (!fs.existsSync(path.join(root, resolved))) return all
    const next = path.posix.relative(
      to,
      copied.has(resolved) ? path.posix.join(PACK_DIR, copied.get(resolved)) : resolved
    )
    return `${open}${next}${suffix}${close}`
  })
}

function relink(text, root, source, target) {
  return text
    .split(CODE)
    .map((part, i) => (i % 3 === 0 ? relinkPart(part, root, source, target) : part))
    .join('')
}

export function headerSentence(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/)
  let i = lines[0]?.startsWith('#!') ? 1 : 0
  if (!lines[i]?.trim().startsWith('/*')) return ''
  const parts = []
  for (i += 1; i < lines.length; i += 1) {
    const line = lines[i].trim()
    if (line.startsWith('*/')) break
    const body = line.replace(/^\*\s?/, '')
    if (!body) {
      if (parts.length) break
      continue
    }
    parts.push(body)
  }
  const joined = parts.join(' ').replace(/\s+/g, ' ').trim()
  const end = joined.search(/\.(\s|$)/)
  return end === -1 ? joined : joined.slice(0, end + 1)
}

export function section(text, heading) {
  const lines = text.split('\n')
  const start = lines.findIndex((line) => /^#{2,3} /.test(line) && line.replace(/^#+ /, '') === heading)
  if (start === -1) return null
  const level = lines[start].match(/^#+/)[0].length
  let end = lines.length
  for (let i = start + 1; i < lines.length; i += 1) {
    const match = lines[i].match(/^(#+) /)
    if (match && match[1].length <= level) {
      end = i
      break
    }
  }
  return lines
    .slice(start + 1, end)
    .join('\n')
    .trim()
}

function codeMap(root) {
  const out = ['# Code map', '', 'The first sentence of the header comment of every source file, by folder.', '']
  for (const [dir, about] of CODE_DIRS) {
    const full = path.join(root, dir)
    if (!fs.existsSync(full)) continue
    const files = fs
      .readdirSync(full, { withFileTypes: true })
      .filter((entry) => entry.isFile() && CODE_EXT.test(entry.name) && !entry.name.endsWith('.d.mts'))
      .map((entry) => entry.name)
      .toSorted()
    out.push(`## \`${dir}/\``, '', about, '')
    for (const name of files) {
      const sentence = headerSentence(read(root, path.join(dir, name)))
      out.push(`- \`${name}\`${sentence ? `: ${sentence}` : ''}`)
    }
    out.push('')
  }
  return out.join('\n')
}

function extensionPoints() {
  const out = [
    '# Extension points',
    '',
    'Every place where Skribly Agent is meant to be extended. The first ones need no code; the last ones are changes of',
    'the Agent’s own source and follow the rules of the code. An extension never patches the installed app.',
    ''
  ]
  for (const point of EXTENSION_POINTS) {
    out.push(`## ${point.title}`, '', `Id: \`${point.id}\``, '', point.what, '', `How: ${point.how}`, '')
    out.push(`Code: ${point.files.map((file) => `\`${file}\``).join(', ')}. Guide: \`${point.docs}\`.`, '')
  }
  return out.join('\n')
}

function examples(root) {
  const out = ['# Worked examples', '', 'Step by step, from the guides of the repository.', '']
  for (const [file, heading, title] of EXAMPLES) {
    const body = section(read(root, file), heading)
    if (body === null) throw new Error(`${file} has no section "${heading}"`)
    out.push(`## ${title ?? heading}`, '', `From \`${file}\`.`, '', body, '')
  }
  return out.join('\n')
}

function skill(version, files) {
  return [
    '---',
    `name: ${SKILL_NAME}`,
    'description: How Skribly Agent works and how to extend it or change its source. Use when asked to add something to Skribly Agent (a prompt, rule, skill, MCP server, command, agent, tracker, audit rule, theme, language, setting, view or API method), or to work in its repository.',
    'license: MIT',
    'metadata:',
    `  version: ${version}`,
    '---',
    '',
    `# Extend Skribly Agent ${version}`,
    '',
    'Skribly Agent is an Electron desktop app with a React renderer that runs coding agents side by side and joins them to',
    'trackers, git, skills, audits and MCP. This pack describes the version above and is generated from its repository.',
    '',
    '## How to work',
    '',
    '1. Read `references/extension-points.md` and pick the smallest point that fits the wish. Prefer one that needs no',
    '   code (an addition in the Extensions tab, a pipeline, a setting) over a change of the source.',
    '2. Never patch the installed app. A change of the source is made in a clone of the repository, on a branch, and',
    '   follows `references/rules.md`.',
    '3. For a change of the source, read `references/code-map.md` and `references/architecture.md`, then follow the',
    '   matching worked example in `references/examples.md`. Run `npm run check` before handing it over.',
    '4. The `skribly mcp` server (`references/cli-and-mcp.md`) reads the state of the running app; its tools change',
    '   nothing unless the person started it with `--allow-writes`, and each change is confirmed by the person.',
    '',
    '## References',
    '',
    ...files.map((file) => `- \`${file.path.replace(`${SKILL_NAME}/`, '')}\`: ${file.description}`),
    ''
  ].join('\n')
}

function llms(version, files) {
  return [
    `# Skribly Agent ${version}`,
    '',
    '> The desktop workbench for AI coding agents: how it works and how it is extended, generated from its repository.',
    '',
    '## Docs',
    '',
    ...files.map((file) => `- [${file.title}](${file.path}): ${file.description}`),
    ''
  ].join('\n')
}

export function render(root) {
  const version = JSON.parse(read(root, 'package.json')).version
  const refs = `${SKILL_NAME}/references`
  const docs = [
    {
      path: `${refs}/extension-points.md`,
      title: 'Extension points',
      description: 'Every place the Agent is meant to be extended, with its code and guide.',
      text: extensionPoints()
    },
    {
      path: `${refs}/code-map.md`,
      title: 'Code map',
      description: 'Every source file with the first sentence of its header.',
      text: codeMap(root)
    },
    {
      path: `${refs}/examples.md`,
      title: 'Worked examples',
      description: 'Adding an API method, an agent, a tracker, an audit rule, a language and an addition.',
      text: examples(root)
    },
    ...COPIED.map(([name, source, title, description]) => ({
      path: `${refs}/${name}`,
      title,
      description,
      text: `<!-- Copied from ${source} by scripts/knowledge.mjs. -->\n\n${relink(read(root, source).trim(), root, source, `${refs}/${name}`)}\n`
    }))
  ]
  const skillFile = {
    path: `${SKILL_NAME}/SKILL.md`,
    title: 'Extend Skribly Agent',
    description: 'The skill: how to work and where to read.',
    text: skill(version, docs)
  }
  const all = [skillFile, ...docs]
  const listed = all.map(({ path: file, title, description }) => ({ path: file, title, description }))
  const files = new Map(all.map((file) => [file.path, file.text.endsWith('\n') ? file.text : `${file.text}\n`]))
  files.set('llms.txt', llms(version, listed))
  const pack = {
    name: 'skribly-agent-knowledge',
    version,
    skill: SKILL_NAME,
    files: [...listed, { path: 'llms.txt', title: 'llms.txt', description: 'The pack as an llms.txt index.' }]
  }
  files.set('pack.json', `${JSON.stringify(pack, null, 2)}\n`)
  return files
}

export function onDisk(root) {
  const dir = path.join(root, PACK_DIR)
  const found = new Map()
  if (!fs.existsSync(dir)) return found
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const next = rel ? `${rel}/${entry.name}` : entry.name
      if (entry.isDirectory()) walk(next)
      else found.set(next, fs.readFileSync(path.join(dir, next), 'utf8'))
    }
  }
  walk('')
  return found
}

function same(a, b) {
  if (a.size !== b.size) return false
  for (const [key, value] of a) if (b.get(key) !== value) return false
  return true
}

function main(argv) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const files = render(root)
  if (argv.includes('--check')) {
    if (!same(files, onDisk(root))) {
      process.stderr.write(`knowledge: ${PACK_DIR} is out of date, run node scripts/knowledge.mjs\n`)
      process.exitCode = 1
    }
    return
  }
  const dir = path.join(root, PACK_DIR)
  fs.rmSync(dir, { recursive: true, force: true })
  for (const [file, text] of files) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true })
    fs.writeFileSync(path.join(dir, file), text)
  }
  process.stdout.write(`knowledge: ${files.size} files written to ${PACK_DIR}\n`)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main(process.argv.slice(2))
  } catch (error) {
    process.stderr.write(`knowledge: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  }
}
