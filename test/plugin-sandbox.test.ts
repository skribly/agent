/*
 * The OS sandbox around plugin code runs (resources/hooks/plugin-sandbox.mjs, .docs/adr/0005-extension-runtime-and-review.md):
 * the macOS profile and the bubblewrap arguments it writes, the allowlisted environment, the detection on every system
 * (with the probes faked), the guard's rewrite of an asked command, and real runs: on a machine with a working sandbox
 * (sandbox-exec on macOS, bwrap on Linux) a probe plugin writes inside its folder but not to a fake home, the parent
 * folder or the network, and cannot read a fake ~/.ssh; everywhere, the environment keeps no secret, a timeout kills
 * the whole process tree and the build's runner refuses to run when the sandbox the person was told about is gone.
 * The real sandbox runs skip where the tool is missing.
 */
import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import http from 'node:http'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  bwrapArgs,
  checkReadRoots,
  chooseSandbox,
  detectSandbox,
  isInstall,
  INSTALL_REFUSED,
  macProfile,
  planRun,
  resolveCommand,
  runSandboxed,
  sandboxEnv
} from '../resources/hooks/plugin-sandbox.mjs'
import {
  checkInstall,
  installArgs,
  installEnv,
  isPlainRange,
  linksOutside,
  parsePackageArg,
  runInstall
} from '../resources/hooks/plugin-install.mjs'
import { createSandboxedRun } from '../src/main/services/plugin-git'
import { wrapCommand } from '../resources/hooks/extension-guard-rules.mjs'

const ROOT = path.resolve(import.meta.dirname, '..')
const RUNNER = path.join(ROOT, 'resources/hooks/plugin-sandbox-run.mjs')
const here = detectSandbox()
const token = ['ghp', 'x'.repeat(36)].join('_')
const findBwrap = (name: string) => (name === 'bwrap' ? '/usr/bin/bwrap' : undefined)
const LABEL = { macos: 'Sandbox: macOS profile', bubblewrap: 'Sandbox: bubblewrap', none: 'No sandbox on this system' }

describe('the macOS profile', () => {
  const profile = macProfile({
    folder: '/Users/me/data/extensions/counter',
    temp: '/private/var/folders/xy/T/skribly-plugin-run-1',
    read: ['/Users/me/.nvm/versions/node/v26.13.0'],
    exec: ['/Users/me/.nvm/versions/node/v26.13.0/bin/node']
  })

  it('denies by default and allows writes only in the plugin folder and the run folder', () => {
    expect(profile.split('\n')[1]).toBe('(deny default)')
    const writes = profile.split('\n').filter((l) => l.includes('file-write*'))
    expect(writes).toEqual([
      '(allow file-read* file-write* (subpath "/Users/me/data/extensions/counter") (subpath "/private/var/folders/xy/T/skribly-plugin-run-1"))'
    ])
    expect(profile).not.toMatch(/subpath "\/Users\/me"\)/)
  })

  it('starts only node and is always offline', () => {
    expect(profile).toContain('(allow process-exec (literal "/Users/me/.nvm/versions/node/v26.13.0/bin/node"))')
    expect(profile).toContain('(deny network-outbound (remote ip))')
    expect(profile).not.toMatch(/\(allow [^)]*network-outbound \(remote ip/)
    expect(profile).not.toMatch(/^\(allow system-socket\)$/m)
    expect(profile).not.toContain('mDNSResponder')
  })

  it('refuses a path it cannot write into the profile safely', () => {
    expect(() => macProfile({ folder: '/a/"x"', temp: '/t' })).toThrow(/cannot name this path/)
    expect(() => macProfile({ folder: 'relative', temp: '/t' })).toThrow(/cannot name this path/)
  })
})

