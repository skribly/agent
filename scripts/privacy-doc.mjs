/*
 * Writes .docs/reference/privacy.md from the privacy sheet (src/shared/privacy.ts) and the English dictionary, so the
 * page cannot say anything the code does not. Run `node scripts/privacy-doc.mjs`; test/network-calls.test.ts fails
 * when the page differs from what this script would write.
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FOLDER_USES, LOCAL_LISTENERS, NETWORK_CALLS, UNREACHED_BY_SWITCH } from '../src/shared/privacy.ts'
import { isEntry } from './lib/is-entry.mjs'

const ACCESS = {
  read: 'read only',
  write: 'write',
  'read-write': 'read and write',
  start: 'only the start folder of a pane'
}

function collapseFinalNewlines(text) {
  let end = text.length
  while (end > 0 && text[end - 1] === '\n') end -= 1
  return end === text.length ? text : text.slice(0, end) + '\n'
}

export function renderDoc(dict) {
  const t = (text) => dict[text] ?? text
  const out = [
    '# Privacy: the network, the disk and the local ports',
    '',
    'This page is written by `node scripts/privacy-doc.mjs` from `src/shared/privacy.ts`, the list that **Settings → Privacy and network** shows. Do not edit it by hand. `test/network-calls.test.ts` reads `src/main` and fails when a network call, a folder outside the data folder or a local port exists that the list does not name, so the page and the app cannot drift apart.',
    '',
    '← [Documentation index](../README.md) · [Security and privacy](security.md)',
    '',
    '## The switch',
    '',
    'Settings → Privacy and network has the switch **No network calls by the app**. It is off by default, so nothing changes for anyone who does not ask for it. When it is on, every call in the first list below ends with a calm "switched off" message before anything is sent. Addresses on `localhost`, `127.0.0.1` and `::1` stay open, because they never leave the machine.',
    '',
    'Every network call of the app goes through one small module, `src/main/services/network.ts` (`netFetch`, `guard` and `networkBlocked`). The test checks that each call in the list is behind it, and that no other bare `fetch` exists in the main process.',
    '',
    '## What the switch does not cover',
    ''
  ]
  for (const u of UNREACHED_BY_SWITCH) out.push(`- **${t(u.title)}.** ${t(u.text)}`)
  out.push('', '## Network calls', '')
  for (const c of NETWORK_CALLS)
    out.push(
      `### ${t(c.title)} (\`${c.id}\`)`,
      '',
      `- **To:** ${t(c.hosts)}`,
      `- **What:** ${t(c.what)}`,
      `- **When:** ${t(c.when)}`,
      `- **Why:** ${t(c.why)}`,
      `- **Carries a token:** ${c.token ? 'yes, only to the server named above' : 'no'}`,
      `- **Code:** ${c.files.map((f) => `\`${f}\``).join(', ')}`,
      ''
    )
  out.push('## Folders outside the data folder', '')
  for (const f of FOLDER_USES)
    out.push(
      `### ${t(f.title)} (\`${f.id}\`)`,
      '',
      `- **Where:** ${t(f.paths)}`,
      `- **Access:** ${ACCESS[f.access]}`,
      `- **What:** ${t(f.what)}`,
      `- **When:** ${t(f.when)}`,
      `- **Why:** ${t(f.why)}`,
      `- **Code:** ${f.files.map((x) => `\`${x}\``).join(', ')}`,
      ''
    )
  out.push('## Local ports', '')
  for (const l of LOCAL_LISTENERS)
    out.push(
      `### ${t(l.title)} (\`${l.id}\`)`,
      '',
      `- **Address:** ${t(l.address)}`,
      `- **What:** ${t(l.what)}`,
      `- **When:** ${t(l.when)}`,
      `- **Why:** ${t(l.why)}`,
      `- **Code:** ${l.files.map((x) => `\`${x}\``).join(', ')}`,
      ''
    )
  return collapseFinalNewlines(out.join('\n'))
}

const here = path.dirname(fileURLToPath(import.meta.url))

if (isEntry(import.meta.url)) {
  const root = path.resolve(here, '..')
  const dict = JSON.parse(fs.readFileSync(path.join(root, 'src/renderer/src/i18n/en.json'), 'utf8'))
  fs.writeFileSync(path.join(root, '.docs/reference/privacy.md'), renderDoc(dict))
}
