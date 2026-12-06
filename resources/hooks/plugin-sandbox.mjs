/*
 * The operating-system sandbox around a run of a plugin's own code (.docs/adr/0005-extension-runtime-and-review.md):
 * the tests and node runs the person approves while an agent builds a plugin, the "Run the plugin's tests" button of
 * the review page and, when the person allowed it, a package install. detectSandbox names the protection this machine
 * gives and checks that it really works: macOS gets sandbox-exec with a profile written here (deny by default; read
 * only the system paths node needs, the package manager library trees, the node binary and the exact package folder
 * of a package manager; read and write only the plugin folder and a fresh temporary folder of the run; start only
 * node, and for a package manager's scripts also the system shell; no network, and for an allowed install outbound
 * network with this machine's loopback denied), Linux gets bubblewrap (the system read-only, the plugin and the run
 * folder writable, new pid, ipc, uts and network namespaces, dying with its parent, an address space cap through
 * prlimit when it is there; an allowed install runs inside pasta, whose namespace has no route to the host's loopback
 * and no port forwarding, and is refused when pasta is missing or does not work), and Windows, or a Linux without a
 * working bwrap, gets none, which the callers state to the person before anything runs. Every install runs with
 * --ignore-scripts, so no plugin code ever runs with the network. Every run starts with an allowlisted environment (no
 * tokens, no GIT_* or NODE_OPTIONS of the person, HOME and the temporary folder pointed at the run folder, the npm
 * cache and config there too), a node heap limit, a time limit, and the whole process group (the whole tree on
 * Windows) is killed on a timeout and after the run. The sandbox never fails open: a read or write root that is the
 * file system root, the home folder or a folder above it, a path the profile cannot name safely, or a promised
 * sandbox that is gone at the moment of the run (chooseSandbox) refuses the run. The module is plain JavaScript with
 * Node built-ins only, so the build guard's runner (plugin-sandbox-run.mjs) uses it with any Node and the app's
 * TypeScript reuses it.
 */
