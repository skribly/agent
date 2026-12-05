/*
 * The one warning shown on Linux when safeStorage has no password store and falls back to basic_text: tokens are then
 * only obfuscated (or kept until the app closes), and the dialog says how to install a keyring. store.ts decides when
 * (the first save of a session on that backend); index.ts registers this function with onSecretsWarning.
 */
import { dialog } from 'electron'
import { mt } from './ui-language'

export function showSecretsWarning(): void {
  void dialog
    .showMessageBox({
      type: 'warning',
      message: mt('Tokeny nie są chronione systemowym magazynem haseł'),
      detail: mt(
        'Linux nie znalazł magazynu haseł (GNOME Keyring albo KWallet), więc tokeny są tylko zaciemnione (tryb basic_text) albo pamiętane do zamknięcia aplikacji. Zainstaluj magazyn haseł, na przykład sudo apt install gnome-keyring (w KDE: KWallet), zaloguj się ponownie i zapisz tokeny jeszcze raz.'
      )
    })
    .catch(() => undefined)
}