describe('the bubblewrap arguments', () => {
  const args = bwrapArgs({
    folder: '/home/me/ext/counter',
    temp: '/tmp/skribly-plugin-run-1',
    cwd: '/home/me/ext/counter/test',
    read: ['/home/me/.nvm/versions/node/v26.13.0'],
    exists: () => true
  })
  const pairs = (flag: string) => args.flatMap((a, i) => (a === flag ? [`${args[i + 1]} ${args[i + 2]}`] : []))

  it('shares nothing but the system read-only and the plugin and run folders writable', () => {
    expect(args).toEqual(
      expect.arrayContaining(['--die-with-parent', '--unshare-pid', '--unshare-net', '--new-session'])
    )
    expect(pairs('--ro-bind-try')).toContain('/usr /usr')
    expect(pairs('--ro-bind')).toEqual(['/home/me/.nvm/versions/node/v26.13.0 /home/me/.nvm/versions/node/v26.13.0'])
    expect(pairs('--bind')).toEqual([
      '/tmp/skribly-plugin-run-1 /tmp/skribly-plugin-run-1',
      '/home/me/ext/counter /home/me/ext/counter'
    ])
    expect(args.slice(args.indexOf('--chdir'), args.indexOf('--chdir') + 2)).toEqual([
      '--chdir',
      '/home/me/ext/counter/test'
    ])
    expect(args.indexOf('--tmpfs')).toBeLessThan(args.indexOf('--bind'))
  })

  it('always unshares the network and never runs an install', () => {
    expect(bwrapArgs({ folder: '/p', temp: '/t', cwd: '/p' })).toContain('--unshare-net')
    expect(() =>
      planRun({
        sandbox: { kind: 'bubblewrap', tool: '/usr/bin/bwrap' },
        folder: '/p',
        temp: '/t',
        program: 'npm',
        args: ['install', 'left-pad'],
        platform: 'linux'
      })
    ).toThrow(INSTALL_REFUSED)
    expect(() =>
      planRun({
        sandbox: { kind: 'macos' },
        folder: '/p',
        temp: '/t',
        program: 'npm',
        args: ['ci'],
        platform: 'darwin'
      })
    ).toThrow(INSTALL_REFUSED)
  })

  it('caps the address space with prlimit when it is there and runs node by its real path', () => {
    const plan = planRun({
      sandbox: { kind: 'bubblewrap', tool: '/usr/bin/bwrap', prlimit: '/usr/bin/prlimit' },
      folder: '/p',
      temp: '/t',
      program: 'node',
      args: ['--test'],
      platform: 'linux',
      node: process.execPath
    })
    expect(plan.file).toBe('/usr/bin/bwrap')
    const after = plan.args.slice(plan.args.indexOf('--') + 1)
    expect(after.slice(0, 3)).toEqual(['/usr/bin/prlimit', `--as=${16_384 * 1024 * 1024}`, '--'])
    expect(after.slice(-1)).toEqual(['--test'])
  })
})

const folderWith = (files: Record<string, unknown>) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-install-check-'))
  for (const [name, value] of Object.entries(files))
    fs.writeFileSync(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value))
  return dir
}

