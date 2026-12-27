/*
 * Release notes of one version: the short text in English and Polish of .docs/release-notes/<version>.md when there is
 * one, its section of CHANGELOG.md, then the install notes in Polish and English: the
 * download names of scripts/release.mjs, the one-line installers of agent.skribly.pl, what macOS (Gatekeeper) and Windows (SmartScreen) say about an unsigned app
 * and how to get past it, and how to check SHA256SUMS.txt.
 * Usage: node scripts/release-notes.mjs <version> > notes.md
 * The section is `## [<version>]`. A prerelease (1.1.0-beta.1) without a section of its own takes the section of its
 * version (1.1.0) and, when that is not written yet, `## [Unreleased]`. A full release without its section fails, so
 * the release commit has to move the Unreleased entries under the version first.
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { FIXED, RELEASE_HOME } from './release.mjs'
import { isEntry } from './lib/is-entry.mjs'

const escape = (text) => text.replaceAll(/[.*+?^${}()|[\]\\]/g, '\\$&')

function section(changelog, label) {
  const lines = changelog.split('\n')
  const start = lines.findIndex((l) => new RegExp(`^## \\[${escape(label)}\\](?:\\s|$)`).test(l))
  if (start === -1) return undefined
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => l.startsWith('## '))
  const body = (end === -1 ? rest : rest.slice(0, end)).join('\n').trim()
  return body || undefined
}

export function changelogSection(changelog, version) {
  const base = version.replace(/-.*$/, '')
  const labels = version === base ? [version] : [version, base, 'Unreleased']
  for (const label of labels) {
    const body = section(changelog, label)
    if (body) return body
  }
  throw new Error(`CHANGELOG.md has no section for ${version} (looked for ${labels.map((l) => `[${l}]`).join(', ')})`)
}

const names = (system) =>
  FIXED.filter((f) => f.system === system)
    .map((f) => `\`${f.fixed}\``)
    .join(', ')
const described = (system) =>
  FIXED.filter((f) => f.system === system)
    .map((f) => `\`${f.fixed}\` (${f.what})`)
    .join(', ')

export const INSTALL_NOTES = [
  '### Instalacja',
  '',
  'Najprościej jednym poleceniem: sprawdza SHA-256 z `SHA256SUMS.txt` i instaluje bez ostrzeżenia przy pierwszym uruchomieniu.',
  '',
  '- **macOS i Linux:** `curl -fsSL https://agent.skribly.pl/install.sh | bash` (macOS także `brew install --cask skribly/tap/skribly-agent`)',
  '- **Windows (PowerShell):** `irm https://agent.skribly.pl/install.ps1 | iex`',
  '',
  'Albo pobierz plik:',
  '',
  `- **macOS:** ${names('macOS')}. Otwórz plik i przeciągnij Skribly Agent do Aplikacji.`,
  `- **Windows:** ${names('Windows')} (pierwszy zawiera x64 i arm64, wersja Portable działa bez instalacji).`,
  `- **Linux:** ${names('Linux')}. AppImage: \`chmod +x\` i uruchom; .deb: \`sudo apt install ./Skribly-linux-amd64.deb\`; .rpm: \`sudo dnf install ./Skribly-linux-x86_64.rpm\`.`,
  '',
  'Skribly to darmowy projekt open source i nie płaci za certyfikaty Apple ani Microsoftu, dlatego przy pliku pobranym w przeglądarce system pyta przy pierwszym uruchomieniu:',
  '',
  '- **macOS (Gatekeeper):** gdy system zablokuje pierwsze uruchomienie, otwórz Ustawienia systemowe → Prywatność i ochrona, przewiń do sekcji Ochrona i kliknij „Otwórz mimo to” przy Skribly Agent, potem potwierdź hasłem. Jeśli macOS pisze, że aplikacja jest uszkodzona, w Terminalu: `xattr -dr com.apple.quarantine "/Applications/Skribly Agent.app"`.',
  '- **Windows (SmartScreen):** w oknie „System Windows ochronił ten komputer” kliknij „Więcej informacji”, a potem „Uruchom mimo to”.',
  '',
  'Sumy kontrolne są w `SHA256SUMS.txt`. W folderze z pobranym plikiem: macOS `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`, Linux `sha256sum -c SHA256SUMS.txt --ignore-missing`, Windows (PowerShell) `Get-FileHash .\\Skribly-Setup.exe -Algorithm SHA256` i porównaj z wierszem tego pliku w `SHA256SUMS.txt`.',
  '',
  'Zainstalowana aplikacja aktualizuje się sama; pakiety .deb i .rpm proszą przy tym o hasło administratora, a wersja Portable się nie aktualizuje (pobierz nową).',
  '',
  '### Install',
  '',
  'The quickest way is one command: it checks the SHA-256 from `SHA256SUMS.txt` and installs with no first-run warning.',
  '',
  '- **macOS and Linux:** `curl -fsSL https://agent.skribly.pl/install.sh | bash` (on macOS also `brew install --cask skribly/tap/skribly-agent`)',
  '- **Windows (PowerShell):** `irm https://agent.skribly.pl/install.ps1 | iex`',
  '',
  'Or download a file:',
  '',
  `- **macOS:** ${described('macOS')}. Open it and drag Skribly Agent to Applications.`,
  `- **Windows:** ${described('Windows')}.`,
  `- **Linux:** ${described('Linux')}. AppImage: \`chmod +x\` and run it; .deb: \`sudo apt install ./Skribly-linux-amd64.deb\`; .rpm: \`sudo dnf install ./Skribly-linux-x86_64.rpm\`.`,
  '',
  'Skribly is a free open-source project and does not pay for Apple or Microsoft certificates, so for a file downloaded in a browser the system asks on the first start:',
  '',
  '- **macOS (Gatekeeper):** when macOS blocks the first start, open System Settings → Privacy & Security, scroll to Security and click "Open Anyway" next to Skribly Agent, then confirm with your password. If macOS says the app is damaged, run in Terminal: `xattr -dr com.apple.quarantine "/Applications/Skribly Agent.app"`.',
  '- **Windows (SmartScreen):** in "Windows protected your PC" click "More info", then "Run anyway".',
  '',
  "Checksums are in `SHA256SUMS.txt`. In the folder with the download: macOS `shasum -a 256 -c SHA256SUMS.txt --ignore-missing`, Linux `sha256sum -c SHA256SUMS.txt --ignore-missing`, Windows (PowerShell) `Get-FileHash .\\Skribly-Setup.exe -Algorithm SHA256` and compare it with that file's line in `SHA256SUMS.txt`.",
  '',
  'An installed app updates itself; the .deb and .rpm packages ask for the administrator password to do it, and the portable version does not update (download the new one).'
]

export function releaseNotes(changelog, version, summary = '') {
  const link = `Pełna lista zmian / full changelog: https://github.com/${RELEASE_HOME}/blob/v${version}/CHANGELOG.md`
  const short = summary.trim() ? [summary.trim(), ''] : []
  return [...short, changelogSection(changelog, version), '', link, '', ...INSTALL_NOTES].join('\n') + '\n'
}

if (isEntry(import.meta.url)) {
  const version = process.argv[2]
  if (!version) {
    process.stderr.write('Usage: node scripts/release-notes.mjs <version>\n')
    process.exitCode = 2
  } else {
    try {
      const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
      const short = path.join(root, '.docs', 'release-notes', `${version.replace(/-.*$/, '')}.md`)
      const summary = fs.existsSync(short) ? fs.readFileSync(short, 'utf8') : ''
      process.stdout.write(releaseNotes(fs.readFileSync(path.join(root, 'CHANGELOG.md'), 'utf8'), version, summary))
    } catch (error) {
      process.stderr.write(`release-notes: ${error instanceof Error ? error.message : String(error)}\n`)
      process.exitCode = 1
    }
  }
}
