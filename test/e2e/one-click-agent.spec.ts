/*
 * End-to-end check that one click installs an agent and opens its sign-in. Nothing is downloaded:
 * a stand-in `curl` first in PATH prints an installer that writes a small program to ~/.local/bin of a temporary home
 * folder. No terminal shows on the way: the installer of Grok Build asks yes or no with buttons and for a
 * password, again after a wrong one, the sign-in of
 * Antigravity CLI gives its link and takes the pasted code, and Gemini CLI, which comes from a stand-in `npm`, asks with a
 * menu in its own screen, which closes by itself once it is signed in or with Done; stopping an install ends it and
 * leaves the agent missing. On Windows a stand-in `claude.cmd` signs in through PowerShell: its link is found whole and
 * the pasted code reaches it.
 * Run: npm run build, then npm run test:e2e -- one-click-agent
 */

import { AxeBuilder } from '@axe-core/playwright'
import { expect, test } from '@playwright/test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { launchApp, openView } from './helpers'

const CURL = `#!/bin/bash
case "$*" in
  *x.ai*) name=grok ;;
  *antigravity*) name=agy ;;
  *cursor*) echo 'sleep 600'; exit 0 ;;
esac
cat <<EOF
mkdir -p "$HOME/.local/bin"
[ $name = grok ] && { printf 'Add grok to PATH? (Y/n) '; read -r answer < /dev/tty; echo "\\$answer" > "$HOME/answer"; }
[ $name = grok ] && until [ "\\$word" = right ]; do printf 'Password: '; read -rs word < /dev/tty; echo; done
cp "$HOME/fake/$name.txt" "$HOME/.local/bin/$name"
EOF
`
const GROK = `#!/bin/bash
[ "$1" = --version ] && echo 1.0.0 && exit 0
[ "$1" = login ] && mkdir -p "$HOME/.grok" && touch "$HOME/.grok/auth.json" && echo signed-in-grok
`
const AGY = `#!/bin/bash
[ "$1" = --version ] && echo 2.0.0 && exit 0
[ "$*" = "login --status" ] && { [ -f "$HOME/agy-signed-in" ]; exit; }
[ "$*" = login ] || exit 1
echo "Open this link in the browser:"
echo "https://accounts.example.com/o/oauth2/auth?client_id=${'a'.repeat(200)}&state=end"
printf 'Paste the authorization code: '
read -r code
echo "$code" > "$HOME/agy-signed-in"
`
const NPM = `#!/bin/bash
[ "$1" = --version ] && echo 11.0.0 && exit 0
[ "$1" = install ] || [ "$1" = i ] || exit 0
mkdir -p "$HOME/.local/bin"
cp "$HOME/fake/gemini.txt" "$HOME/.local/bin/gemini"
`
const GEMINI = `#!/bin/bash
[ "$1" = --version ] && echo 3.0.0 && exit 0
echo "How would you like to authenticate?"
echo "● 1. Sign in with Google"
echo "  2. Use an API key"
IFS= read -rsn1 key
clear
[ -z "$key" ] && mkdir -p "$HOME/.gemini" && touch "$HOME/.gemini/oauth_creds.json"
echo waiting
sleep 600
`

