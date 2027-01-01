# Twilite Desktop (prototype)

## Spoken replies (a test, branch `spoken-replies`)

- Press **Speak** on a Claude panel (off at every start), then **Agents > Put speaking instructions in the chat** and send them.
- A code block like `{"say": "Hello.", "voice": "bf_emma"}` in a new reply is spoken. **Stop** cuts it off.
- While Speak is on, the app reads the code blocks of that chat. It reads nothing else, and a command can only make sound.
- The voice comes from a Kokoro server already running on this computer at 127.0.0.1:8880; the app does not include one.

Phase 1 of the desktop plan (`github://mikemartinez1974/private/projects/twilite/plans/electron-desktop-conversion/root.node`): the hosted Twilite in a graph panel, with up to two agent panels beside it.

```powershell
npm install
```

```powershell
npm start
```

Or double-click **Twilite** on the desktop: a shortcut to `node_modules\electron\dist\electron.exe` with this folder, using `icon.ico`. It stops working if this folder is moved.

The first run asks which AI you use and opens it beside the graph; **Choose your AI** in the Agents menu asks again. **Sign out of everything**, in the same menu, clears every sign-in and all stored site data in the app.

Each agent panel has its own list to pick the AI (ChatGPT, Claude, Gemini, Grok). The layout and the chosen AIs are remembered; conversations stay open while the app runs.

| Do this | And |
|---|---|
| Drag a panel's bar onto another panel's side | It moves there (left, right, above, below) |
| Drag it onto the middle of another | The two swap places |
| Drag it to the window's edge | It takes that whole side |
| Press Escape while dragging | Nothing moves |
| Double-click a bar | That panel fills the window; again to restore |
| Drag the strip between panels | Resize |

## Web pages

A link meant for a new tab, from the graph or a chat, opens in the web panel beside the graph. So does a link that would have replaced the graph. Twilite links open there too, because loading one in the graph panel would drop unsaved work. Sign-in pop-ups and checkout behave as before.

The panel has Back, Forward, Reload, an address box that also searches with Google, **Open in my browser** (the arrow) and **Add to graph**, which saves the page as a Web Page card. **+ Web** or Ctrl+L opens it without a link. It shows one page at a time. It shares the app's sign-ins; **Sign out of everything** clears them.

## Chat links, and pointing back to a page or a chat

A link to a conversation on ChatGPT, Claude, Gemini or Grok opens in an agent panel showing that AI (the one you used last, or a new one), not in the web panel, because it is that AI's own page and needs its sign-in. The conversation that panel was showing is left; the panel's own list brings it back. The AI's front page, and its sign-in and settings pages, are not taken this way.

**Add to graph** is in the bar of the web panel and of every agent panel. In the web panel it saves the page as a Web Page card. In an agent panel it saves the conversation as a Chat card (the class in Twilite's guide, "Recording a chat"): the title the page gives, which AI, today's date, and the conversation's address in **Continue the chat**. Nothing is read from the chat and nothing is sent. A panel that is not yet in a conversation says so instead. Undo takes the card back.

## Changing the graph from a chat

Give the chat the Twilite guide, as you would in a browser. Then:

1. Press the copy button on its reply. The graph's bar says what is in it, for example "Changes copied: 3 new cards, 2 connections".
2. Press **Apply**. It is pasted into the graph in focus, and undo takes it back.

To show the chat your cards, select them and press **Add to chat**. They go into the message box of the agent panel you used last, with a short note telling the AI how to send changes back. Add what you want and send it yourself. A long paste may show as an attachment. If the box cannot be found (not signed in, page still loading), the text is on the clipboard: press Ctrl+V.

While the app is the window in front it looks at what you copy, to spot graph changes. It keeps and sends nothing.

| Keys | Does |
|---|---|
| Ctrl+1 to 4 | Show that AI in the agent panel you used last |
| Ctrl+Shift+A | Add an agent panel |
| Ctrl+Shift+H | Fill the window with the graph, or restore |
| Ctrl+Shift+V | Apply copied changes |
| Ctrl+Shift+C | Put selected cards in the chat |
| Ctrl+L | Open the web panel and type an address |

An AI's own site may use the microphone once you allow it; the Agents menu can forget that. The Graph menu switches between the live and dev sites. Sign-ins are kept in the app's own store, apart from your browser.

The app puts text in a chat only when you press Add to chat. It never sends a message or reads a chat. It is not signed yet. The installed app keeps itself up to date (see **Updates**).

## The installer

```powershell
npm run installer
```

This writes `dist/Twilite-Setup-<version>.exe`, for Windows, installed for one person with no questions asked. It is unsigned, so Windows warns before running it (**More info**, then **Run anyway**). Installing it also replaces the desktop shortcut above with one to the installed program, which does not change when the code here does. On this computer both use the same sign-ins and layout, and only one runs at a time.

Files: `main.js` (windows, panels, permissions), `layout.js` (where things go), `web.js` (which links the web panel takes), `changes.js` (what copied text would change; both tested by `node --test`, which also checks every script can be read and is in the installer), `frame.html` and `frame.js` (the bars and dividers).

## Updates

The installed app looks for a newer release on GitHub a little after it opens, and every six hours after that. A newer one downloads in the background. When it is ready you are asked **Restart and update** or **Later**; the app never restarts on its own, and on Later it installs the next time you quit. **Graph, Check for updates…** asks right away and says what it found. A copy run from the source folder, or with `--profile`, never checks.

To publish a version: raise `version` in `package.json`, commit and push, then run `npm run release -- -Notes "what changed"`. It builds the installer and creates the GitHub release with the installer and the two small files the app reads (`latest.yml` and the `.blockmap`). An installed copy only finds a release that has them, and only versions from 0.0.2 on can update themselves; a 0.0.1 install needs one manual reinstall.
