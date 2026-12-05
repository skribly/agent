# Appearance

The **Appearance** view lets you dress Skribly in a theme from your editor: VS Code, Cursor, Windsurf or VSCodium, a
built-in Skribly theme or any theme from Open VSX. One theme colors the interface, the code editor (syntax tokens) and
the terminals.

← [Documentation index](../README.md)

## Mode and two themes

The interface colours are the themes of the shared Skribly design system (`@skribly/ui`), the same light, dark and
high contrast sets the Skribly sites use. A theme from an editor or Open VSX is an optional layer above them.

| Setting                          | Options                                                                                     |
| -------------------------------- | ------------------------------------------------------------------------------------------- |
| Mode                             | **System** (day, night or high contrast following the OS), **Day**, **Night**, **Contrast** |
| Themes from editors and Open VSX | off by default; when on, the day and night themes below replace the Skribly colours         |
| Day theme                        | used in Day mode and in System mode when the OS is light                                    |
| Night theme                      | used in Night mode and in System mode when the OS is dark                                   |
| Text size                        | slider from 12 (compact) to 16 (large); default 13                                          |

Clicking a theme card sets it as the day or night theme depending on its type (light / dark), and a theme from an
editor or Open VSX turns the layer on. Clicking **Skribly · Wysoki kontrast** switches to the Contrast mode. If the
chosen theme is not the one you see right now, a message tells you when it will appear. The status bar pill cycles
day → night → high contrast → system, and the command palette switches between day and night.

**Contrast** is the design system's high contrast theme: black background, white text and a yellow accent. With the
layer on, it raises the text and borders of your night theme instead. **Settings → Accessibility → High contrast**
shows the same theme over whatever mode is chosen.

Settings from an earlier version move over on the first start: Day, Night and System stay as they were, high contrast
becomes the Contrast mode, and a chosen editor theme turns the layer on. The old values are kept in `settings.json`
under `legacy.theme`.

## Accessibility settings

**Settings → Accessibility** has the same switches, with the same names and in the same order, as the accessibility
panel of the Skribly sites, and sets the same classes on the page (`sk-a11y-*`):

| Group     | Switches                                                                                                            |
| --------- | ------------------------------------------------------------------------------------------------------------------- |
| Text size | 100, 110, 120, 130 or 140%; the whole interface grows, terminals and the editor included, web pages keep their size |
| Display   | **Grayscale**, **High contrast**, **Inverted colours**, **Light background**; one at a time                         |
| Reading   | **Underline links**, **Readable font** (Verdana; code stays monospaced), **Stop animations**, **Strong focus**      |

High contrast and Light background show the Skribly contrast or light theme over the chosen theme. Stop animations adds
to the system's reduced motion setting, which always applies.

Settings from an earlier version move over on the first start: the text scale becomes the text size, high contrast the
High contrast switch (and the Contrast mode above), reduced motion Stop animations, underlined links Underline links and
strong focus Strong focus. The old values are kept in `settings.json` under `legacy.accessibility`. An earlier choice to
keep animations although the system asks for reduced motion has no switch any more: it stays only in that copy.

## Where themes come from

| Source     | Location                                                                                                                         |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Built-in   | **Skribly · Pergamin** (light, "parchment"), **Skribly · Atrament** (dark, "ink"), **Skribly · Wysoki kontrast** (high contrast) |
| VS Code    | `~/.vscode/extensions`, `~/.vscode-insiders/extensions` and the themes bundled with the app (macOS, Windows, Linux, snap)        |
| Cursor     | `~/.cursor/extensions` and the app's themes                                                                                      |
| Windsurf   | `~/.windsurf/extensions` and the app's themes                                                                                    |
| VSCodium   | `~/.vscode-oss/extensions` and the app's themes                                                                                  |
| Downloaded | from Open VSX, saved in `themes/` in the data directory                                                                          |

Skribly only reads theme JSON files listed in `contributes.themes` in an extension's `package.json` (with support for
`include`, comments and `package.nls.json` translations). It never runs anything from extensions.

## Contrast

Many themes have a pale accent color. Skribly picks the accent so that it has at least 3:1 contrast against the
background, and text on accent-colored buttons at least 4.5:1 (otherwise it picks white, black or a theme color).
This way no theme produces unreadable buttons.

The Skribly Agent mark (title bar, About box) is the exception to the theme accent: it always has the Agent's own
orange from the Skribly design system, a darker value on light themes and a lighter one on dark themes.

## Open VSX

**How to:**

1. **Appearance → Open VSX**, type a name (e.g. `dracula`, `nord`, `github`) and **Search**. With no query you see the
   most downloaded themes.
2. **Download** next to an extension. Skribly downloads the `.vsix` package only from `open-vsx.org` and extracts only
   the `.json` and `.md` files from it (up to 5 MB each).
3. Click a theme name on the card to use it.

[Open VSX](https://open-vsx.org) is an open extension registry used by Cursor, Windsurf and VSCodium.

## Extensions in editors

The **Extensions in editors** tab shows extensions installed in VS Code, Cursor, Windsurf and VSCodium (version,
editor, number of themes; **Themes only** filter).

You can also install an extension in your editor: enter the `publisher.name` identifier (e.g.
`dracula-theme.theme-dracula`; there are shortcuts for Dracula, One Dark Pro, GitHub Theme, Catppuccin and Tokyo
Night), choose the editor and click **Install**. Skribly runs `code|cursor|windsurf --install-extension <id>`. The
editor command must be in `PATH` or in the standard application directory (in VS Code: "Shell Command: Install 'code'
command in PATH").
