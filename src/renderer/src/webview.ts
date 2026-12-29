/*
 * This module declares the browser webview element interface used by the renderer.
 * Browser views use it for navigation, inspection, screenshots, and developer tools.
 *
 * The element is the Electron <webview> (enabled by webviewTag in the main window); the JSX types already
 * come from @types/react. A tab of the browser view keeps its element under the id of the tab.
 */

export interface WebviewElement extends HTMLElement {
  src: string
  loadURL(url: string): Promise<void>
  getURL(): string
  getTitle(): string
  goBack(): void
  goForward(): void
  canGoBack(): boolean
  canGoForward(): boolean
  reload(): void
  stop(): void
  openDevTools(): void
  closeDevTools(): void
  isDevToolsOpened(): boolean
  capturePage(): Promise<{ toDataURL(): string }>
  getWebContentsId(): number
  sendInputEvent(event: {
    type: 'mouseWheel'
    x: number
    y: number
    deltaX: number
    deltaY: number
    canScroll: boolean
  }): Promise<void>
  setZoomFactor(factor: number): void
  getWebContentsId(): number
  findInPage(text: string, options?: { forward?: boolean; findNext?: boolean }): number
  stopFindInPage(action: 'clearSelection' | 'keepSelection'): void
}

export const webviewOf = (id?: string) => (id ? (document.getElementById(`wv-${id}`) as WebviewElement | null) : null)