describe('installs run by the app', () => {
  it('accepts only plain semver ranges', () => {
    for (const ok of [
      '1.2.3',
      '^1.2.3',
      '~1.2',
      '>=1.0.0 <2.0.0',
      '1.x',
      '*',
      '',
      '1.2.3 - 2.0.0',
      '^1 || ^2',
      '1.0.0-beta.1'
    ])
      expect({ spec: ok, plain: isPlainRange(ok) }).toEqual({ spec: ok, plain: true })
    for (const bad of [
      'latest',
      'npm:evil@1.0.0',
      'git+https://github.com/a/b.git',
      'git://github.com/a/b',
      'github:a/b',
      'a/b',
      'http://127.0.0.1:8080/x.tgz',
      'https://example.com/x.tgz',
      'file:../other',
      'file:./x.tgz',
      'link:../other',
      'workspace:*',
      './local',
      '../x.tgz',
      '1.0.0 || file:x'
    ])
      expect({ spec: bad, plain: isPlainRange(bad) }).toEqual({ spec: bad, plain: false })
  })

  it('refuses every dependency spec, override, resolution and lockfile entry that leaves the registry', () => {
    const specs = [
      'npm:x@1',
      'git+ssh://git@github.com/a/b.git',
      'http://10.0.0.1/x.tgz',
      'file:../x',
      'link:../x',
      'workspace:^',
      'a/b',
      'x.tgz'
    ]
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'])
      for (const spec of specs) {
        const dir = folderWith({ 'package.json': { name: 'p', [field]: { dep: spec } } })
        const problems = checkInstall({ folder: dir, program: 'npm', args: ['install'] }).join(' ')
        expect({ field, spec, problems }).toMatchObject({
          problems: expect.stringMatching(/not a plain version range/)
        })
        fs.rmSync(dir, { recursive: true, force: true })
      }
    const cases: Array<[Record<string, unknown>, RegExp]> = [
      [{ 'package.json': { overrides: { dep: 'file:../x' } } }, /overrides dep/],
      [{ 'package.json': { overrides: { a: { dep: 'git+https://x/y.git' } } } }, /overrides a > dep/],
      [{ 'package.json': { overrides: { dep: '$dep' } } }, /overrides dep/],
      [{ 'package.json': { resolutions: { dep: 'https://x/y.tgz' } } }, /resolutions dep/],
      [{ 'package.json': { pnpm: { overrides: { dep: 'link:../x' } } } }, /pnpm.overrides dep/],
      [{ 'package.json': { workspaces: ['packages/*'] } }, /workspaces/],
      [{ 'package.json': {}, '.npmrc': 'registry=http://127.0.0.1/' }, /\.npmrc/],
      [
        {
          'package.json': {},
          'package-lock.json': { packages: { '': {}, 'node_modules/x': { resolved: 'http://127.0.0.1/x.tgz' } } }
        },
        /resolved outside/
      ],
      [
        {
          'package.json': {},
          'package-lock.json': { packages: { 'node_modules/x': { link: true, resolved: '../x' } } }
        },
        /linked/
      ],
      [
        { 'package.json': {}, 'package-lock.json': { packages: { '../evil': { version: '1.0.0' } } } },
        /outside node_modules/
      ],
      [
        { 'package.json': {}, 'npm-shrinkwrap.json': { dependencies: { x: { version: 'file:../x' } } } },
        /not from the registry/
      ],
      [{ 'package.json': '{ broken' }, /could not be read/]
    ]
    for (const [files, reason] of cases) {
      const dir = folderWith(files)
      expect(checkInstall({ folder: dir, program: 'npm', args: ['install'] }).join(' ')).toMatch(reason)
      fs.rmSync(dir, { recursive: true, force: true })
    }
    const clean = folderWith({
      'package.json': {
        dependencies: { 'left-pad': '^1.3.0', '@scope/x': '~2.0.0' },
        overrides: { 'left-pad': '1.3.0' }
      },
      'package-lock.json': {
        packages: {
          '': {},
          'node_modules/left-pad': { resolved: 'https://registry.npmjs.org/left-pad/-/left-pad-1.3.0.tgz' }
        }
      }
    })
    expect(checkInstall({ folder: clean, program: 'npm', args: ['install', 'left-pad@^1.3.0', '@scope/x'] })).toEqual(
      []
    )
    expect(checkInstall({ folder: clean, program: 'npm', args: ['install', 'evil@npm:x'] }).join(' ')).toMatch(
      /not a package name/
    )
    expect(checkInstall({ folder: clean, program: 'npm', args: ['install', 'git+https://x/y.git'] }).join(' ')).toMatch(
      /not a package name/
    )
    expect(checkInstall({ folder: clean, program: 'pnpm', args: ['add', 'x'] }).join(' ')).toMatch(/only npm/)
    expect(checkInstall({ folder: clean, program: 'npm', args: ['exec', 'x'] }).join(' ')).toMatch(/not an install/)
    fs.rmSync(clean, { recursive: true, force: true })
  })

  it('drops every option of the request, script flags in any form, and puts --ignore-scripts last', () => {
    const args = installArgs([
      'install',
      '--ignore-scripts=false',
      '--no-ignore-scripts',
      '--foreground-scripts',
      '--registry=http://x',
      '-g',
      'left-pad'
    ])
    expect(args).toEqual(['install', 'left-pad', '--registry=https://registry.npmjs.org/', '--ignore-scripts'])
    expect(parsePackageArg('@scope/x@^1.0.0')).toEqual({ name: '@scope/x', range: '^1.0.0' })
  })

  it("keeps the person's npm settings out and turns scripts off in the environment too", () => {
    const env = installEnv({
      temp: '/t',
      nodeDir: '/n',
      platform: 'linux',
      source: {
        PATH: '/usr/bin',
        npm_config_ignore_scripts: 'false',
        NPM_CONFIG_REGISTRY: 'http://x',
        npm_config__authToken: token
      }
    })
    expect(env).toMatchObject({
      npm_config_ignore_scripts: 'true',
      npm_config_registry: 'https://registry.npmjs.org/',
      npm_config_userconfig: '/t/npmrc',
      npm_config_globalconfig: '/t/global-npmrc'
    })
    expect(env).not.toHaveProperty('NPM_CONFIG_REGISTRY')
    expect(JSON.stringify(env)).not.toContain(token)
  })

  it.skipIf(process.platform === 'win32')('finds links under node_modules that point outside the plugin folder', () => {
    const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-links-')))
    fs.mkdirSync(path.join(dir, 'p', 'node_modules', 'a'), { recursive: true })
    fs.symlinkSync(path.join(dir, 'p', 'node_modules', 'a'), path.join(dir, 'p', 'node_modules', 'inside'))
    fs.symlinkSync(os.tmpdir(), path.join(dir, 'p', 'node_modules', 'outside'))
    expect(linksOutside(path.join(dir, 'p'))).toEqual([path.join('node_modules', 'outside')])
    fs.rmSync(dir, { recursive: true, force: true })
  })
})

