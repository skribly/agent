/*
 * Saves one chat as a Markdown file in a place the person chooses in the system's save dialog. The renderer sends the
 * messages it shows; the text is built and its keys are masked here (src/shared/chat-export.ts), so no unmasked copy
 * reaches the disk. Nothing is written when the dialog is cancelled, and the app does not remember the file.
 */
import fs from 'node:fs'
import { BrowserWindow, dialog } from 'electron'
import { chatFileName, chatMarkdown, hasConversation, parseChatExport } from '@shared/chat-export'
import { localDay } from '@shared/usage'
import { mt } from './ui-language'

export async function exportChat(input: unknown): Promise<string | null> {
  const chat = parseChatExport(input)
  if (!chat) throw new Error('Niepoprawne dane czatu.')
  if (!hasConversation(chat.messages)) throw new Error('W tej rozmowie nie ma jeszcze nic do zapisania.')
  const text = chatMarkdown(
    chat,
    {
      user: mt('Ty'),
      agent: mt('Agent'),
      project: mt('Projekt'),
      exported: mt('Zapisano'),
      files: mt('Pliki'),
      fresh: mt('Nowy kontekst')
    },
    localDay(Date.now())
  )
  const options = {
    title: mt('Zapisz rozmowę jako Markdown'),
    defaultPath: chatFileName(chat.title),
    filters: [{ name: 'Markdown', extensions: ['md'] }]
  }
  const win = BrowserWindow.getFocusedWindow()
  const result = win ? await dialog.showSaveDialog(win, options) : await dialog.showSaveDialog(options)
  if (result.canceled || !result.filePath) return null
  fs.writeFileSync(result.filePath, text, { encoding: 'utf8', mode: 0o600 })
  return result.filePath
}