import { spawn, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export const RUN_TIMEOUT_MS = 120_000
export const INSTALL_TIMEOUT_MS = 600_000
export const HEAP_MB = 2048
export const ADDRESS_SPACE_MB = 16_384
export const OUTPUT_LIMIT = 512 * 1024

export const SANDBOX_LABEL = {
  macos: 'Sandbox: macOS profile',
  bubblewrap: 'Sandbox: bubblewrap',
  none: 'No sandbox on this system'
}

const MAC_SYSTEM_READ = [
  '/System',
  '/usr/lib',
  '/usr/share',
  '/usr/bin',
  '/bin',
  '/Library/Apple',
  '/Library/Preferences',
  '/private/var/db/timezone',
  '/private/var/db/dyld',
  '/private/etc/ssl',
  '/dev',
  '/opt/homebrew/Cellar',
  '/opt/homebrew/opt',
  '/opt/homebrew/etc/openssl@3',
  '/usr/local/etc/openssl@3',
  '/usr/local/Cellar',
  '/usr/local/opt',
  '/opt/local/lib'
]
const MAC_SYSTEM_FILES = [
  '/',
  '/private/etc/hosts',
  '/private/etc/resolv.conf',
  '/private/etc/services',
  '/private/etc/protocols',
  '/private/etc/localtime',
  '/private/etc/passwd',
  '/private/etc/group'
]
const MAC_SHELLS = ['/bin/sh', '/bin/bash', '/bin/zsh', '/bin/dash', '/usr/bin/env']
const MAC_LOOKUPS = [
  'com.apple.system.opendirectoryd.libinfo',
  'com.apple.system.notification_center',
  'com.apple.logd'
]
const MAC_NET_LOOKUPS = [
  'com.apple.dnssd.service',
  'com.apple.SystemConfiguration.configd',
  'com.apple.SystemConfiguration.DNSConfiguration',
  'com.apple.trustd',
  'com.apple.trustd.agent'
]
const LINUX_SYSTEM = ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/libx32', '/opt/hostedtoolcache']
const LINUX_ETC = [
  '/etc/resolv.conf',
  '/etc/hosts',
  '/etc/nsswitch.conf',
  '/etc/host.conf',
  '/etc/gai.conf',
  '/etc/passwd',
  '/etc/group',
  '/etc/localtime',
  '/etc/ld.so.cache',
  '/etc/ld.so.conf',
  '/etc/ld.so.conf.d',
  '/etc/alternatives',
  '/etc/ssl',
  '/etc/ca-certificates',
  '/etc/pki',
  '/etc/crypto-policies'
]
const KEEP_ENV = [
  'npm_config_fetch_retries',
  'LANG',
  'LANGUAGE',
  'LC_ALL',
  'LC_CTYPE',
  'LC_MESSAGES',
  'TERM',
  'TZ',
  'NO_COLOR',
  'FORCE_COLOR',
  'CI'
]
const KEEP_WINDOWS_ENV = [
  'SystemRoot',
  'SystemDrive',
  'windir',
  'ComSpec',
  'PATHEXT',
  'NUMBER_OF_PROCESSORS',
  'PROCESSOR_ARCHITECTURE',
  'OS'
]
const INSTALL_SUBCOMMANDS = {
  npm: ['install', 'i', 'ci', 'add'],
  pnpm: ['install', 'i', 'add'],
  yarn: ['install', 'add'],
  bun: ['install', 'add']
}
const SCRIPT_RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'bun'])
export const PASTA_ARGS = [
  '--quiet',
  '--config-net',
  '--no-map-gw',
  '--dns-forward',
  '169.254.53.53',
  '-t',
  'none',
  '-u',
  'none',
  '-T',
  'none',
  '-U',
  'none'
]
export const PASTA_DNS = '169.254.53.53'
export const NO_ROUTE =
  'an install needs the network, and on Linux the sandbox gives it only through pasta (the passt package), which keeps this machine and its local services out of reach; install passt, or install the dependency yourself'

export const withoutScripts = (program, args) =>
  isInstall(program, args) && !args.includes('--ignore-scripts') ? [...args, '--ignore-scripts'] : args

export function isInstall(program, args) {
  const name = path.basename(String(program)).replace(/\.(?:exe|cmd)$/i, '')
  const sub = args.find((w) => !String(w).startsWith('-'))
  if (!Object.hasOwn(INSTALL_SUBCOMMANDS, name)) return false
  return sub === undefined ? name === 'yarn' : INSTALL_SUBCOMMANDS[name].includes(sub)
}

const realOr = (p) => {
  try {
    return fs.realpathSync.native(p)
  } catch {
    return path.resolve(p)
  }
}

export function whichSync(program, env = process.env, platform = process.platform) {
  const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
  const dirs = String(env[pathKey] ?? '')
    .split(platform === 'win32' ? ';' : ':')
    .filter(Boolean)
  const exts =
    platform === 'win32'
      ? [
          '',
          ...String(env.PATHEXT ?? '.EXE;.CMD;.BAT;.COM')
            .split(';')
            .map((e) => e.toLowerCase())
        ]
      : ['']
  for (const dir of dirs)
    for (const ext of exts) {
      const file = path.join(dir, program + ext)
      try {
        if (fs.statSync(file).isFile()) {
          if (platform !== 'win32') fs.accessSync(file, fs.constants.X_OK)
          return file
        }
      } catch {
        continue
      }
    }
  return undefined
}

const probeRun = (file, args) => {
  try {
    return spawnSync(file, args, { timeout: 10_000, stdio: 'ignore', windowsHide: true }).status === 0
  } catch {
    return false
  }
}