describe('what a run may read', () => {
  it('refuses the root, the home folder and anything above it', () => {
    const home = path.join(os.tmpdir(), 'fake-home')
    expect(() => checkReadRoots([path.parse(home).root], home)).toThrow(/too broad/)
    expect(() => checkReadRoots([home], home)).toThrow(/too broad/)
    expect(() => checkReadRoots([path.dirname(home)], home)).toThrow(/too broad/)
    expect(() => checkReadRoots([os.homedir()], home)).toThrow(/too broad/)
    expect(checkReadRoots([path.join(home, '.nvm', 'versions')], home)).toEqual([path.join(home, '.nvm', 'versions')])
  })

  it.skipIf(process.platform === 'win32')('grants only the node binary and the exact package folder of the CLI', () => {
    const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-fake-home-')))
    try {
      const prefix = path.join(home, '.nvm', 'versions', 'node', 'v26.0.0')
      const npmRoot = path.join(prefix, 'lib', 'node_modules', 'npm')
      fs.mkdirSync(path.join(prefix, 'bin'), { recursive: true })
      fs.mkdirSync(path.join(npmRoot, 'bin'), { recursive: true })
      fs.writeFileSync(path.join(prefix, 'bin', 'node'), '', { mode: 0o755 })
      fs.writeFileSync(path.join(npmRoot, 'package.json'), '{"name":"npm"}')
      fs.writeFileSync(path.join(npmRoot, 'bin', 'npm-cli.js'), '#!/usr/bin/env node\n', { mode: 0o755 })
      fs.symlinkSync(path.join(npmRoot, 'bin', 'npm-cli.js'), path.join(prefix, 'bin', 'npm'))
      const env = { PATH: path.join(prefix, 'bin'), HOME: home }
      const node = path.join(prefix, 'bin', 'node')
      expect(resolveCommand('node', ['--test'], { node, env, home }).read).toEqual([node])
      expect(resolveCommand('npm', ['test'], { node, env, home }).read).toEqual([node, npmRoot])

      const loose = path.join(home, 'bin')
      fs.mkdirSync(loose)
      fs.writeFileSync(path.join(home, 'package.json'), '{"name":"npm"}')
      fs.writeFileSync(path.join(home, 'npm-cli.js'), '', { mode: 0o755 })
      fs.symlinkSync(path.join(home, 'npm-cli.js'), path.join(loose, 'npm'))
      expect(() => resolveCommand('npm', ['test'], { node, env: { PATH: loose }, home })).toThrow(/too broad/)
    } finally {
      fs.rmSync(home, { recursive: true, force: true })
    }
  })
})

describe('the promise of the sandbox the person was shown', () => {
  it('refuses when the promised sandbox is gone and never falls back to none', () => {
    expect(chooseSandbox({ kind: 'macos' }, { kind: 'none', reason: 'broken' }).refuse).toMatch(/not available now/)
    expect(chooseSandbox({ kind: 'macos' }, { kind: 'macos' }).sandbox).toEqual({ kind: 'macos' })
    expect(chooseSandbox({ kind: 'none' }, { kind: 'bubblewrap' }).sandbox).toEqual({ kind: 'bubblewrap' })
    expect(chooseSandbox(undefined, { kind: 'none', reason: 'windows' }).sandbox?.kind).toBe('none')
  })

  it('makes the review page run refuse with 126 instead of running without the sandbox', async () => {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-promise-'))
    try {
      fs.writeFileSync(path.join(folder, 'marker.mjs'), "import fs from 'node:fs'\nfs.writeFileSync('ran.txt', 'x')\n")
      const run = createSandboxedRun(() => ({ kind: 'none', reason: 'broken' }))
      const result = await run({
        folder,
        program: 'node',
        args: ['marker.mjs'],
        timeoutMs: 30_000,
        promised: { kind: 'bubblewrap' }
      })
      expect(result.code).toBe(126)
      expect(result.stderr).toMatch(/not available now, so nothing runs/)
      expect(fs.existsSync(path.join(folder, 'ran.txt'))).toBe(false)
    } finally {
      fs.rmSync(folder, { recursive: true, force: true })
    }
  })
})

