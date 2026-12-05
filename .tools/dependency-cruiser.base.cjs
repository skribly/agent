/*
 * dependency-cruiser.base.cjs: the shared boundary rules of every Skribly app (architecture 7.2 mechanism 8), copied
 * to each app by sync-tools. An app's own `.dependency-cruiser.cjs` is one line:
 *   module.exports = require('./.tools/dependency-cruiser.base.cjs').createConfig()
 * and `npm run lint:boundaries` runs it with the resolve hook that lets dependency-cruiser read TypeScript 7:
 *   node --import ./.tools/depcruise-typescript6.mjs node_modules/dependency-cruiser/bin/dependency-cruiser.mjs
 *     --config .dependency-cruiser.cjs src app test scripts
 * `dependency-cruiser` and `@typescript/typescript6` are devDependencies of the app, never of core.
 * Every rule is an error and says why in its `comment`. In short: no cycles and no import that does not resolve; a
 * module (src/modules/<module>/) is reached only through its index.ts; a slice (slices/<slice>/) never imports another
 * slice; only src/app.ts imports the modules; the files of a slice that hold logic import neither Hono, Next.js nor
 * React, and only route.ts touches Hono; a module imports only the packages of its allow list, so a vendor SDK lives
 * in the kit, src/adapters/ or src/integrations/; app/ imports only the composition root, module index.ts files, the
 * generated client, the language files, @skribly/ui and the contract subpaths of @skribly/core, never the server kit;
 * nothing outside app/ imports Next.js. An app adjusts the lists through the options of createConfig.
 */
const DEFAULTS = {
  // packages a module may import; a vendor SDK is not one of them
  modulePackages: ['@skribly/core', 'zod', 'drizzle-orm', 'hono'],
  // the test runner, allowed in a module's test files only
  testPackages: ['vitest'],
  // packages the page layer (app/) may import
  pagePackages: ['next', 'react', 'react-dom', '@skribly/ui', '@skribly/core'],
  // files outside src/modules that may reach into a module (an operator script, for example)
  moduleReaders: [],
  // files outside app/ that may import Next.js (its config and the browser tests)
  nextFiles: ['^next\\.config\\.ts$', '^playwright\\.config\\.ts$', '^e2e/'],
  // folders dependency-cruiser does not read
  exclude: ['\\.next', 'vendor', '\\.tools', '\\.data']
}

const NPM = ['npm', 'npm-dev', 'npm-optional', 'npm-peer', 'npm-bundled', 'npm-no-pkg', 'npm-unknown']
const packages = (names) => `node_modules/(${names.map((name) => name.replace('/', '\\/')).join('|')})/`

