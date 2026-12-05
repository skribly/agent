/*
 * Cleans text that came from a project's files before it goes into an agent's terminal as a prompt. A prompt is
 * typed into the terminal inside a bracketed paste, so an escape sequence hidden in a plan line or a document title
 * (for example the one that ends the paste) could make the terminal run what follows. Every control character is
 * removed except the line break and the tab, Windows line breaks become plain ones, and nothing else is changed.
 * No Node imports: the renderer and the main process share this module.
 */

const isControl = (code: number): boolean =>
  (code < 0x20 && code !== 0x09 && code !== 0x0a) || (code >= 0x7f && code <= 0x9f)

export function cleanPromptText(text: string): string {
  let out = ''
  for (const ch of String(text ?? '').replace(/\r\n?/g, '\n')) if (!isControl(ch.codePointAt(0) ?? 0)) out += ch
  return out
}
