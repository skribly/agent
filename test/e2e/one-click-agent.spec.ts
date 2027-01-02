/*
 * End-to-end check, on macOS and Linux, that one click installs an agent and opens its sign-in. Nothing is downloaded:
 * a stand-in `curl` first in PATH prints an installer that writes a small program to ~/.local/bin of a temporary home
 * folder. Grok Build and Antigravity CLI sign in with a command that ends by itself; Gemini CLI, which comes from a
 * stand-in `npm`, keeps its own screen open until Done is clicked; stopping an install ends it and leaves the agent missing.
 * Run: npm run build, then npm run test:e2e -- one-click-agent
 */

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
[ "$*" = login ] && touch "$HOME/agy-signed-in"
`
const NPM = `#!/bin/bash
[ "$1" = --version ] && echo 11.0.0 && exit 0
[ "$1" = install ] || [ "$1" = i ] || exit 0
mkdir -p "$HOME/.local/bin"
cp "$HOME/fake/gemini.txt" "$HOME/.local/bin/gemini"
`
const GEMINI = `#!/bin/bash
[ "$1" = --version ] && echo 3.0.0 && exit 0
echo waiting-for-google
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
  const program = (name: string) => fs.existsSync(path.join(home, '.local', 'bin', name))
  try {
    await openView(page, 'home')

    await chip('Grok Build').click()
    await expect(dialog).toContainText('Grok Build')
    await expect.poll(() => fs.existsSync(path.join(home, '.grok', 'auth.json')), { timeout: 20_000 }).toBe(true)
    await expect(dialog).toContainText('Done.')
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
    await expect(dialog).toBeHidden()
    await expect(chip('Grok Build')).toBeHidden()

    await chip('Antigravity CLI').click()
    await expect.poll(() => fs.existsSync(path.join(home, 'agy-signed-in')), { timeout: 20_000 }).toBe(true)
    await expect(dialog).toContainText('Done.')
    await dialog.getByRole('button', { name: 'Close', exact: true }).last().click()
    await expect(dialog).toBeHidden()
    await expect(chip('Antigravity CLI')).toBeHidden()

    await chip('Gemini CLI').click()
    await expect(dialog).toContainText('then click “Done”', { timeout: 20_000 })
    expect(program('gemini')).toBe(true)
    await dialog.getByRole('button', { name: 'Done', exact: true }).click()
    await expect(dialog).toBeHidden()
    await expect(chip('Gemini CLI')).toBeHidden()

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
