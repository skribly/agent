#!/usr/bin/env node
/*
 * Writes the winget manifests of one published release: the version, installer and default locale files of
 * Skribly.Agent, in the folder layout of microsoft/winget-pkgs. The hashes come from the SHA256SUMS.txt of that release
 * and the date from its page, so nothing is typed by hand. winget installs from its reviewed source without the
 * SmartScreen question a browser download of an unsigned installer meets (.docs/how-to/code-signing.md).
 *
 *   node scripts/winget.mjs <version> <output dir>
 *
 * It prints the folder with the three files. .github/workflows/winget-test.yml validates them and installs the app
 * with them. Nothing is submitted from here. GITHUB_TOKEN, when set, is only used to read the release.
 */
import fs from 'node:fs'
import path from 'node:path'
import { RELEASE_HOME } from './release.mjs'
import { isEntry } from './lib/is-entry.mjs'

const ID = 'Skribly.Agent'
const SCHEMA = '1.28.0'
const PRODUCT_CODE = 'de8dae7b-e5f6-5ff2-9ebf-760826cad94d'
const REPO = `https://github.com/${RELEASE_HOME}`

const head = (type) => `# yaml-language-server: $schema=https://aka.ms/winget-manifest.${type}.${SCHEMA}.schema.json`
const identity = (version) => [`PackageIdentifier: ${ID}`, `PackageVersion: ${version}`]
const tail = (type) => [`ManifestType: ${type}`, `ManifestVersion: ${SCHEMA}`]
const file = (lines) => lines.join('\n') + '\n'

export function hashOf(sums, name) {
  const line = sums.split(/\r?\n/).find((l) => l.split(/\s+/)[1] === name)
  const hash = line?.split(/\s+/)[0]
  if (!hash || !/^[0-9a-f]{64}$/i.test(hash)) throw new Error(`SHA256SUMS.txt has no SHA-256 of ${name}`)
  return hash.toUpperCase()
}

export function manifests(version, sums, releaseDate) {
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`${version} is not a full release version`)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(releaseDate)) throw new Error(`${releaseDate} is not a date`)
  const installers = ['x64', 'arm64'].flatMap((arch) => {
    const name = `Skribly-Setup-${version}-${arch}.exe`
    const hash = hashOf(sums, name)
    return [
      ['user', '/currentuser'],
      ['machine', '/allusers']
    ].flatMap(([scope, option]) => [
      `  - Architecture: ${arch}`,
      `    Scope: ${scope}`,
      `    InstallerUrl: ${REPO}/releases/download/v${version}/${name}`,
      `    InstallerSha256: ${hash}`,
      '    InstallerSwitches:',
      `      Custom: ${option}`
    ])
  })
  return {
    [`${ID}.yaml`]: file([head('version'), ...identity(version), 'DefaultLocale: en-US', ...tail('version')]),
    [`${ID}.installer.yaml`]: file([
      head('installer'),
      ...identity(version),
      'InstallerType: nullsoft',
      'InstallModes:',
      '  - silent',
      '  - silentWithProgress',
      'UpgradeBehavior: install',
      'Protocols:',
      '  - skribly',
      '  - skryba',
      `ProductCode: ${PRODUCT_CODE}`,
      `ReleaseDate: ${releaseDate}`,
      'AppsAndFeaturesEntries:',
      `  - DisplayName: Skribly Agent ${version}`,
      '    Publisher: Dawid Olko',
      `    ProductCode: ${PRODUCT_CODE}`,
      'Installers:',
      ...installers,
      ...tail('installer')
    ]),
    [`${ID}.locale.en-US.yaml`]: file([
      head('defaultLocale'),
      ...identity(version),
      'PackageLocale: en-US',
      'Publisher: Skribly',
      'PublisherUrl: https://skribly.pl/',
      `PublisherSupportUrl: ${REPO}/issues`,
      'Author: Dawid Olko',
      'PackageName: Skribly Agent',
      'PackageUrl: https://agent.skribly.pl/',
      'License: MIT',
      `LicenseUrl: ${REPO}/blob/main/LICENSE`,
      'Copyright: Copyright (c) 2026 Dawid Olko',
      'ShortDescription: Desktop IDE built around AI coding agents.',
      'Description: Skribly Agent runs the coding agents you already have (Claude Code, Codex, Cursor Agent, Gemini CLI and more) side by side, with tracker tasks, git, pipelines, skills and audits in one window. Local first, no account, no telemetry.',
      'Moniker: skribly-agent',
      'Tags:',
      '  - ai',
      '  - coding-agent',
      '  - developer-tools',
      '  - electron',
      '  - ide',
      `ReleaseNotesUrl: ${REPO}/releases/tag/v${version}`,
      ...tail('defaultLocale')
    ])
  }
}

export function writeManifests(out, version, files) {
  const dir = path.join(out, 'manifests', 's', ...ID.split('.'), version)
  fs.mkdirSync(dir, { recursive: true })
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), text)
  return dir
}

async function read(url, headers = {}) {
  const response = await fetch(url, { headers })
  if (!response.ok) throw new Error(`${url} answered ${response.status}`)
  return response.text()
}

async function main([version, out]) {
  if (!version || !out) throw new Error('usage: node scripts/winget.mjs <version> <output dir>')
  const token = process.env.GITHUB_TOKEN
  const api = `https://api.github.com/repos/${RELEASE_HOME}/releases/tags/v${version}`
  const [sums, release] = await Promise.all([
    read(`${REPO}/releases/download/v${version}/SHA256SUMS.txt`),
    read(api, token ? { authorization: `Bearer ${token}` } : {})
  ])
  const date = String(JSON.parse(release).published_at).slice(0, 10)
  process.stdout.write(`${writeManifests(out, version, manifests(version, sums, date))}\n`)
}

if (isEntry(import.meta.url))
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`winget: ${error instanceof Error ? error.message : String(error)}\n`)
    process.exitCode = 1
  })
