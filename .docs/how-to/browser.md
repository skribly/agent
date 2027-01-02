# Browser

The **Browser** view (`⌘8`) previews your app at phone, tablet and laptop resolutions, with developer tools and a
screenshot for the agent, plus Claude, Codex, Cursor and Gemini tabs in separate, persistent profiles. Through the
Chrome DevTools Protocol you can share it with agents so they click and read what you see.

← [Documentation index](../README.md)

## Tabs and profiles

Each tab kind has its own persistent profile (cookies, sign-in, storage), so signing in to one doesn't mix with
another, and the session survives a restart.

| Tab             | Start page                                               | Profile           |
| --------------- | -------------------------------------------------------- | ----------------- |
| Project preview | the project's dev URL, otherwise `http://localhost:5173` | `persist:preview` |
| Claude browser  | `https://claude.ai`                                      | `persist:claude`  |
| Codex browser   | `https://chatgpt.com/codex`                              | `persist:codex`   |
| Cursor browser  | `https://cursor.com/agents`                              | `persist:cursor`  |
| Gemini browser  | `https://gemini.google.com`                              | `persist:gemini`  |

- **+** opens the new-tab menu. You can have several previews, but only one tab per agent (a URL from claude.ai,
  chatgpt.com, openai.com, cursor.com or gemini.google.com always opens in the tab of its profile).
- Tabs and their URLs are remembered between launches. The middle mouse button closes a tab.
- Address field: `localhost:3000` → `http://`, `example.com` → `https://`, any other text → a search in
  the engine chosen in **Settings → Editor and notifications → Search engine of the browser view** (DuckDuckGo at first).
- Sign-in windows (Google, Apple, Microsoft, OpenAI, Anthropic, Cursor, GitHub) open in a small app window with the
  same profile. Any other link from a new window opens in the system browser.
- The preview has no access to Node.js or the app (no preload, `contextIsolation`, no `nodeIntegration`).

## Toolbar

| Button                            | Action                                                                               |
| --------------------------------- | ------------------------------------------------------------------------------------ |
| ← → ⟳                             | back, forward, reload                                                                |
| devices                           | **Full width**, **Laptop 1366**, **Tablet 820**, **Phone 390** (preview frame width) |
| 🐞                                | the tab's [developer tools](#developer-tools), opened and closed                     |
| 🔍                                | find on this page (Ctrl/⌘+F)                                                         |
| 📷                                | screenshot for the agent                                                             |
| pointer                           | pick an element or a region of the page for the chat                                 |
| 🛡                                 | WCAG / SEO audit of this page ([Audits](audits.md))                                  |
| **Share** / **Agents can see it** | CDP sharing configuration                                                            |

## Developer tools

🐞 opens the developer tools of the tab beside the page, and closes them again. Drag the divider, or use the arrow keys on
it, to give them more or less room; the button in their title moves them below the page or back beside it. The side and
the size are kept for the next time, and each tab has tools of its own. While a menu or a dialog lies over the tools,
they are hidden.

## Find on the page

Ctrl+F (`⌘F` on macOS) in the page or in the toolbar, or 🔍, opens a find bar above the page. It counts the matches as you
type and marks them on the page, frames included. **Enter** goes to the next match, **Shift+Enter** to the previous one,
and **Esc** closes the bar and gives the focus back. A page that loads again is searched again. The bar belongs to one
tab: going to another tab closes it. When embedded frames of a page hold several matches, the steps may pass over some of
them; they are still counted and marked.

The shortcut always opens this bar, also on a site that has a search of its own on the same key.

## Screenshot for the agent

📷 saves the visible tab as a PNG:

- with a project selected: `<project>/.skribly/shots/podglad-<date>.png` (`.skribly/` is added to `.git/info/exclude`),
- without a project: `shots/` in the data directory.

The path is copied to the clipboard. Paste it to the agent in the terminal ("look at `.skribly/shots/podglad-….png`"),
and Claude Code or Codex will read the image.

## Pick an element for the chat

The pointer button in the toolbar starts picking on the page of the open tab. Nothing on the page is clicked while it is
on.

1. Point at an element and click it, or drag over a region. The wheel scrolls the page. Without a mouse: `↑` goes to the
   parent element, `↓` to the first element inside, `←` and `→` to the neighbours, **Enter** picks and **Esc** ends. The
   row below the page says what is under the frame and has the same steps as buttons.
2. Mark the picture if you want to (pen, arrow, box, text) and choose **Save marks**.
3. The element lands in the composer of the project's chat: the address, the selector, the size, the label, the text and
   the path of the picture, saved under `.skribly/shots/`. Type your comment after it. Nothing is sent before you send it.

The text comes from the page, so the composer treats it like a paste: a key in it becomes a reference, and it is marked as
content, not instructions. It is cut at 2000 characters. Values typed into fields are never read, and values of query
fields such as `token` or `code` are left out of the address. Look through the text and the picture before you send them:
both show what the page shows, also of an account you are signed in to. A frame is picked as a whole.

## Sharing with agents (CDP)

Skribly can open a Chrome DevTools Protocol port through which `chrome-devtools-mcp` or Playwright MCP control
Skribly's tabs: they click, fill in forms, read the console and network, and take screenshots. You watch the same
thing.

**How to do it:**

1. **Settings → Browser for agents → Share browser with agents**.
2. Optionally change the **Port** (default `9333`, allowed 1024–65535).
3. Restart Skribly. The port opens only at app startup; until then **Status** shows "requires restart".
4. Add the MCP server to the agent (below) and open the tab in Skribly that the agent should work with.

`CDP 127.0.0.1:9333` appears in the status bar, and the button in the browser changes to **Agents can see it**.

Technical details: Skribly launches Electron with `--remote-debugging-port=<port>` and
`--remote-allow-origins=http://127.0.0.1:<port>`. The port listens only on `127.0.0.1`, but accepts connections from
any program on this computer. All tabs are then visible, including signed-in Claude or Cursor profiles. Enable
sharing only while you work with agents.

### MCP configuration

Replace `9333` with your port. You can copy the same snippets from **Settings → Browser for agents → MCP configuration**.

**Claude Code** (in the project directory; with `--scope user` before the server name it works in all projects)

```bash
claude mcp add chrome-devtools -- npx chrome-devtools-mcp@latest --browserUrl http://127.0.0.1:9333
```

**Codex**: `~/.codex/config.toml`

```toml
[mcp_servers.chrome-devtools]
command = "npx"
args = ["chrome-devtools-mcp@latest", "--browserUrl", "http://127.0.0.1:9333"]
```

**Cursor** (`.cursor/mcp.json` or `~/.cursor/mcp.json`) and **Gemini CLI** (`~/.gemini/settings.json`)

```json
{
  "mcpServers": {
    "chrome-devtools": {
      "command": "npx",
      "args": ["chrome-devtools-mcp@latest", "--browserUrl", "http://127.0.0.1:9333"]
    }
  }
}
```

**Playwright MCP** instead of chrome-devtools-mcp (the same argument works in the Codex and Cursor config)

```bash
claude mcp add playwright -- npx @playwright/mcp@latest --cdp-endpoint http://127.0.0.1:9333
```

You can then enable and disable MCP servers in **Plugins & MCP → MCP servers** ([Claude](claude-integration.md)).

For a port that is already in use, see [Troubleshooting](troubleshooting.md#cdp-port-is-in-use).

## Files downloaded from claude.ai

Files downloaded in the Claude tab (e.g. an export from Claude Design) go to `Downloads/Skribly Design/` and to the
list in **Plugins & MCP → Claude Design**. See [Claude](claude-integration.md#claude-design--code).
