/*
 * Initializes the renderer entry point and mounts the React application.
 * It is used by the browser window to load styles, legacy storage migration, and the app root.
 * The @skribly/ui kit (tokens, page defaults, component classes and the Tailwind utilities of its React parts, see
 * styles/kit.css) loads before app.css, which aliases its variables to the kit's tokens. The pipeline canvas styles of
 * @xyflow/react come right after kit.css, which declares the order of the CSS layers their `xyflow` layer joins.
 * A window opened for one session has its id in the address (`#session=<id>`) and shows only that session.
 */

import './lib/legacy-storage'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import '@xterm/xterm/css/xterm.css'
import './styles/kit.css'
import '@xyflow/react/style.css'
import './styles/app.css'
import './styles/handoff.css'
import './styles/plan.css'
import './styles/documents.css'
import './styles/extend.css'
import './styles/language.css'
import { App } from './App'
import { SessionWindow } from './components/SessionWindow'

const root = document.getElementById('root')
const session = new URLSearchParams(window.location.hash.slice(1)).get('session')

if (root) createRoot(root).render(<StrictMode>{session ? <SessionWindow id={session} /> : <App />}</StrictMode>)