export function detectSandbox({
  platform = process.platform,
  find = (name) => whichSync(name),
  exists = (p) => fs.existsSync(p),
  probe = probeRun
} = {}) {
  if (platform === 'win32') return { kind: 'none', reason: 'windows' }
  if (platform === 'darwin') {
    const tool = '/usr/bin/sandbox-exec'
    if (!exists(tool)) return { kind: 'none', reason: 'missing' }
    const works = probe(tool, ['-p', '(version 1)(allow default)(deny network*)', '/usr/bin/true'])
    return works ? { kind: 'macos', tool } : { kind: 'none', reason: 'broken' }
  }
  if (platform === 'linux') {
    const tool = find('bwrap')
    if (!tool) return { kind: 'none', reason: 'missing' }
    const truth = find('true') ?? '/bin/true'
    const works = probe(tool, [
      '--ro-bind',
      '/',
      '/',
      '--dev',
      '/dev',
      '--proc',
      '/proc',
      '--unshare-net',
      '--unshare-pid',
      '--die-with-parent',
      truth
    ])
    if (!works) return { kind: 'none', reason: 'broken' }
    const pasta = find('pasta')
    const routed =
      pasta &&
      probe(pasta, [
        ...PASTA_ARGS,
        '--',
        tool,
        '--ro-bind',
        '/',
        '/',
        '--dev',
        '/dev',
        '--proc',
        '/proc',
        '--unshare-pid',
        '--die-with-parent',
        truth
      ])
    return { kind: 'bubblewrap', tool, prlimit: find('prlimit'), ...(routed ? { pasta } : {}) }
  }
  return { kind: 'none', reason: 'unsupported' }
}

const unsafeChar = (c) => c === '"' || c === '\\' || c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127

const sbplString = (p) => {
  const text = String(p)
  if (!text.startsWith('/') || [...text].some(unsafeChar))
    throw new Error(`the sandbox profile cannot name this path safely: ${JSON.stringify(text)}`)
  return `"${text}"`
}

const unique = (list) => [...new Set(list.filter(Boolean))]
const subpaths = (list) => list.map((p) => `(subpath ${sbplString(p)})`).join(' ')
const literals = (list) => list.map((p) => `(literal ${sbplString(p)})`).join(' ')
const keepTail = (text, chunk) => (text + chunk).slice(-OUTPUT_LIMIT)

export function macProfile({ folder, temp, read = [], exec = [], execDirs = [], network = false }) {
  const lines = [
    '(version 1)',
    '(deny default)',
    '(allow process-fork)',
    `(allow process-exec ${literals(unique(exec))})`,
    ...(execDirs.length ? [`(allow process-exec ${subpaths(unique(execDirs))})`] : []),
    '(allow signal (target same-sandbox))',
    '(allow sysctl-read)',
    '(allow file-read-metadata)',
    `(allow file-read* ${subpaths(unique([...MAC_SYSTEM_READ, ...read]))})`,
    `(allow file-read* ${literals(MAC_SYSTEM_FILES)})`,
    `(allow file-read* file-write* ${subpaths(unique([folder, temp]))})`,
    '(allow file-write-data (literal "/dev/null") (literal "/dev/zero") (literal "/dev/tty") (literal "/dev/dtracehelper"))',
    '(allow file-ioctl (literal "/dev/tty") (literal "/dev/dtracehelper"))',
    `(allow mach-lookup ${MAC_LOOKUPS.map((n) => `(global-name "${n}")`).join(' ')})`,
    '(allow ipc-posix-shm-read-data (ipc-posix-name "apple.shm.notification_center"))',
    '(allow system-socket (socket-domain AF_UNIX))',
    `(allow network-bind network-outbound network-inbound (local unix-socket ${subpaths([folder, temp])}) (remote unix-socket ${subpaths([folder, temp])}))`
  ]
  if (network)
    lines.push(
      '(allow system-socket)',
      '(allow network-outbound (remote ip))',
      '(deny network-outbound (remote ip "localhost:*"))',
      '(allow network-outbound (literal "/private/var/run/mDNSResponder"))',
      `(allow mach-lookup ${MAC_NET_LOOKUPS.map((n) => `(global-name "${n}")`).join(' ')})`,
      `(allow file-read* ${subpaths(['/private/var/db/mds', '/Library/Keychains', '/System/Library/Keychains'])})`
    )
  return `${lines.join('\n')}\n`
}

