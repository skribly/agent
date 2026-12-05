/*
 * The preload of a plugin's hidden window (.docs/adr/0003-plugin-code-in-a-sandboxed-renderer.md). It exposes nothing
 * to the page: it only passes the one MessagePort the main process sends to the page script, which runs the plugin
 * host over it. The port's other end is the broker, so it is the page's only way to the app.
 */
import { ipcRenderer } from 'electron'

ipcRenderer.once('skribly-plugin:port', (event) => window.postMessage('skribly-plugin:port', '*', event.ports))
