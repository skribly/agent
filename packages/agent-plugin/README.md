# @skribly/agent-plugin

Types and helpers for plugins of Skribly Agent's extension API, version 1. The package is generated from the Agent's
own source (`node scripts/agent-plugin.mjs` in the Agent repository), so it always matches the app that loads the
plugin. It has no runtime of its own: `definePlugin` returns what it is given, and the validation helpers are pure.

A plugin is a folder `extensions/<name>/` in the Agent's data folder with a `skribly-plugin.json` manifest and an ES
module entry. The entry runs in a hidden sandboxed window: it has no Node, no `require` and no network of its own, and
it reaches files, https hosts and programs only through the `context` it gets, within what its manifest declares and
the person granted. The guide is `.docs/how-to/plugins.md` in the Agent repository.

```js
import { definePlugin } from '@skribly/agent-plugin'

export default definePlugin({
  activate(context) {
    return {
      statusItems: {
        'sprint.days': async () => {
          const sprint = JSON.parse(await context.files.read('data/sprint.json'))
          return context.t('sprint.days', { days: sprint.days })
        }
      }
    }
  }
})
```

A plugin that is loaded straight from its folder cannot import packages, so it either bundles this package or
exports a plain object with `activate`; the app treats both the same.
