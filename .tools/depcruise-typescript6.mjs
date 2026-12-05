/*
 * depcruise-typescript6.mjs: shared by every app through sync-tools. Lets dependency-cruiser parse TypeScript while the app compiles with TypeScript 7.
 * dependency-cruiser 18 reads `.ts` files through the compiler API of the package named `typescript` and accepts
 * only versions below 7, and TypeScript 7.0 has no such API yet (architecture 7.2.8, stack.md 13). Loaded with
 * `node --import ./.tools/depcruise-typescript6.mjs` by `npm run lint:boundaries`, this resolve hook sends `typescript` (and its subpaths) to
 * `@typescript/typescript6` for imports made from inside dependency-cruiser only; every other import, the app's own
 * `tsc` included, keeps TypeScript 7. Remove it when dependency-cruiser reads TypeScript 7 (7.1 brings the API).
 */
import { registerHooks } from 'node:module'

const CRUISER = '/node_modules/dependency-cruiser/'
const TYPESCRIPT = /^typescript(?=\/|$)/

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (TYPESCRIPT.test(specifier) && (context.parentURL ?? '').includes(CRUISER)) {
      return nextResolve(specifier.replace(TYPESCRIPT, '@typescript/typescript6'), context)
    }
    return nextResolve(specifier, context)
  }
})
