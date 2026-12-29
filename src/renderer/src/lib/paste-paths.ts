/*
 * File paths as one paste for the input line of an agent in a terminal: no Enter, so a message can follow them, and a
 * path with a space goes in quotes.
 */
export const pastePaths = (paths: string[]): string =>
  `\x1b[200~${paths.map((p) => (/\s/.test(p) ? `"${p}"` : p)).join(' ')} \x1b[201~`
