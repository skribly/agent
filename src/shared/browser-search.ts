/*
 * What the address field of the browser view opens: an address as it is, a local host over http, a domain over https,
 * and any other text as a search in the engine chosen in Settings. Pure, so the rules are tested without the view.
 */
export const SEARCH_ENGINES = ['duckduckgo', 'google', 'bing', 'brave', 'ecosia', 'startpage'] as const
export type SearchEngine = (typeof SEARCH_ENGINES)[number]

const ENGINES: Record<SearchEngine, { name: string; url: string }> = {
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=' },
  google: { name: 'Google', url: 'https://www.google.com/search?q=' },
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=' },
  brave: { name: 'Brave Search', url: 'https://search.brave.com/search?q=' },
  ecosia: { name: 'Ecosia', url: 'https://www.ecosia.org/search?q=' },
  startpage: { name: 'Startpage', url: 'https://www.startpage.com/sp/search?query=' }
}

export const engineName = (engine: SearchEngine): string => ENGINES[engine].name

export function browserAddress(raw: string, engine: SearchEngine): string {
  const text = raw.trim()
  if (!text) return 'about:blank'
  if (/^[a-z]+:\/\//i.test(text) || text.startsWith('about:')) return text
  if (/^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/|$)/.test(text)) return `http://${text}`
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/|$)/.test(text)) return `https://${text}`
  return `${ENGINES[engine].url}${encodeURIComponent(text)}`
}