describe('the environment of a run', () => {
  const source = {
    PATH: '/usr/bin',
    HOME: '/Users/me',
    LANG: 'pl_PL.UTF-8',
    GITHUB_TOKEN: token,
    GIT_DIR: '/x/.git',
    NODE_OPTIONS: '--require /x/evil.js',
    AWS_SECRET_ACCESS_KEY: 'k',
    SSH_AUTH_SOCK: '/tmp/agent.sock'
  }

  it('keeps only the allowlist and points home and the temporary folder at the run folder', () => {
    const env = sandboxEnv({ temp: '/t/run', nodeDir: '/n/bin', platform: 'linux', source })
    expect(env).toMatchObject({
      HOME: '/t/run',
      TMPDIR: '/t/run',
      LANG: 'pl_PL.UTF-8',
      npm_config_cache: '/t/run/npm-cache'
    })
    expect(env.PATH.split(':')[0]).toBe('/n/bin')
    expect(env.NODE_OPTIONS).toBe('--max-old-space-size=2048')
    for (const key of ['GITHUB_TOKEN', 'GIT_DIR', 'AWS_SECRET_ACCESS_KEY', 'SSH_AUTH_SOCK'])
      expect(env).not.toHaveProperty(key)
    expect(JSON.stringify(env)).not.toContain(token)
  })

  it('keeps what Windows needs to start a program', () => {
    const env = sandboxEnv({
      temp: 'C:\\t\\run',
      nodeDir: 'C:\\node',
      platform: 'win32',
      source: { ...source, SYSTEMROOT: 'C:\\Windows', PathExt: '.EXE;.CMD' }
    })
    expect(env).toMatchObject({ SystemRoot: 'C:\\Windows', PATHEXT: '.EXE;.CMD', USERPROFILE: 'C:\\t\\run' })
    expect(env.PATH).toBe('C:\\node;C:\\Windows\\System32;C:\\Windows')
  })
})

describe('detecting the sandbox', () => {
  it('names none on Windows', () => {
    expect(detectSandbox({ platform: 'win32' })).toEqual({ kind: 'none', reason: 'windows' })
  })

  it('uses sandbox-exec on macOS only when a probe run works', () => {
    expect(detectSandbox({ platform: 'darwin', exists: () => true, probe: () => true }).kind).toBe('macos')
    expect(detectSandbox({ platform: 'darwin', exists: () => true, probe: () => false })).toEqual({
      kind: 'none',
      reason: 'broken'
    })
    expect(detectSandbox({ platform: 'darwin', exists: () => false })).toEqual({ kind: 'none', reason: 'missing' })
  })

  it('uses bubblewrap on Linux when it is installed and works, and says why not otherwise', () => {
    const find = findBwrap
    expect(detectSandbox({ platform: 'linux', find, probe: () => true })).toMatchObject({
      kind: 'bubblewrap',
      tool: '/usr/bin/bwrap'
    })
    expect(detectSandbox({ platform: 'linux', find, probe: () => false })).toEqual({ kind: 'none', reason: 'broken' })
    expect(detectSandbox({ platform: 'linux', find: () => undefined })).toEqual({ kind: 'none', reason: 'missing' })
    expect(detectSandbox({ platform: 'freebsd' })).toEqual({ kind: 'none', reason: 'unsupported' })
  })

  it('knows an install step from a test run', () => {
    expect(isInstall('npm', ['install', 'left-pad'])).toBe(true)
    expect(isInstall('npm', ['ci'])).toBe(true)
    expect(isInstall('yarn', [])).toBe(true)
    expect(isInstall('npm', ['test'])).toBe(false)
    expect(isInstall('node', ['--test'])).toBe(false)
  })
})

