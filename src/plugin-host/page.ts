/*
 * The page script of a plugin's hidden window (.docs/adr/0003-plugin-code-in-a-sandboxed-renderer.md). The window's
 * preload hands it the one MessagePort to the app; the script then runs the plugin host over that port and loads the
 * plugin's entry with a dynamic import from the plugin's own scheme, the only address the window can reach. The port
 * is taken once; a second message is ignored. Before anything else it removes WebRTC from the window (lockdown.ts),
 * so no plugin code ever sees it.
 */
import type { FromHost, ToHost } from '@shared/plugin-host-protocol'
import { runPluginHost } from './host'
import { lockDown } from './lockdown'

lockDown(window)

let started = false

window.addEventListener('message', (event: MessageEvent) => {
  const port = event.ports[0]
  if (started || event.data !== 'skribly-plugin:port' || !port) return
  started = true
  runPluginHost(
    {
      post: (message: FromHost) => port.postMessage(message),
      onMessage: (listener: (message: ToHost) => void) => {
        port.addEventListener('message', (incoming: MessageEvent) => listener(incoming.data as ToHost))
        port.start()
      }
    },
    (main) => import(new URL(main, window.location.href).href) as Promise<{ default?: unknown }>
  )
})