export function bwrapArgs({ folder, temp, cwd, read = [], routed = false, exists = (p) => fs.existsSync(p) }) {
  const args = [
    '--die-with-parent',
    '--new-session',
    '--unshare-pid',
    '--unshare-ipc',
    '--unshare-uts',
    '--unshare-cgroup-try'
  ]
  if (!routed) args.push('--unshare-net')
  for (const p of LINUX_SYSTEM) args.push('--ro-bind-try', p, p)
  for (const p of LINUX_ETC) if (!(routed && p === '/etc/resolv.conf')) args.push('--ro-bind-try', p, p)
  if (routed) args.push('--ro-bind', path.join(temp, 'resolv.conf'), '/etc/resolv.conf')
  args.push('--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp')
  for (const p of unique(read))
    if (!LINUX_SYSTEM.some((s) => p === s || p.startsWith(`${s}/`)) && exists(p)) args.push('--ro-bind', p, p)
  args.push('--bind', temp, temp, '--bind', folder, folder, '--chdir', cwd)
  return args
}

export function sandboxEnv({ temp, nodeDir, platform = process.platform, source = process.env, heapMb = HEAP_MB }) {
  const env = {}
  const keep = platform === 'win32' ? [...KEEP_ENV, ...KEEP_WINDOWS_ENV] : KEEP_ENV
  for (const key of Object.keys(source)) {
    const wanted = keep.find((k) => (platform === 'win32' ? k.toUpperCase() === key.toUpperCase() : k === key))
    if (wanted && source[key] !== undefined) env[wanted] = source[key]
  }
  const root = env.SystemRoot ?? 'C:\\Windows'
  const system =
    platform === 'win32'
      ? [path.win32.join(root, 'System32'), root]
      : ['/usr/local/bin', '/usr/bin', '/bin', '/usr/sbin', '/sbin']
  const join = platform === 'win32' ? path.win32.join : path.posix.join
  Object.assign(env, {
    PATH: unique([nodeDir, ...system]).join(platform === 'win32' ? ';' : ':'),
    HOME: temp,
    TMPDIR: temp,
    TMP: temp,
    TEMP: temp,
    XDG_CACHE_HOME: join(temp, '.cache'),
    XDG_CONFIG_HOME: join(temp, '.config'),
    npm_config_cache: join(temp, 'npm-cache'),
    npm_config_userconfig: join(temp, 'npmrc'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
    NODE_OPTIONS: `--max-old-space-size=${heapMb}`
  })
  if (platform === 'win32') Object.assign(env, { USERPROFILE: temp, APPDATA: temp, LOCALAPPDATA: temp })
  return env
}

const WINDOWS_CLI = {
  npm: ['node_modules/npm/bin/npm-cli.js'],
  pnpm: ['node_modules/pnpm/bin/pnpm.cjs', 'node_modules/corepack/dist/pnpm.js'],
  yarn: ['node_modules/yarn/bin/yarn.js', 'node_modules/corepack/dist/yarn.js']
}

const packageRoot = (file, name) => {
  let at = path.dirname(file)
  for (let i = 0; i < 4; i++) {
    try {
      const pkg = JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8'))
      if (pkg.name === name || path.basename(at) === name) return at
    } catch {
      at = path.dirname(at)
      continue
    }
    at = path.dirname(at)
  }
  throw new Error(`the package folder of ${name} was not found next to ${file}, so it is not run`)
}

const accountHome = () => {
  try {
    return os.userInfo().homedir
  } catch {
    return os.homedir()
  }
}

export function checkReadRoots(roots, home = os.homedir()) {
  const homes = unique([home, os.homedir(), accountHome()]).map(realOr)
  for (const root of roots) {
    const at = path.resolve(root)
    const parent = at.endsWith(path.sep) ? at : at + path.sep
    if (at === path.parse(at).root || homes.some((h) => at === h || h.startsWith(parent)))
      throw new Error(`the sandbox would let the run reach ${at}, which is too broad, so it is not run`)
  }
  return roots
}

const isNodeScript = (file) => {
  if (/\.(?:c|m)?js$/i.test(file)) return true
  try {
    const fd = fs.openSync(file, 'r')
    const head = Buffer.alloc(128)
    fs.readSync(fd, head, 0, 128, 0)
    fs.closeSync(fd)
    const line = head.toString('utf8').split('\n')[0]
    return line.startsWith('#!') && /\bnode\b/.test(line)
  } catch {
    return false
  }
}

export function resolveCommand(program, args, { node, platform = process.platform, env = process.env, home } = {}) {
  const nodeFile = realOr(node ?? whichSync('node', env, platform) ?? process.execPath)
  const done = (command) => ({ ...command, read: checkReadRoots(command.read, home) })
  const name = path.basename(String(program)).replace(/\.(?:exe|cmd)$/i, '')
  if (name === 'node') return done({ argv: [nodeFile, ...args], node: nodeFile, read: [nodeFile], exec: [nodeFile] })
  const found = whichSync(name, env, platform)
  if (!found) throw new Error(`${name} was not found on the PATH`)
  const real = realOr(found)
  if (platform === 'win32' && /\.(?:cmd|bat|ps1)$/i.test(found)) {
    const cli = (WINDOWS_CLI[name] ?? [])
      .map((rel) => path.join(path.dirname(found), rel))
      .find((f) => fs.existsSync(f))
    if (!cli) throw new Error(`${name} can only be started through a shell here, so it is not run`)
    return done({
      argv: [nodeFile, cli, ...args],
      node: nodeFile,
      read: [nodeFile, packageRoot(cli, name)],
      exec: [nodeFile]
    })
  }
  const shells = SCRIPT_RUNNERS.has(name) ? MAC_SHELLS : []
  if (isNodeScript(real))
    return done({
      argv: [nodeFile, real, ...args],
      node: nodeFile,
      read: [nodeFile, packageRoot(real, name)],
      exec: [nodeFile, ...shells]
    })
  return done({ argv: [real, ...args], node: nodeFile, read: [nodeFile, real], exec: [nodeFile, real, ...shells] })
}

export function chooseSandbox(promised, fresh) {
  const kind = promised && typeof promised.kind === 'string' ? promised.kind : 'none'
  if (kind !== 'none' && fresh.kind !== kind)
    return { refuse: `the ${kind} sandbox you were told about is not available now, so nothing runs` }
  return { sandbox: fresh }
}

export function planRun({
  sandbox,
  folder,
  temp,
  cwd = folder,
  program,
  args = [],
  network = false,
  platform = process.platform,
  env = process.env,
  node,
  heapMb = HEAP_MB,
  addressSpaceMb = ADDRESS_SPACE_MB,
  home
}) {
  const install = isInstall(program, args)
  const online = network && install
  const command = resolveCommand(program, withoutScripts(program, args), { node, platform, env, home })
  const nodeDir = path.dirname(command.node)
  const runEnv = sandboxEnv({ temp, nodeDir, platform, source: env, heapMb })
  if (sandbox.kind === 'macos') {
    const scripts = command.exec.some((e) => MAC_SHELLS.includes(e))
    const profile = macProfile({
      folder,
      temp,
      read: command.read,
      exec: command.exec,
      execDirs: scripts ? [path.join(folder, 'node_modules', '.bin')] : [],
      network: online
    })
    return { file: sandbox.tool ?? '/usr/bin/sandbox-exec', args: ['-p', profile, ...command.argv], env: runEnv, cwd }
  }
  if (sandbox.kind === 'bubblewrap') {
    if (online && !sandbox.pasta) throw new Error(NO_ROUTE)
    const limit = sandbox.prlimit ? [sandbox.prlimit, `--as=${addressSpaceMb * 1024 * 1024}`, '--'] : []
    const inner = [
      ...bwrapArgs({ folder, temp, cwd, read: command.read, routed: online }),
      '--',
      ...limit,
      ...command.argv
    ]
    if (online) {
      fs.writeFileSync(path.join(temp, 'resolv.conf'), `nameserver ${PASTA_DNS}\n`)
      return { file: sandbox.pasta, args: [...PASTA_ARGS, '--', sandbox.tool ?? 'bwrap', ...inner], env: runEnv, cwd }
    }
    return { file: sandbox.tool ?? 'bwrap', args: inner, env: runEnv, cwd }
  }
  return { file: command.argv[0], args: command.argv.slice(1), env: runEnv, cwd }
}

export function killTree(child, platform = process.platform) {
  if (!child.pid) return
  if (platform === 'win32') {
    try {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    } catch {
      child.kill('SIGKILL')
    }
    return
  }
  try {
    process.kill(-child.pid, 'SIGKILL')
  } catch {
    try {
      child.kill('SIGKILL')
    } catch {
      return
    }
  }
}

export function runPlan(
  plan,
  { timeoutMs = RUN_TIMEOUT_MS, stdio = 'pipe', platform = process.platform, onChild } = {}
) {
  return new Promise((resolve) => {
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let child
    try {
      child = spawn(plan.file, plan.args, {
        cwd: plan.cwd,
        env: plan.env,
        detached: platform !== 'win32',
        stdio: stdio === 'inherit' ? ['ignore', 'inherit', 'inherit'] : ['ignore', 'pipe', 'pipe'],
        windowsHide: true
      })
    } catch (error) {
      resolve({ code: 127, stdout: '', stderr: error instanceof Error ? error.message : String(error), timedOut })
      return
    }
    onChild?.(child)
    child.stdout?.on('data', (chunk) => (stdout = keepTail(stdout, chunk)))
    child.stderr?.on('data', (chunk) => (stderr = keepTail(stderr, chunk)))
    const timer = setTimeout(() => {
      timedOut = true
      killTree(child, platform)
    }, timeoutMs)
    child.on('error', (error) => {
      clearTimeout(timer)
      resolve({ code: 127, stdout, stderr: stderr + error.message, timedOut })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      if (platform !== 'win32') killTree(child, platform)
      resolve({ code: timedOut ? 124 : (code ?? 1), stdout, stderr, timedOut })
    })
  })
}

export function makeRunFolder() {
  return realOr(fs.mkdtempSync(path.join(os.tmpdir(), 'skribly-plugin-run-')))
}

export async function runSandboxed({
  folder,
  cwd,
  program,
  args = [],
  network = false,
  sandbox = detectSandbox(),
  timeoutMs,
  stdio = 'pipe',
  node,
  env = process.env,
  platform = process.platform,
  onChild,
  home
}) {
  const realFolder = realOr(folder)
  const at = realOr(cwd ?? folder)
  if (at !== realFolder && !at.startsWith(realFolder + path.sep))
    return { code: 126, stdout: '', stderr: 'the run must start inside the plugin folder', timedOut: false, sandbox }
  const temp = makeRunFolder()
  try {
    checkReadRoots([realFolder, temp], home)
    const plan = planRun({
      sandbox,
      folder: realFolder,
      temp,
      cwd: at,
      program,
      args,
      network,
      platform,
      env,
      node,
      home
    })
    const limit = timeoutMs ?? (isInstall(program, args) ? INSTALL_TIMEOUT_MS : RUN_TIMEOUT_MS)
    const result = await runPlan(plan, { timeoutMs: limit, stdio, platform, onChild })
    return { ...result, sandbox }
  } catch (error) {
    return {
      code: 126,
      stdout: '',
      stderr: error instanceof Error ? error.message : String(error),
      timedOut: false,
      sandbox
    }
  } finally {
    fs.rmSync(temp, { recursive: true, force: true })
  }
}
