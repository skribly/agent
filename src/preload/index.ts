/*
 * This preload bridge exposes the limited Electron APIs used by the renderer.
 * It forwards invocations and events while keeping Node access out of the interface.
 *
 * The renderer has no access to Node, only to these functions.
 */
import { contextBridge, ipcRenderer, webFrame, webUtils } from 'electron'

contextBridge.exposeInMainWorld('skribly', {
  invoke: (method: string, ...args: unknown[]) => ipcRenderer.invoke('skribly:invoke', method, args),
  on: (listener: (name: string, payload: unknown) => void) => {
    const wrapped = (_e: unknown, name: string, payload: unknown) => listener(name, payload)
    ipcRenderer.on('skribly:event', wrapped)
    return () => ipcRenderer.removeListener('skribly:event', wrapped)
  },
  pathForFile: (file: File) => webUtils.getPathForFile(file),
  dragFile: (projectId: string, file: string) => ipcRenderer.send('skribly:drag-file', projectId, file),
  setZoomFactor: (factor: number) => webFrame.setZoomFactor(factor),
  platform: process.platform
})