describe('the guard rewrite of an asked command', () => {
  const rules = { folder: '/data/ext/counter', network: true }
  const prefix = ['node', '/app/hooks/plugin-sandbox-run.mjs', '/data/builds/counter/guard.json']
  const run = 'node /app/hooks/plugin-sandbox-run.mjs /data/builds/counter/guard.json'

  it('puts the runner in front of every part that runs code and leaves the rest', () => {
    expect(wrapCommand(rules, 'node --test', rules.folder, prefix)).toBe(`${run} node --test`)
    expect(wrapCommand(rules, 'cd test && node --test 2>&1 | head -n 20', rules.folder, prefix)).toBe(
      `cd test && ${run} node --test | head -n 20`
    )
    expect(wrapCommand(rules, 'ls; npm test', rules.folder, prefix)).toBe(`ls ; ${run} npm test`)
    expect(wrapCommand(rules, 'node "my file.mjs"', rules.folder, prefix)).toBe(`${run} node 'my file.mjs'`)
    expect(wrapCommand(rules, 'npm install left-pad', rules.folder, prefix)).toBe(`${run} npm install left-pad`)
  })

  it('quotes paths with spaces and gives nothing back for a refused line', () => {
    expect(wrapCommand(rules, 'node --test', rules.folder, ['node', '/A B/run.mjs', '/g.json'])).toBe(
      "node '/A B/run.mjs' /g.json node --test"
    )
    expect(wrapCommand(rules, 'git status', rules.folder, prefix)).toBeUndefined()
    expect(wrapCommand(rules, 'node --test; rm -rf x', rules.folder, prefix)).toBeUndefined()
  })
})

const PROBE = `
import fs from 'node:fs'
import net from 'node:net'
const [home, parent, port, lan] = process.argv.slice(2)
const out = {}
const attempt = (key, fn) => {
  try {
    fn()
    out[key] = 'ok'
  } catch (error) {
    out[key] = error.code || String(error)
  }
}
attempt('inside', () => fs.writeFileSync('inside.txt', 'x'))
attempt('temp', () => fs.writeFileSync(process.env.TMPDIR + '/t.txt', 'x'))
attempt('home', () => fs.writeFileSync(home + '/sandbox-probe', 'x'))
attempt('parent', () => fs.writeFileSync(parent + '/escape.txt', 'x'))
attempt('ssh', () => fs.readFileSync(home + '/.ssh/id_ed25519', 'utf8'))
const connect = (host, at) =>
  new Promise((resolve) => {
    const socket = net.connect({ host, port: at, timeout: 4000 })
    socket.on('connect', () => {
      socket.destroy()
      resolve('ok')
    })
    socket.on('error', (error) => resolve(error.code || 'error'))
    socket.on('timeout', () => {
      socket.destroy()
      resolve('timeout')
    })
  })
out.local = await connect('127.0.0.1', Number(port))
out.remote = await connect('1.1.1.1', 443)
out.lan = lan ? await connect(lan, Number(port)) : 'no address'
out.env = Object.keys(process.env)
console.log(JSON.stringify(out))
`

const lanAddress = (): string =>
  Object.values(os.networkInterfaces())
    .flat()
    .find((a) => a && a.family === 'IPv4' && !a.internal)?.address ?? ''