test('one click installs an agent and opens its sign-in', async () => {
  test.skip(process.platform === 'win32', 'The stand-in installer is a shell script.')
  const home = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-home-'))
  const fake = path.join(home, 'fake')
  const start = `${fake}:/usr/bin:/bin`
  fs.mkdirSync(fake)
  fs.writeFileSync(path.join(fake, 'curl'), CURL, { mode: 0o755 })
  fs.writeFileSync(path.join(fake, 'grok.txt'), GROK, { mode: 0o755 })
  fs.writeFileSync(path.join(fake, 'agy.txt'), AGY, { mode: 0o755 })
  fs.writeFileSync(path.join(fake, 'node'), '#!/bin/bash\necho v26.0.0\n', { mode: 0o755 })
  fs.writeFileSync(path.join(fake, 'npm'), NPM, { mode: 0o755 })
  fs.writeFileSync(path.join(fake, 'gemini.txt'), GEMINI, { mode: 0o755 })
  fs.writeFileSync(path.join(home, '.bash_profile'), `export PATH="${home}/.local/bin:${start}"\n`)
  const { page, close } = await launchApp(undefined, { HOME: home, SHELL: '/bin/bash', PATH: start, GROK_HOME: '' })
  const chip = (name: string) => page.getByRole('button', { name, exact: true })
  const dialog = page.getByRole('dialog')
  const accessible = async () =>
    expect((await new AxeBuilder({ page }).setLegacyMode().include('[role="dialog"]').analyze()).violations).toEqual([])
  const program = (name: string) => fs.existsSync(path.join(home, '.local', 'bin', name))
  try {
    await openView(page, 'home')

    await chip('Grok Build').click()
    await expect(dialog).toContainText('Grok Build')
    await expect(dialog.getByRole('group', { name: 'Add grok to PATH?' })).toBeVisible({ timeout: 20_000 })
    await expect(dialog.locator('.xterm')).toHaveCount(0)
    await accessible()
    await dialog.getByRole('button', { name: 'Yes', exact: true }).click()
    const password = dialog.getByLabel('Password of this computer')
    await password.fill('wrong')
    await dialog.getByRole('button', { name: 'Next', exact: true }).click()
    await expect(password).toBeHidden()
    await password.fill('right', { timeout: 20_000 })
    await dialog.getByRole('button', { name: 'Next', exact: true }).click()
    await expect.poll(() => fs.existsSync(path.join(home, '.grok', 'auth.json')), { timeout: 20_000 }).toBe(true)
    expect(fs.readFileSync(path.join(home, 'answer'), 'utf8').trim()).toBe('y')
    await expect(dialog).toContainText('Signed in.')
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
    await expect(dialog).toBeHidden()
    await expect(chip('Grok Build')).toBeHidden()

    await chip('Antigravity CLI').click()
    await expect(dialog.getByRole('button', { name: 'Copy link', exact: true })).toBeVisible({ timeout: 20_000 })
    await expect(dialog.locator('.xterm')).toHaveCount(0)
    await accessible()
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => void (document.title = text)
    })
    await dialog.getByRole('button', { name: 'Copy link', exact: true }).click()
    await expect.poll(() => page.title()).toMatch(/^https:\/\/accounts\.example\.com\/.*a{200}&state=end$/)
    await dialog.getByLabel('Code from the sign-in page').fill('4/abc-DEF')
    await dialog.getByRole('button', { name: 'Send the code', exact: true }).click()
    await expect.poll(() => fs.existsSync(path.join(home, 'agy-signed-in')), { timeout: 20_000 }).toBe(true)
    expect(fs.readFileSync(path.join(home, 'agy-signed-in'), 'utf8').trim()).toBe('4/abc-DEF')
    await expect(dialog).toContainText('Signed in.')
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
    await expect(dialog).toBeHidden()
    await expect(chip('Antigravity CLI')).toBeHidden()

    await chip('Gemini CLI').click()
    await dialog.getByRole('button', { name: 'Use an API key', exact: true }).click({ timeout: 20_000 })
    await expect(dialog.getByRole('button', { name: 'Use an API key', exact: true })).toHaveCount(0)
    expect(program('gemini')).toBe(true)
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(chip('Gemini CLI')).toBeHidden()

    await openView(page, 'settings')
    await page.locator('button[aria-labelledby^="sec-agents-label"]').click()
    const card = page.locator('.card', { hasText: 'Gemini CLI' }).last()
    await card.getByRole('button', { name: 'Sign in', exact: true }).click()
    await dialog.getByRole('button', { name: 'Sign in with Google', exact: true }).click({ timeout: 20_000 })
    await expect(dialog).toContainText('Signed in.')
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
    await openView(page, 'home')

    await chip('Cursor Agent').click()
    await dialog.getByRole('button', { name: 'Stop and close', exact: true }).click()
    await expect(dialog).toBeHidden()
    await page.waitForTimeout(1500)
    await expect(dialog).toBeHidden()
    await expect(chip('Cursor Agent')).toBeVisible()
  } finally {
    await close()
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  }
})

test('the sign-in on Windows gives its link and takes the pasted code', async () => {
  test.skip(process.platform !== 'win32', 'The stand-in agent is a batch file.')
  const folder = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'skribly-login-'))
  const code = path.join(folder, 'code.txt')
  const url = `https://claude.ai/oauth/authorize?client_id=${'a'.repeat(200)}`
  const lines = [
    '@echo off',
    'if "%~1"=="--version" goto version',
    'if "%~2"=="status" exit /b 1',
    'echo If the browser did not open, visit:',
    `echo ${url}`,
    'set /p code=Paste code here if prompted: ',
    `>"${code}" echo %code%`,
    'exit /b 0',
    ':version',
    'echo 2.0.0'
  ]
  fs.writeFileSync(path.join(folder, 'claude.cmd'), `${lines.join('\r\n')}\r\n`)
  const start = [folder, process.env.PATH ?? ''].join(';')
  const { page, close } = await launchApp(undefined, { PATH: start, Path: start })
  const dialog = page.getByRole('dialog')
  try {
    await openView(page, 'settings')
    await page.locator('button[aria-labelledby^="sec-agents-label"]').click()
    const card = page.locator('.card', { hasText: 'Claude Code' }).last()
    await card.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.evaluate(() => {
      navigator.clipboard.writeText = async (text) => void (document.title = text)
    })
    await dialog.getByRole('button', { name: 'Copy link', exact: true }).click({ timeout: 30_000 })
    await expect.poll(() => page.title()).toBe(url)
    await expect(dialog.locator('.xterm')).toHaveCount(0)
    await dialog.getByLabel('Code from the sign-in page').fill('abc-DEF')
    await dialog.getByRole('button', { name: 'Send the code', exact: true }).click()
    await expect.poll(() => fs.existsSync(code) && fs.readFileSync(code, 'utf8').trim()).toBe('abc-DEF')
    await expect(dialog).toContainText('Signed in.')
  } finally {
    await close()
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 })
  }
})