function createConfig(options = {}) {
  const { modulePackages, testPackages, pagePackages, moduleReaders, nextFiles, exclude } = { ...DEFAULTS, ...options }
  return {
    forbidden: [
      {
        name: 'no-circular',
        severity: 'error',
        comment: 'A cycle ties files together so that neither can move or be tested alone.',
        from: {},
        to: { circular: true }
      },
      {
        name: 'no-unresolvable',
        severity: 'error',
        comment: 'Every import resolves to a file or an installed package; an unknown package is never a silent extra.',
        from: {},
        to: { couldNotResolve: true }
      },
      {
        name: 'module-only-through-index',
        severity: 'error',
        comment: 'Code outside a module reaches it only through its index.ts, its one public surface.',
        from: { pathNot: ['^src/modules/', ...moduleReaders] },
        to: { path: '^src/modules/[^/]+/', pathNot: '^src/modules/[^/]+/index\\.ts$' }
      },
      {
        name: 'module-to-module-through-index',
        severity: 'error',
        comment: 'One module reaches another only through that module index.ts, never its slices, schema or tables.',
        from: { path: '^src/modules/([^/]+)/' },
        to: { path: '^src/modules/[^/]+/', pathNot: ['^src/modules/$1/', '^src/modules/[^/]+/index\\.ts$'] }
      },
      {
        name: 'slice-not-to-slice',
        severity: 'error',
        comment: 'A slice never imports another slice; what two slices share lives next to them in the module.',
        from: { path: '^src/modules/([^/]+)/slices/([^/]+)/' },
        to: { path: '^src/modules/$1/slices/', pathNot: '^src/modules/$1/slices/$2/' }
      },
      {
        name: 'only-app-imports-modules',
        severity: 'error',
        comment:
          'Only the composition root src/app.ts imports the modules; the rest of src/ (config, database, adapters, integrations, the Node entry) never does.',
        from: { path: '^src/', pathNot: ['^src/modules/', '^src/app\\.ts$', '\\.test\\.ts$'] },
        to: { path: '^src/modules/' }
      },
      {
        name: 'slice-logic-without-framework',
        severity: 'error',
        comment:
          'handler.ts, query.ts and input.ts are plain functions and schemas: no Hono, no Next.js, no React, so they run from a route, a tool, a page or a job alike.',
        from: { path: '^src/modules/[^/]+/slices/[^/]+/(handler|query|input)\\.ts$' },
        to: { path: packages(['hono', '@hono/[^/]+', 'next', 'react', 'react-dom']) }
      },
      {
        name: 'hono-only-in-route',
        severity: 'error',
        comment: 'route.ts is the only file of a slice that touches Hono; the module index.ts joins the slice routes.',
        from: { path: '^src/modules/[^/]+/slices/', pathNot: '^src/modules/[^/]+/slices/[^/]+/route\\.ts$' },
        to: { path: packages(['hono', '@hono/[^/]+']) }
      },
      {
        name: 'module-packages-allow-list',
        severity: 'error',
        comment: `A module imports only ${modulePackages.join(', ')} (and ${testPackages.join(', ')} in its tests). A vendor SDK lives in the server kit, src/adapters/ or src/integrations/, behind a port.`,
        from: { path: '^src/modules/' },
        to: { dependencyTypes: NPM, pathNot: packages([...modulePackages, ...testPackages]) }
      },
      {
        name: 'module-test-packages-only-in-tests',
        severity: 'error',
        comment: 'The test runner is imported only by test files.',
        from: { path: '^src/modules/', pathNot: '\\.test\\.ts$' },
        to: { path: packages(testPackages) }
      },
      {
        name: 'pages-allow-list',
        severity: 'error',
        comment:
          'app/ is the thin page layer: it imports only the composition root, module index.ts files, generated/client, the language files, @skribly/ui, the contract subpaths of @skribly/core, Next.js and React. No database, no SQL, no slice internals.',
        from: { path: '^app/' },
        to: {
          dependencyTypesNot: ['core'],
          pathNot: [
            '^app/',
            '^src/app\\.ts$',
            '^src/modules/[^/]+/index\\.ts$',
            '^generated/client/',
            '^lang/[a-z]{2}/[a-z-]+\\.json$',
            packages(pagePackages)
          ]
        }
      },
      {
        name: 'pages-not-to-server-kit',
        severity: 'error',
        comment: 'Pages never import the server kit; they get request deps from the composition root.',
        from: { path: '^app/' },
        to: { path: 'node_modules/@skribly/core/dist/server/' }
      },
      {
        name: 'next-only-in-app',
        severity: 'error',
        comment: 'Next.js is the page layer only; the API, the modules and the kit run without it.',
        from: { pathNot: ['^app/', ...nextFiles] },
        to: { path: packages(['next']) }
      }
    ],
    options: {
      doNotFollow: { path: 'node_modules' },
      exclude: { path: `^(${exclude.join('|')})/` },
      tsPreCompilationDeps: true,
      tsConfig: { fileName: 'tsconfig.json' },
      enhancedResolveOptions: {
        exportsFields: ['exports'],
        conditionNames: ['import', 'require', 'node', 'default', 'types'],
        mainFields: ['module', 'main', 'types'],
        extensions: ['.ts', '.tsx', '.mjs', '.js', '.cjs']
      },
      moduleSystems: ['es6', 'cjs']
    }
  }
}

module.exports = { createConfig }
