# Languages and translation

Skribly Agent speaks twelve languages out of the box and any other language through machine translation. You can
also translate it yourself, or fix a word you do not like, without building anything.

## Choose a language

The language select sits in the title bar on every screen, next to the theme switch: a globe and the current
language by its native name. Click it (or Tab to it and press Enter), type a few letters of a name or a code, and pick.
The same select is in **Settings → Language and translation** and **Settings → Editor & notifications**, and the
application menu has a **Interface language** menu with the installed languages.

The list has three parts:

| Part           | What it holds                                                                                                                                                                                       |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| System         | Follows your operating system. Picks the first system language that is installed, otherwise English.                                                                                                |
| Installed      | Polski, English, Deutsch, Español, Français, Italiano, Português (Brasil), Українська, Čeština, 日本語, 简体中文 and العربية, plus your own languages. They work offline and send nothing anywhere. |
| More languages | About fifty more, marked "machine translation". They are translated online on first use and cached.                                                                                                 |

A choice applies at once, without a restart: the window, the tray, the application menu, notifications and dialog
titles change together, and the app remembers it. Arabic (and Hebrew, Persian or Urdu when chosen) turns the layout
right to left: the sidebar moves to the right edge and the panes mirror. Code, terminals and diffs stay left to
right. Dates, numbers, relative times ("3 hours ago") and counted nouns follow the rules of the chosen language.

Polish is the language the app is written in; English is the reference for every other language. When a text has
no translation yet, it shows in English.

## Machine translation: what to expect

A language from **More languages** is translated by the free Google Translate endpoint (MyMemory when that fails),
from the Polish source. It is fast (a screen takes a second or two) but it is a machine: it can translate product
names ("Codex" became "Kodex" in German in our test), pick the wrong meaning of a short label ("running" became "a work
of art" in Japanese) and mix formal and informal address. The interface text is sent to that service; your own
data is not. It needs the internet the first time each text appears; after that it is cached.
**Settings → Language and translation → Translate the Agent → Refresh translations** downloads a language again.

For anything you use every day, prefer an installed language, or turn the machine translation into your own (below).

## Translate the Agent yourself

**Settings → Language and translation → Translate the Agent**:

1. Every language shows how complete it is. Click one to work on it, or type a code (for example `nl`, `sv`, `ko`)
   and choose **Add language**.
2. Fix or fill texts in the table: the English source is on the left (the Polish original under it), your text on
   the right. Search, or show only **Missing** texts or **My changes**. A text left empty falls back to the built-in
   translation and then to English. A counted noun is an ICU plural message such as
   `{n, plural, one {# file} other {# files}}`; the hint under the field names the forms your language needs.
   **Save** applies the change at once.
3. For a machine translated language, **Make it an editable translation** translates the whole interface once and
   turns it into your own language, so you start from a full draft instead of an empty table.
4. **JSON template** and **PO template** save the texts to a file for work in another tool (the JSON file has the
   English beside every key; the PO file has it as a comment, for Poedit or Weblate). **Import file…** reads a
   filled JSON or PO file back. It goes through the same check the built-in languages pass, and a file with a
   problem is not installed: the list tells you which text has a placeholder too many, a plural form missing, or a
   key the app does not know.
5. **Delete my changes** removes your own texts for that language.

Your languages and fixes are kept in the app's data folder (`user-languages.json`), never inside the app, so updates
keep them. To take a language to another computer, save its JSON template and import it there.

### The rules a translation must follow

- Placeholders `{0}`, `{1}` stay, each exactly once; their order may change.
- A counted noun gives every plural form the language has: Czech `one`, `few`, `other`; Ukrainian `one`, `few`,
  `many`, `other`; Arabic `zero`, `one`, `two`, `few`, `many`, `other`; German, Spanish, French, Italian,
  Portuguese and English `one`, `other`; Japanese and Chinese `other`.
- Product names, agent names, git words (commit, branch, merge, worktree…) and keys stay as they are. The full list,
  and the words each built-in language uses, are in [the translation glossary](../reference/translation-glossary.md).

## Send a finished language to the project

A language you translated can ship in the next version for everyone:

1. In **Translate the Agent**, choose your language and **JSON template**. The file holds your texts and the
   English beside them.
2. Open a pull request on [skribly/agent](https://github.com/skribly/agent) that adds the `strings` of the file as
   `src/renderer/src/i18n/locales/<code>.json` (a plain object of Polish key to your text), adds the code to
   `SHIPPED_LANGUAGES` in `src/shared/ui-language.ts` and a loader line to `src/renderer/src/i18n/locales/index.ts`.
   `npm test` runs the same check as the import and names every problem. If a pull request is too much, attach the
   file to an issue instead and say which language it is.
3. Fixes to a built-in language work the same way: export, then send the changed texts.

Please follow the glossary, keep labels about as short as the English, and translate the meaning, not the words.

## For developers

- Polish is written in the code; `en.json` maps each Polish text to English, and every file in
  `src/renderer/src/i18n/locales/` maps the same keys to its language. `node scripts/i18n-extract.mjs` lists Polish
  texts without an English entry.
- A new interface text needs its English entry in `en.json` and an entry in every shipped language file:
  `test/i18n-locales.test.ts` fails until each file has every key, with the same placeholders and full plural forms.
  Export the missing keys with the JSON template of each language, translate them (with the glossary), and add them.
- `plural(n, one, few, many)` from `src/renderer/src/lib/format.ts` takes the three Polish forms; the language
  files key its ICU message by those forms joined with `|`.
- Layout uses logical CSS properties (`margin-inline-start`, `inset-inline-end`, `text-align: start`) so right to
  left works; a physical `left` or `right` is only for geometry that follows the pointer.
- `node scripts/check-languages.mjs --shots <folder>` checks the select, live switching, the remembered choice, the
  system language and the right-to-left layout in the demo, and saves screenshots.
- `npm run build && npm run test:e2e -- languages` does the same in the built app: the choice survives a restart of
  the app, the native menu lists the installed languages, and `SKRIBLY_SHOTS=<folder>` saves screenshots.
