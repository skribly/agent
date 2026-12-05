# The sidebar

The left edge of the window is the kit's sidebar (`SidebarRail` of `@skribly/ui`, the one sidebar of every Skribly app):
a compact rail of 72 px with one button per section. The window has no native title bar: the top of the rail is the kit's draggable strip (the
desktop variant), 52 px on macOS with the traffic lights inside it and 38 px elsewhere, level with the window buttons. The
title bar content (brand, project, search) sits over the page only.

## Sections and views

The sections are the standard groups of the Skribly sidebar, as far as this app has them. It has no Commerce or Marketing,
so the rail has four buttons.

| Section  | What is in it                                                                                      |
| -------- | -------------------------------------------------------------------------------------------------- |
| Home     | the dashboard (a plain link)                                                                       |
| Content  | Agents, Tasks, Pipelines, Skills; Code & git, Worktrees, Browser; Plan, Documents (three headings) |
| Insights | Audits, Resources, Docker                                                                          |
| Settings | Plugins & MCP, Appearance, Help, Settings                                                          |

The number of agents that work or wait shows on the Content button and on the Agents link.

A section with several views opens its panel **to the side** of the rail, over the content: click it, press `Enter`,
`Space` or `Right Arrow` on it, or rest the mouse on it for a moment. Choosing a view closes the panel. The pin in the
panel head docks it beside the content, and the choice is remembered. `[` (outside text fields) folds a docked panel back
to the rail and docks it again; so does the round button on the edge of the rail (or of the open panel), which sits
just below the draggable title strip, clear of the window buttons. The panel has a filter that also finds a view by its description or its `⌘1` to `⌘9`
shortcut. A view with pages under it would open them in a flyout further to the side, never below; no view has such pages
today.

The shortcuts `⌘1` to `⌘9` (`Ctrl+1` to `Ctrl+9`) and the command palette reach the same views as before.

## Keyboard

- `Up`, `Down`, `Home` and `End` move on the rail. `Enter`, `Space` or `Right Arrow` goes into the panel.
- `Left Arrow` or `Escape` closes the level and returns focus to the button of its section.
- In a right-to-left language the sidebar moves to the right edge and the arrows mirror.

## Narrow windows

From 900 px up the rail shows. Below that the rail is hidden and the menu button at the start of the top bar opens one
drawer: the sections are its first screen, and the views of a section slide in as the next screen with a back button. The
smallest window the app allows is 640 by 480 px.

## For developers

The sections are `SECTIONS` in `src/renderer/src/nav.ts` (icons are names of the kit registry, `VIEW_ICONS`); `NAV` and `NAV_BOTTOM` keep listing every view for the
shortcuts, the palette and the help page, and `test/nav.test.ts` fails when a view is in no section. The component is
`src/renderer/src/components/AppSidebar.tsx`, inside the kit's `AppLayout` that `App.tsx` uses as the window frame. Links
are `/<view id>` hrefs that React Aria's `RouterProvider` turns into a view change. The kit's Tailwind utilities need the
`shell` group in the `@source` of `styles/kit.css`, and the rail's parts get the few Preflight rules they rely on there,
inside the sidebar only. The end-to-end specs open views through the rail or the drawer (`test/e2e/helpers.ts`) and
`test/e2e/sidebar.spec.ts` checks the compact default, the keyboard and the drawer.