describe('real runs', () => {
  let base = ''
  let folder = ''
  let home = ''
  let server: net.Server
  let port = 0

  beforeAll(async () => {
    base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-sandbox-test-')))
    folder = path.join(base, 'probe-plugin')
    home = path.join(base, 'home')
    fs.mkdirSync(path.join(folder, 'test'), { recursive: true })
    fs.mkdirSync(path.join(home, '.ssh'), { recursive: true })
    fs.writeFileSync(path.join(home, '.ssh', 'id_ed25519'), 'not a real key')
    fs.writeFileSync(path.join(folder, 'probe.mjs'), PROBE)
    fs.writeFileSync(
      path.join(folder, 'test', 'a.test.mjs'),
      "import test from 'node:test'\nimport assert from 'node:assert'\ntest('adds', () => assert.equal(1 + 1, 2))\n"
    )
    server = net.createServer((socket) => {
      socket.on('error', () => undefined)
      socket.end('reached')
    })
    await new Promise<void>((resolve) => server.listen(0, '0.0.0.0', resolve))
    port = (server.address() as net.AddressInfo).port
  })

  afterAll(async () => {
    await new Promise((resolve) => server.close(resolve))
    fs.rmSync(base, { recursive: true, force: true })
  })

  const probe = async (sandbox = here) => {
    const env = { ...process.env, HOME: home, GITHUB_TOKEN: token, GIT_DIR: '/x', NODE_OPTIONS: '--no-warnings' }
    const result = await runSandboxed({
      folder,
      program: 'node',
      args: ['probe.mjs', home, base, String(port), lanAddress()],
      sandbox,
      env,
      node: process.execPath,
      timeoutMs: 60_000
    })
    expect({ code: result.code, stderr: result.stderr }).toMatchObject({ code: 0 })
    return JSON.parse(result.stdout.trim().split('\n').at(-1) ?? '{}') as Record<string, string | string[]>
  }

  it.skipIf(here.kind === 'none')(`confines a plugin script (${here.kind})`, async () => {
    const out = await probe()
    expect(out.inside).toBe('ok')
    expect(out.temp).toBe('ok')
    expect(fs.readFileSync(path.join(folder, 'inside.txt'), 'utf8')).toBe('x')
    expect(out.ssh).not.toBe('ok')
    expect(out.local).not.toBe('ok')
    expect(out.remote).not.toBe('ok')
    expect(out.lan).not.toBe('ok')
    expect(fs.existsSync(path.join(home, 'sandbox-probe'))).toBe(false)
    expect(fs.existsSync(path.join(base, 'escape.txt'))).toBe(false)
    const refused =
      here.kind === 'macos'
        ? {
            home: 'EPERM',
            parent: 'EPERM',
            ssh: 'EPERM',
            local: 'EPERM',
            remote: 'EPERM',
            lan: lanAddress() ? 'EPERM' : 'no address'
          }
        : {}
    expect(out).toMatchObject(refused)
    process.stdout.write(`plugin sandbox probe (${here.kind}): ${JSON.stringify({ ...out, env: undefined })}\n`)
  })

  it.skipIf(here.kind === 'none')(`runs the plugin's tests inside the sandbox (${here.kind})`, async () => {
    const result = await runSandboxed({
      folder,
      program: 'node',
      args: ['--test'],
      sandbox: here,
      node: process.execPath,
      timeoutMs: 60_000
    })
    expect({ code: result.code, stderr: result.stderr }).toMatchObject({ code: 0 })
    expect(result.stdout).toMatch(/pass 1/)
  })

  it('passes no secret of the person into a run on any system', async () => {
    const out = await probe({ kind: 'none', reason: 'unsupported' })
    expect(out.inside).toBe('ok')
    const keys = out.env as string[]
    for (const key of ['GITHUB_TOKEN', 'GIT_DIR', 'SSH_AUTH_SOCK']) expect(keys).not.toContain(key)
  })

  it('kills the whole process tree on a timeout', async () => {
    const marker = path.join(folder, 'late.txt')
    fs.writeFileSync(
      path.join(folder, 'spawner.mjs'),
      [
        "import { spawn } from 'node:child_process'",
        `const late = ${JSON.stringify(`setTimeout(() => require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x'), 3000)`)}`,
        "spawn(process.execPath, ['-e', late], { stdio: 'ignore' })",
        'setInterval(() => {}, 1000)'
      ].join('\n')
    )
    const started = Date.now()
    const result = await runSandboxed({
      folder,
      program: 'node',
      args: ['spawner.mjs'],
      sandbox: { kind: 'none', reason: 'unsupported' },
      node: process.execPath,
      timeoutMs: 1000
    })
    expect(result.timedOut).toBe(true)
    expect(result.code).toBe(124)
    expect(Date.now() - started).toBeLessThan(2900)
    await new Promise((resolve) => setTimeout(resolve, 3500))
    expect(fs.existsSync(marker)).toBe(false)
  })

  it('runs an install from a registry without any script, whatever the request says', async () => {
    const work = path.join(base, 'registry')
    const dep = path.join(work, 'dep')
    const marker = path.join(work, 'postinstall-ran.txt')
    fs.mkdirSync(dep, { recursive: true })
    const script = `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'x')`
    fs.writeFileSync(path.join(dep, 'install.js'), script)
    fs.writeFileSync(
      path.join(dep, 'package.json'),
      JSON.stringify({
        name: 'scripted-dep',
        version: '1.0.0',
        scripts: { postinstall: 'node install.js', preinstall: 'node install.js' }
      })
    )
    const packed = spawnSync(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['pack', '--pack-destination', work, '--ignore-scripts'],
      {
        cwd: dep,
        encoding: 'utf8',
        shell: process.platform === 'win32'
      }
    )
    expect({ status: packed.status, stderr: packed.stderr }).toMatchObject({ status: 0 })
    const tgz = fs.readFileSync(path.join(work, 'scripted-dep-1.0.0.tgz'))
    const { createHash } = await import('node:crypto')
    const registry = http.createServer((request, response) => {
      const at = `http://127.0.0.1:${(registry.address() as net.AddressInfo).port}`
      if (request.url?.endsWith('.tgz')) {
        response.end(tgz)
        return
      }
      response.setHeader('content-type', 'application/json')
      response.end(
        JSON.stringify({
          name: 'scripted-dep',
          'dist-tags': { latest: '1.0.0' },
          versions: {
            '1.0.0': {
              name: 'scripted-dep',
              version: '1.0.0',
              scripts: { postinstall: 'node install.js', preinstall: 'node install.js' },
              dist: {
                tarball: `${at}/scripted-dep/-/scripted-dep-1.0.0.tgz`,
                shasum: createHash('sha1').update(tgz).digest('hex'),
                integrity: `sha512-${createHash('sha512').update(tgz).digest('base64')}`
              }
            }
          }
        })
      )
    })
    await new Promise<void>((resolve) => registry.listen(0, '127.0.0.1', resolve))
    const plugin = path.join(work, 'plugin')
    fs.mkdirSync(plugin)
    fs.writeFileSync(
      path.join(plugin, 'package.json'),
      JSON.stringify({ name: 'plugin', version: '1.0.0', scripts: { postinstall: 'node ../dep/install.js' } })
    )
    const result = await runInstall({
      folder: plugin,
      program: 'npm',
      args: ['install', 'scripted-dep@^1.0.0', '--ignore-scripts=false', '--foreground-scripts'],
      env: { ...process.env, npm_config_ignore_scripts: 'false', NPM_CONFIG_IGNORE_SCRIPTS: 'false' },
      registry: `http://127.0.0.1:${(registry.address() as net.AddressInfo).port}/`,
      timeoutMs: 120_000
    })
    await new Promise((resolve) => registry.close(resolve))
    expect({ code: result.code, stderr: result.stderr }).toMatchObject({ code: 0 })
    expect(fs.existsSync(path.join(plugin, 'node_modules', 'scripted-dep', 'package.json'))).toBe(true)
    expect(fs.existsSync(marker)).toBe(false)
  }, 180_000)

  it('refuses an install inside the sandbox runner when the build did not allow installs', () => {
    const rules = path.join(base, 'guard-no-install.json')
    fs.writeFileSync(rules, JSON.stringify({ folder, network: false, sandbox: here }))
    const result = spawnSync(process.execPath, [RUNNER, rules, 'npm', 'install', 'left-pad'], {
      cwd: folder,
      encoding: 'utf8',
      timeout: 30_000
    })
    expect(result.status).toBe(126)
    expect(result.stderr).toMatch(/installs are not allowed/)
  })

  it('refuses a run outside the plugin folder', async () => {
    const result = await runSandboxed({ folder, cwd: base, program: 'node', args: ['probe.mjs'], sandbox: here })
    expect(result.code).toBe(126)
  })

  it('refuses to run when the sandbox the person was told about is not there', () => {
    const rules = path.join(base, 'guard.json')
    const other = here.kind === 'macos' ? 'bubblewrap' : 'macos'
    fs.writeFileSync(rules, JSON.stringify({ folder, network: false, sandbox: { kind: other } }))
    const result = spawnSync(process.execPath, [RUNNER, rules, 'node', 'probe.mjs', home, base, String(port)], {
      cwd: folder,
      encoding: 'utf8',
      timeout: 30_000
    })
    expect(result.status).toBe(126)
    expect(result.stderr).toMatch(/not available now, so nothing runs/)
  })

  it('runs an approved command through the build runner and says which protection applied', () => {
    const rules = path.join(base, 'guard.json')
    fs.writeFileSync(rules, JSON.stringify({ folder, network: false, sandbox: here }))
    const result = spawnSync(process.execPath, [RUNNER, rules, 'node', '--test'], {
      cwd: folder,
      encoding: 'utf8',
      timeout: 60_000
    })
    expect({ status: result.status, stderr: result.stderr }).toMatchObject({ status: 0 })
    expect(result.stderr).toContain(LABEL[here.kind])
    expect(result.stdout).toMatch(/pass 1/)
  })
})
