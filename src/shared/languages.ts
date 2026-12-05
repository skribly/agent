/*
 * The catalogue of interface languages: code (BCP 47, as the machine translator and Intl take it), native name and
 * Polish name. It feeds the language select, the native menu and the notices. The installed languages are listed in
 * src/shared/ui-language.ts; every other entry is offered as a machine translated language, and any other valid code
 * can still be typed in. A name missing here comes from Intl.DisplayNames, or is the bare code.
 */

export interface Language {
  code: string
  native: string
  name: string
}

export const LANGUAGES: Language[] = [
  { code: 'pl', native: 'Polski', name: 'polski' },
  { code: 'en', native: 'English', name: 'angielski' },
  { code: 'de', native: 'Deutsch', name: 'niemiecki' },
  { code: 'es', native: 'Español', name: 'hiszpański' },
  { code: 'fr', native: 'Français', name: 'francuski' },
  { code: 'it', native: 'Italiano', name: 'włoski' },
  { code: 'pt-BR', native: 'Português (Brasil)', name: 'portugalski (Brazylia)' },
  { code: 'uk', native: 'Українська', name: 'ukraiński' },
  { code: 'cs', native: 'Čeština', name: 'czeski' },
  { code: 'ja', native: '日本語', name: 'japoński' },
  { code: 'zh-CN', native: '简体中文', name: 'chiński uproszczony' },
  { code: 'ar', native: 'العربية', name: 'arabski' },
  { code: 'pt', native: 'Português (Portugal)', name: 'portugalski (Portugalia)' },
  { code: 'nl', native: 'Nederlands', name: 'niderlandzki' },
  { code: 'sk', native: 'Slovenčina', name: 'słowacki' },
  { code: 'ru', native: 'Русский', name: 'rosyjski' },
  { code: 'be', native: 'Беларуская', name: 'białoruski' },
  { code: 'lt', native: 'Lietuvių', name: 'litewski' },
  { code: 'lv', native: 'Latviešu', name: 'łotewski' },
  { code: 'et', native: 'Eesti', name: 'estoński' },
  { code: 'hu', native: 'Magyar', name: 'węgierski' },
  { code: 'ro', native: 'Română', name: 'rumuński' },
  { code: 'bg', native: 'Български', name: 'bułgarski' },
  { code: 'hr', native: 'Hrvatski', name: 'chorwacki' },
  { code: 'sr', native: 'Српски', name: 'serbski' },
  { code: 'bs', native: 'Bosanski', name: 'bośniacki' },
  { code: 'sl', native: 'Slovenščina', name: 'słoweński' },
  { code: 'mk', native: 'Македонски', name: 'macedoński' },
  { code: 'sq', native: 'Shqip', name: 'albański' },
  { code: 'el', native: 'Ελληνικά', name: 'grecki' },
  { code: 'sv', native: 'Svenska', name: 'szwedzki' },
  { code: 'no', native: 'Norsk', name: 'norweski' },
  { code: 'da', native: 'Dansk', name: 'duński' },
  { code: 'fi', native: 'Suomi', name: 'fiński' },
  { code: 'is', native: 'Íslenska', name: 'islandzki' },
  { code: 'ga', native: 'Gaeilge', name: 'irlandzki' },
  { code: 'cy', native: 'Cymraeg', name: 'walijski' },
  { code: 'ca', native: 'Català', name: 'kataloński' },
  { code: 'eu', native: 'Euskara', name: 'baskijski' },
  { code: 'gl', native: 'Galego', name: 'galicyjski' },
  { code: 'mt', native: 'Malti', name: 'maltański' },
  { code: 'tr', native: 'Türkçe', name: 'turecki' },
  { code: 'az', native: 'Azərbaycan', name: 'azerbejdżański' },
  { code: 'ka', native: 'ქართული', name: 'gruziński' },
  { code: 'hy', native: 'Հայերեն', name: 'ormiański' },
  { code: 'kk', native: 'Қазақ', name: 'kazachski' },
  { code: 'uz', native: 'Oʻzbek', name: 'uzbecki' },
  { code: 'he', native: 'עברית', name: 'hebrajski' },
  { code: 'fa', native: 'فارسی', name: 'perski' },
  { code: 'ur', native: 'اردو', name: 'urdu' },
  { code: 'hi', native: 'हिन्दी', name: 'hindi' },
  { code: 'bn', native: 'বাংলা', name: 'bengalski' },
  { code: 'ta', native: 'தமிழ்', name: 'tamilski' },
  { code: 'te', native: 'తెలుగు', name: 'telugu' },
  { code: 'mr', native: 'मराठी', name: 'marathi' },
  { code: 'id', native: 'Bahasa Indonesia', name: 'indonezyjski' },
  { code: 'ms', native: 'Bahasa Melayu', name: 'malajski' },
  { code: 'fil', native: 'Filipino', name: 'filipiński' },
  { code: 'vi', native: 'Tiếng Việt', name: 'wietnamski' },
  { code: 'th', native: 'ไทย', name: 'tajski' },
  { code: 'zh-TW', native: '繁體中文', name: 'chiński tradycyjny' },
  { code: 'ko', native: '한국어', name: 'koreański' },
  { code: 'sw', native: 'Kiswahili', name: 'suahili' },
  { code: 'af', native: 'Afrikaans', name: 'afrikaans' },
  { code: 'am', native: 'አማርኛ', name: 'amharski' }
]

const byCode = new Map(LANGUAGES.map((l) => [l.code, l]))

export const findLanguage = (code: string): Language | undefined => byCode.get(code)

export function nativeName(code: string): string {
  const known = byCode.get(code)
  if (known) return known.native
  try {
    const name = new Intl.DisplayNames([code], { type: 'language' }).of(code)
    return name ? name.charAt(0).toLocaleUpperCase(code) + name.slice(1) : code
  } catch {
    return code
  }
}

export function polishName(code: string): string {
  const known = byCode.get(code)
  if (known) return known.name
  try {
    return new Intl.DisplayNames(['pl'], { type: 'language' }).of(code) || code
  } catch {
    return code
  }
}
