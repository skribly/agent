/*
 * The one-line description of each update state, shared by the Updates and the About and authors sections of
 * Settings so both say the same thing. Polish, as all interface text; the English is in i18n/en.json.
 */
import type { UpdateState } from '@shared/types'

export const UPDATE_TEXT: Record<UpdateState['status'], string> = {
  idle: 'W tej sesji jeszcze nie sprawdzano.',
  checking: 'Sprawdzanie…',
  available: 'Dostępna jest nowa wersja.',
  downloading: 'Pobieranie nowej wersji w tle…',
  ready: 'Nowa wersja jest pobrana i zainstaluje się przy ponownym uruchomieniu.',
  none: 'Masz najnowszą wersję.',
  error: 'Nie udało się sprawdzić aktualizacji.',
  manual: 'Nowa wersja do pobrania ręcznie.',
  off: 'Sieć jest wyłączona w Ustawieniach (Prywatność i sieć), więc aktualizacje nie są sprawdzane.'
}
