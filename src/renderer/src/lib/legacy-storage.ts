/*
 * Interface settings in localStorage that were saved before the product was renamed (keys that start with
 * "skryba."). This module must run first: the stores read their keys at import time. A newer value under the new
 * key wins.
 *
 * Without localStorage the interface runs on its defaults.
 */

const LEGACY_PREFIX = 'skryba.'

try {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(LEGACY_PREFIX)) continue
    const renamed = `skribly.${key.slice(LEGACY_PREFIX.length)}`
    const value = localStorage.getItem(key)
    if (value !== null && localStorage.getItem(renamed) === null) localStorage.setItem(renamed, value)
    localStorage.removeItem(key)
  }
} catch {}
