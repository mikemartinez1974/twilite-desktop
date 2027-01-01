// Phase 1 prototype: the hosted Twilite in a graph panel, with up to two agent panels and a web panel beside it. Nothing here sends a message.
// A chat is read only while you have Speak on for it, and only for say commands (speech.js).
// Selected cards go into a chat's message box when you ask, and you send them. So does the guide, when you click the graph's guide button.
// Graph changes you copy are offered to the graph (changes.js), and pasted only when you press Apply.
//
//   npm start
//   npm start -- --profile=C:/folder --shot=C:/folder --agents=2    (a separate store; saves pictures, then quits)
//   add --try=C:/changes.json to copy that file, apply it and copy it back out before the pictures
//   add --web=https://example.com/ to open links from the graph in the web panel and add the page to the graph
//   add --speak-test=C:/chat.html to stand that page in for Claude with Speak on, and log what is spoken
//   add --pick=Claude to choose on the welcome screen, or --forget (with --profile) to sign the test store out of everything
// Dragging a panel's bar moves it; double-clicking the bar fills the window with it.
import { app, BaseWindow, BrowserWindow, ClipboardItem, Menu, WebContentsView, clipboard, dialog, ipcMain, session, shell } from 'electron';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CHAT_CLASS_REF, chatCard, chatDetails, copiedCards, describeChanges, forAgent, isGuide, PAGE_CLASS_REF, pageCard } from './changes.js';
import { AGENTS, HEADER, addAgent, closeWeb, computeLayout, defaultTree, dropAt, move, normalize, openWeb, panelsIn, remove, resize } from './layout.js';
import { addressFor, chatAt, isConversation, isPage, leavesGraph, opensInPanel, plainAgent, startsGitHubSignIn, backOnTwilite } from './web.js';
import * as marks from './bookmarks.js';
import { SPEAKING_GUIDE, listen, startListening } from './speech.js';
import electronUpdater from 'electron-updater';
import { createUpdates } from './updates.js';
import { showAbout } from './about.js';

const TWILITE = { Live: 'https://twilite.zone/', Dev: 'https://dev.twilite.zone/' };
// What an agent panel can show. Add one here and it appears in the list.
const AIS = { ChatGPT: 'https://chatgpt.com/', Claude: 'https://claude.ai/new', Gemini: 'https://gemini.google.com/app', Grok: 'https://grok.com/' };
const NAMES = Object.keys(AIS);
// Where spoken replies can be tried, and the speech server on this computer that voices them.
const CAN_SPEAK = ['Claude'];
const SPEECH_SERVER = 'http://127.0.0.1:8880/v1/audio/speech';
// Sign-ins are kept here between runs, apart from any browser on this computer.
const PARTITION = 'persist:twilite';

const option = (name) => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3) || '';
const shotDir = option('shot');
if (option('profile')) app.setPath('userData', option('profile'));

const here = path.dirname(fileURLToPath(import.meta.url));
const savedFile = () => path.join(app.getPath('userData'), 'layout.json');
const bookmarksFile = () => path.join(app.getPath('userData'), 'bookmarks.json');
let bookmarks = []; // saved pages, kept apart from the layout so signing out never clears them

let window = null;
let frame = null;
let graph = null;
let signingIn = null; // Connect GitHub is under way in the web panel: what the panel showed before, so it can go back; the graph is reloaded when it ends
let web = null; // the web panel's page, made on first use and kept, so Back still works after closing
let focusAddress = false; // the address box should take the typing
const pages = new Map(); // "panel:AI" -> view, made on first use and kept, so each conversation stays as it was
let state = normalize();
let updates = null; // made once the window exists
let microphone = []; // sites you have let use the microphone
let leaving = false; // the graph page may go without asking
let lastAgent = 0;
let lastShot = 'graph'; // which of the graph and web panels you used last, for the picture
const layoutShows = (panel) => panelsIn(state.tree).includes(panel);
let moving = null; // the panel being dragged, and where it would land
let welcome = false; // the first-run question, which covers the panels until answered
let offer = null; // graph changes on the clipboard, waiting for Apply
let seen = null; // the clipboard as last looked at; what was there at start is never offered
let note = ''; // a short line in the graph's bar
let noteTimer = null;

const speakers = new Map(); // panel -> what has been heard on it; Speak is off at every start
let toSpeak = []; // { panel, say, voice }, in order
let speaking = null; // the one being voiced now

const load = () => {
  try {
    const saved = JSON.parse(fs.readFileSync(savedFile(), 'utf8'));
    state = normalize(saved, NAMES);
    state = { ...state, tree: closeWeb(state.tree), maximized: state.maximized === 'web' ? null : state.maximized }; // it would open empty
    microphone = Array.isArray(saved.microphone) ? saved.microphone : [];
    welcome = saved.welcome === true;
  } catch { welcome = true; /* nothing saved yet */ }
};
const save = () => {
  fs.mkdirSync(path.dirname(savedFile()), { recursive: true });
  fs.writeFileSync(savedFile(), JSON.stringify({ ...state, microphone, welcome }, null, 2));
};

const loadBookmarks = () => {
  try { bookmarks = marks.clean(JSON.parse(fs.readFileSync(bookmarksFile(), 'utf8'))); } catch { bookmarks = []; /* none saved yet */ }
};
const setBookmarks = (list) => {
  bookmarks = list;
  fs.mkdirSync(path.dirname(bookmarksFile()), { recursive: true });
  fs.writeFileSync(bookmarksFile(), JSON.stringify(bookmarks, null, 2));
  Menu.setApplicationMenu(menu());
  apply();
};
const pageUrl = () => web?.webContents.getURL() || '';
const toggleBookmark = () => {
  const url = pageUrl();
  if (isPage(url)) setBookmarks(marks.toggle(bookmarks, url, web.webContents.getTitle()));
};

const originOf = (address) => {
  try { return new URL(address).origin; } catch { return ''; }
};
const isWeb = (address) => /^https:\/\//i.test(String(address || ''));
const isTwilite = (address) => Object.values(TWILITE).some((url) => originOf(url) === originOf(address));
const aiAt = (address) => NAMES.find((name) => originOf(AIS[name]) === originOf(address));

// A page may put text on the clipboard; only Twilite may read it (pasting a graph). An AI's own site may use the microphone once you say so.
// Everything else (camera, location ...) is refused.
const allowed = (permission, address, kinds = []) => {
  if (permission === 'clipboard-sanitized-write') return isWeb(address);
  if (permission === 'clipboard-read') return isTwilite(address);
  if (permission === 'media') return Boolean(aiAt(address)) && !kinds.includes('video') && microphone.includes(originOf(address));
  return false;
};
const ask = async (permission, address, kinds) => {
  if (permission === 'media' && aiAt(address) && kinds.includes('audio') && !kinds.includes('video') && !microphone.includes(originOf(address))) {
    const { response } = await dialog.showMessageBox(window, {
      type: 'question', buttons: ['Allow', 'Not now'], defaultId: 1, cancelId: 1,
      message: `Let ${aiAt(address)} use your microphone?`,
      detail: `${originOf(address)}\nThe answer is remembered. "Forget microphone permissions" in the Agents menu takes it back.`
    });
    if (response === 0) { microphone.push(originOf(address)); save(); }
  }
  return allowed(permission, address, kinds);
};

// A link meant for a new tab opens in the web panel. A window a page pops up (a sign-in) has no address bar, so its title says which site it is.
const guard = (contents) => {
  contents.setWindowOpenHandler(({ url, disposition }) => {
    if (opensInPanel(url, disposition)) {
      setImmediate(() => browse(url));
      return { action: 'deny' };
    }
    return isWeb(url) || url === 'about:blank'
      ? { action: 'allow', overrideBrowserWindowOptions: { width: 560, height: 760, autoHideMenuBar: true } }
      : { action: 'deny' };
  });
  contents.on('did-create-window', (child) => {
    const name = () => child.setTitle(`${originOf(child.webContents.getURL()) || 'New window'} · Twilite`);
    child.on('page-title-updated', (event) => { event.preventDefault(); name(); });
    child.webContents.on('did-navigate', name);
    guard(child.webContents);
  });
};

// Embedded browser pages do not get Chromium's browser context menu automatically.
// Keep the graph's own right-click handling untouched. Target the originating
// webContents, not whichever pane happens to be focused when a menu item is used.
const browserContextMenu = (contents) => {
  contents.on('context-menu', (_event, params) => {
    if (!window || window.isDestroyed() || contents.isDestroyed()) return;
    const flags = params.editFlags || {};
    const items = [];
    const group = (entries) => {
      if (!entries.length) return;
      if (items.length) items.push({ type: 'separator' });
      items.push(...entries);
    };
    const action = (label, enabled, run) => ({
      label, enabled: Boolean(enabled),
      click: () => { if (!contents.isDestroyed()) run(); }
    });

    if (params.isEditable && params.misspelledWord) {
      const suggestions = (params.dictionarySuggestions || []).slice(0, 6);
      group([
        ...suggestions.map((word) => action(word.replaceAll('&', '&&'), true, () => contents.replaceMisspelling(word))),
        ...(!suggestions.length ? [{ label: 'No spelling suggestions', enabled: false }] : []),
        action('Add to dictionary', true, () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord))
      ]);
    }

    if (params.isEditable) {
      group([
        action('Undo', flags.canUndo, () => contents.undo()),
        action('Redo', flags.canRedo, () => contents.redo())
      ]);
      group([
        action('Cut', flags.canCut, () => contents.cut()),
        action('Copy', flags.canCopy, () => contents.copy()),
        action('Paste', flags.canPaste, () => contents.paste()),
        action('Select All', flags.canSelectAll, () => contents.selectAll())
      ]);
    } else {
      group([
        ...(flags.canCopy ? [action('Copy', true, () => contents.copy())] : []),
        action('Select All', flags.canSelectAll, () => contents.selectAll())
      ]);
    }

    if (params.linkURL) {
      group([
        ...(isWeb(params.linkURL) ? [action('Open link in web panel', true, () => browse(params.linkURL))] : []),
        action('Copy link address', true, () => clipboard.writeText(params.linkURL))
      ]);
    }

    const history = contents.navigationHistory;
    group([
      action('Back', history.canGoBack(), () => { if (history.canGoBack()) history.goBack(); }),
      action('Forward', history.canGoForward(), () => { if (history.canGoForward()) history.goForward(); }),
      action('Reload', true, () => contents.reload())
    ]);
    // Let Electron position the popup at the pointer, avoiding view-local
    // coordinates (which are offset by the pane's position in the BaseWindow).
    Menu.buildFromTemplate(items).popup({ window, sourceType: params.menuSourceType });
  });
};

const makePage = (url) => {
  const view = new WebContentsView({ webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false } });
  guard(view.webContents);
  window.contentView.addChildView(view);
  if (url) view.webContents.loadURL(url);
  return view;
};

const agentPage = (index) => {
  const name = state.ais[index];
  const key = `${index}:${name}`;
  if (!pages.has(key)) {
    const view = makePage(AIS[name]);
    browserContextMenu(view.webContents);
    view.webContents.on('focus', () => { lastAgent = index; });
    pages.set(key, view);
  }
  return pages.get(key);
};

const webPage = () => {
  if (!web) {
    web = makePage('');
    const contents = web.webContents;
    browserContextMenu(contents);
    contents.on('focus', () => { lastShot = 'web'; });
    contents.on('did-navigate', (_event, address) => {
      if (!signingIn || !backOnTwilite(address, Object.values(TWILITE).map(originOf))) return;
      const before = signingIn;
      signingIn = null;
      // the sign-in is done: the web panel goes back to what it showed (or closes, if it was opened only for this), and the graph picks up the sign-in
      if (before.showing) contents.loadURL(before.url && before.url !== 'about:blank' ? before.url : 'about:blank').catch(() => {});
      else { contents.loadURL('about:blank').catch(() => {}); change({ tree: remove(state.tree, 'web'), maximized: null }); }
      graph?.webContents.reload(); // it asks first if there is work not saved
    });
    for (const event of ['did-navigate', 'did-navigate-in-page', 'did-start-loading', 'did-stop-loading']) contents.on(event, () => { if (!moving) apply(); });
    // the Bookmarks menu names the page it would save
    for (const event of ['did-navigate', 'did-navigate-in-page', 'page-title-updated']) contents.on(event, () => Menu.setApplicationMenu(menu()));
    contents.on('did-fail-load', (_event, code, _description, url, mainFrame) => { if (mainFrame && code !== -3) say(`Could not open ${url}`); });
  }
  return web.webContents;
};

const under = (rect, bar = HEADER) => ({ x: rect.x, y: rect.y + bar, width: rect.width, height: Math.max(0, rect.height - bar) });
const indexOf = (panel) => AGENTS.indexOf(panel);
const openAgents = () => panelsIn(state.tree).filter((panel) => AGENTS.includes(panel));

const apply = () => {
  if (!window) return;
  const { width, height } = window.getContentBounds();
  const layout = computeLayout(state, width, height);
  frame.setBounds({ x: 0, y: 0, width, height });
  if (welcome) {
    for (const view of [graph, web, ...pages.values()]) view?.setVisible(false);
    frame.webContents.send('state', { welcome: true, names: NAMES });
    return;
  }
  graph.setVisible(Boolean(layout.panels.graph));
  if (layout.panels.graph) graph.setBounds(under(layout.panels.graph));
  const shown = new Set();
  for (const panel of openAgents()) {
    const view = agentPage(indexOf(panel));
    const rect = layout.panels[panel];
    if (!rect) continue;
    view.setBounds(under(rect));
    shown.add(view);
  }
  for (const view of pages.values()) view.setVisible(shown.has(view));
  if (layout.panels.web) {
    webPage();
    web.setBounds(under(layout.panels.web, HEADER * 2)); // it has a second bar, for the address
  }
  web?.setVisible(Boolean(layout.panels.web));
  const history = web?.webContents.navigationHistory;
  const page = { url: web?.webContents.getURL() || '', starred: marks.has(bookmarks, web?.webContents.getURL() || ''), back: Boolean(history?.canGoBack()), forward: Boolean(history?.canGoForward()), focus: focusAddress };
  focusAddress = false;
  const voice = { can: CAN_SPEAK, on: [...speakers.keys()], line: speaking && { panel: speaking.panel, say: speaking.say } };
  frame.webContents.send('state', { ...state, voice, layout, names: NAMES, agents: openAgents().length, preview: moving?.drop?.preview || null, offer, note, web: page });
};

const change = (patch) => { welcome = false; state = normalize({ ...state, ...patch }, NAMES); apply(); save(); };
const setAi = (index, name) => change({ ais: state.ais.map((value, i) => (i === index ? name : value)) });
const add = () => change({ tree: addAgent(state.tree), maximized: null });
const close = (panel) => { change({ tree: remove(state.tree, panel), maximized: null }); lastAgent = indexOf(openAgents()[0]); };
const usedPanel = () => (openAgents().includes(AGENTS[lastAgent]) ? AGENTS[lastAgent] : openAgents()[0]);
const showAi = (name) => {
  if (!openAgents().length) add();
  const panel = usedPanel();
  if (state.maximized && state.maximized !== panel) state = { ...state, maximized: null };
  setAi(indexOf(panel), name);
};

const showWeb = () => {
  if (!panelsIn(state.tree).includes('web')) change({ tree: openWeb(state.tree), maximized: null });
  else if (welcome || (state.maximized && state.maximized !== 'web')) change({ maximized: null });
};
// A link to a conversation on an AI's own site opens in an agent panel showing that AI (the one you used last, or a new one), because it is that AI's page and needs its sign-in.
const openChat = (name, url) => {
  showAi(name);
  agentPage(indexOf(usedPanel())).webContents.loadURL(url).catch(() => {});
};
const browse = (url) => {
  const ai = chatAt(url, AIS);
  if (ai) { openChat(ai, url); return; }
  showWeb();
  webPage().loadURL(url).catch(() => {}); // a failure is said by did-fail-load
};
const typeAddress = () => {
  showWeb();
  focusAddress = true;
  frame.webContents.focus();
  apply();
};

const say = (text) => {
  note = text;
  clearTimeout(noteTimer);
  noteTimer = setTimeout(() => { note = ''; apply(); }, 8000);
  apply();
};

// Looked at only while Twilite is the window in front. Nothing copied is kept or sent anywhere.
const look = async () => {
  const text = await clipboard.readText();
  if (text === seen) return;
  const before = seen;
  const first = before === null;
  seen = text;
  if (isGuide(text)) {
    offer = null;
    // one left from before the app opened is cleared, so that the guide button is still seen to copy it again
    if (first) { seen = ''; await clipboard.writeText(''); }
    else if (!welcome) await guideToChat(text, before);
    return;
  }
  const next = first ? null : describeChanges(text);
  if (!next && !offer) return;
  offer = next;
  note = '';
  if (!moving) apply();
};

// a field left focused in the graph would swallow a paste as text
const pasteIntoGraph = async () => {
  if (state.maximized && state.maximized !== 'graph') change({ maximized: null });
  graph.webContents.focus();
  await graph.webContents.executeJavaScript("document.activeElement?.matches?.('input, textarea, [contenteditable=true]') && document.activeElement.blur()");
  graph.webContents.paste();
};

// Pastes the change that makes a card, and says so only if the card is there. Your copied text is put back afterwards.
// `make(id, withImport)` gives the change; the class's import comes with it only for a graph that has none yet.
const addCard = async (classRef, make, what) => {
  const mine = await clipboard.readText();
  const imported = await graph.webContents.executeJavaScript(`Boolean(window.graphAPI?.getNodes?.().some((node) => node.type === 'import'
    && (node.data?.bridge?.ref === ${JSON.stringify(classRef)} || ['graph', 'library'].includes(node.data?.bridge?.resourceKind))))`).catch(() => false);
  const text = make(crypto.randomUUID(), !imported);
  const { id } = JSON.parse(text).commands[0].nodes[0];
  seen = text;
  offer = null;
  await clipboard.writeText(text);
  await pasteIntoGraph();
  await wait(1500);
  if (mine) {
    seen = mine;
    await clipboard.writeText(mine);
  }
  const there = await graph.webContents.executeJavaScript(`Boolean(window.graphAPI?.getNodes?.().some((node) => node.id === ${JSON.stringify(id)}))`).catch(() => false);
  say(there ? `${what[0].toUpperCase()}${what.slice(1)} added to the graph. Undo takes it back.` : `The ${what} was not added. The graph may say why.`);
};

// The web panel's page, as a Web Page card.
const addPage = async () => {
  const url = web?.webContents.getURL();
  if (!isPage(url)) return;
  const title = web.webContents.getTitle();
  await addCard(PAGE_CLASS_REF, (id, withImport) => pageCard(url, title, id, { withImport }), 'page');
};

// An agent panel's conversation, as a Chat card that points back to it. Nothing is read from the chat: only its address and the title its page gives.
const addChat = async (panel) => {
  const index = indexOf(panel);
  const name = state.ais[index];
  const page = pages.get(`${index}:${name}`)?.webContents;
  const url = page?.getURL() || '';
  if (!isConversation(url, AIS)) { say(`Open a conversation in ${name} first. Its page has no address of its own yet.`); return; }
  const details = chatDetails(name, url, page.getTitle());
  await addCard(CHAT_CLASS_REF, (id, withImport) => chatCard(details, id, { withImport }), 'chat');
};

// The editor's own paste does the work, so this is the same as pasting by hand, and undo takes it back.
const applyChanges = async () => {
  if (!offer) return;
  offer = null;
  await pasteIntoGraph();
  apply();
};

// Puts the cursor at the end of the chat's message box. Nothing on the page is read.
const FIND_BOX = `(() => {
  const box = [...document.querySelectorAll('textarea, [contenteditable="true"]')]
    .filter((el) => !el.disabled && !el.readOnly && el.offsetWidth > 100 && el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden')
    .at(-1);
  if (!box) return false;
  box.focus();
  if (box.matches('textarea')) box.setSelectionRange(box.value.length, box.value.length);
  else {
    const range = document.createRange();
    range.selectNodeContents(box);
    range.collapse(false);
    getSelection().removeAllRanges();
    getSelection().addRange(range);
  }
  return document.activeElement === box;
})()`;

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

// Presses Ctrl+C in the graph, which copies the selected cards, and puts them in the message box of the agent panel you used last. You send it.
const copyForAgent = async () => {
  if (welcome) return;
  const before = await clipboard.readText();
  // so that copying the same cards again is still seen
  if (copiedCards(before)) await clipboard.writeText('');
  graph.webContents.focus();
  for (const type of ['keyDown', 'keyUp']) graph.webContents.sendInputEvent({ type, keyCode: 'C', modifiers: ['control'] });
  await wait(400);
  const copy = await clipboard.readText();
  const cards = copiedCards(copy);
  if (!cards) {
    if (copiedCards(before)) await clipboard.writeText(before);
    say('Select cards in the graph first.');
    return;
  }
  const text = forAgent(copy);
  seen = text;
  offer = null;
  await clipboard.writeText(text);
  const many = `${cards} card${cards === 1 ? '' : 's'}`;
  const { name, found } = await pasteIntoChat();
  if (!found) {
    say(`Copied ${many}. Click the ${name} message box and press Ctrl+V.`);
    return;
  }
  // some chats cut a long paste short without saying so
  say(text.length > 30000
    ? `That is a lot of text. Check that it all reached ${name}, or select fewer cards.`
    : `${many} put in ${name}. Add what you want, then send.`);
};

// Pastes what is on the clipboard into the message box of the agent panel you used last. Nothing is sent.
const pasteIntoChat = async () => {
  if (!openAgents().length) add();
  else if (state.maximized) change({ maximized: null });
  const panel = usedPanel();
  const name = state.ais[indexOf(panel)];
  const page = agentPage(indexOf(panel)).webContents;
  const found = !page.isLoading() && await page.executeJavaScript(FIND_BOX).catch(() => false);
  if (found) {
    page.focus();
    await wait(100);
    page.paste();
  }
  return { name, found };
};

// The guide button's copy goes on to the chat. Your earlier clipboard text is put back, so that the next click, for a new chat, is seen too.
const guideToChat = async (guide, mine) => {
  const { name, found } = await pasteIntoChat();
  if (!found) {
    say(`Guide copied. Click the ${name} message box and press Ctrl+V.`);
    // left there for you to paste, a line longer, so that the next click of the button is still seen as new
    seen = `${guide}\n`;
    await clipboard.writeText(seen);
    return;
  }
  say(guide.length > 30000 ? `The full guide is long. Check that it all reached ${name}, then send it.` : `The guide is in ${name}. Send it.`);
  await wait(1500);
  if (await clipboard.readText() !== guide) return; // you have copied something else since
  await clipboard.writeText(mine);
  seen = mine;
};

// A picture of the graph or web panel you used last, put in the message box of the agent panel you used last. You send it.
const pictureForAgent = async () => {
  try { await takePicture(); } catch (error) { console.error('picture', error); say(`Could not take the picture: ${error.message}`); }
};

const takePicture = async () => {
  if (welcome) { say('Choose your AI first, then try again.'); return; }
  const view = lastShot === 'web' && web && layoutShows('web') ? web : graph;
  let image = await view.webContents.capturePage().catch(() => null);
  if (!image || image.isEmpty()) { await wait(300); image = await view.webContents.capturePage().catch(() => null); }
  if (!image || image.isEmpty()) { say('Could not take a picture. Show the graph or the web panel and try again.'); return; }
  const mineText = await clipboard.readText();
  await clipboard.write([new ClipboardItem({ 'image/png': new Blob([image.toPNG()], { type: 'image/png' }) })]);
  seen = '';
  offer = null;
  const { name, found } = await pasteIntoChat();
  if (!found) {
    say(`Picture copied. Click the ${name} message box and press Ctrl+V.`);
    return;
  }
  say(`A picture of the ${view === web ? 'web panel' : 'graph'} is in ${name}. Add what you want, then send.`);
  await wait(1500);
  if (await clipboard.readText() !== '') return; // you have copied something else since
  if (mineText) await clipboard.writeText(mineText); // the picture is not kept on the clipboard; what you had before is put back (text only)
  else await clipboard.clear();
  seen = mineText;
};

// Every sign-in and everything the sites stored in this app. Your own browser is not touched.
const forgetEverything = async () => {
  for (const view of pages.values()) {
    window.contentView.removeChildView(view);
    view.webContents.close();
  }
  pages.clear();
  if (web) {
    window.contentView.removeChildView(web);
    web.webContents.close();
    web = null;
    state = { ...state, tree: closeWeb(state.tree), maximized: null };
  }
  const own = session.fromPartition(PARTITION);
  leaving = true;
  await graph.webContents.loadURL('about:blank');
  leaving = false;
  await own.clearStorageData();
  await own.clearAuthCache();
  await own.clearCache();
  microphone = [];
  offer = null;
  welcome = true;
  graph.webContents.loadURL(TWILITE.Live);
  apply();
};
const signOut = async () => {
  const { response } = await dialog.showMessageBox(window, {
    type: 'warning', buttons: ['Sign out', 'Cancel'], defaultId: 1, cancelId: 1,
    message: 'Sign out of everything?',
    detail: 'This signs you out of Twilite, GitHub and every AI in this app, and clears what those sites stored here. Graph changes you have not saved are lost. Your own browser is not affected.'
  });
  if (response !== 0) return;
  await forgetEverything();
  save(); // the panel arrangement stays; the question is asked again, even after a restart
};

// Spoken replies. While Speak is on for a panel, the code blocks on its page are looked at, and a say command among the new ones is spoken.
// The page is given nothing: no way to call the app, and a command can only make sound.
const CODE_BLOCKS = `[...document.querySelectorAll('pre')].map((el) => (el.querySelector('code') || el).textContent).filter((text) => text.length < 5000 && text.includes('"say"'))`;
const testPage = () => (option('speak-test') ? pathToFileURL(option('speak-test')).href : '');

const hearPanel = async (panel) => {
  const name = state.ais[indexOf(panel)];
  const page = pages.get(`${indexOf(panel)}:${name}`)?.webContents;
  if (!page || page.isDestroyed() || !CAN_SPEAK.includes(name) || !openAgents().includes(panel)) return;
  const address = page.getURL();
  if (aiAt(address) !== name && address !== testPage()) return; // a sign-in, or somewhere else
  const blocks = await page.executeJavaScript(CODE_BLOCKS).catch(() => null);
  const before = speakers.get(panel);
  if (!blocks || !before) return;
  const { listening, say: commands } = listen(before, { address, blocks }, Date.now());
  speakers.set(panel, listening);
  for (const command of commands) toSpeak.push({ panel, ...command });
  if (commands.length) voiceNext();
};
let hearing = false;
const hear = async () => {
  if (hearing) return;
  hearing = true;
  try { for (const panel of speakers.keys()) await hearPanel(panel); } finally { hearing = false; }
};

const voiceNext = async () => {
  if (speaking || !toSpeak.length) return;
  const line = toSpeak.shift();
  speaking = line;
  apply();
  const asked = Date.now();
  try {
    const reply = await fetch(SPEECH_SERVER, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(60000),
      body: JSON.stringify({ model: 'kokoro', input: line.say, voice: line.voice, response_format: 'mp3' })
    });
    if (!reply.ok) throw new Error(`the speech server answered ${reply.status}`);
    const sound = new Uint8Array(await reply.arrayBuffer());
    if (speaking !== line) return; // stopped while it was being made
    if (shotDir) console.log('spoken', line.voice, JSON.stringify(line.say), `${sound.length} bytes`, `made in ${Date.now() - asked} ms`);
    frame.webContents.send('play', sound);
  } catch (error) {
    if (speaking !== line) return;
    console.error('speech', error);
    stopSpeaking();
    say(error.name === 'TypeError' ? 'No speech server on this computer. Start it and try again.' : `Could not speak: ${error.message}`);
  }
};
const finishedSpeaking = ({ failed, seconds }) => {
  if (shotDir) console.log('played', failed || `${Number(seconds).toFixed(1)}s`);
  speaking = null;
  if (failed) say(`Could not play the sound: ${failed}`);
  apply();
  voiceNext();
};
const stopSpeaking = () => {
  toSpeak = [];
  speaking = null;
  frame.webContents.send('play', null);
  apply();
};
const toggleSpeak = (panel) => {
  if (speakers.has(panel)) {
    speakers.delete(panel);
    toSpeak = toSpeak.filter((line) => line.panel !== panel);
    if (speaking?.panel === panel) stopSpeaking();
  } else {
    speakers.set(panel, startListening());
    say('Speak is on. To teach the AI the command, use Agents > Put speaking instructions in the chat.');
  }
  apply();
};
const guideToSpeak = async () => {
  if (welcome) return;
  const mine = await clipboard.readText();
  seen = SPEAKING_GUIDE;
  await clipboard.writeText(SPEAKING_GUIDE);
  const { name, found } = await pasteIntoChat();
  if (!found) { say(`Copied. Click the ${name} message box and press Ctrl+V.`); return; }
  say(`Speaking instructions are in ${name}. Send them.`);
  await wait(1500);
  if (await clipboard.readText() !== SPEAKING_GUIDE) return; // you have copied something else since
  await clipboard.writeText(mine);
  seen = mine;
};

// While something is dragged the frame is on top, so that it gets the pointer wherever it goes; the panels show their names.
const lift = () => window.contentView.addChildView(frame);
const settle = () => { window.contentView.addChildView(frame, 0); apply(); save(); };

const fromFrame = (message = {}) => {
  const { type, value, panel } = message;
  const { width, height } = window.getContentBounds();
  const point = { x: message.x, y: message.y };
  if (type === 'ready') apply();
  else if (type === 'pick' && NAMES.includes(value)) showAi(value);
  else if (type === 'skip') change({});
  else if (type === 'ai') setAi(indexOf(panel), value);
  else if (type === 'add') add();
  else if (type === 'close') close(panel);
  else if (type === 'reload') agentPage(indexOf(panel)).webContents.reload();
  else if (type === 'maximize') change({ maximized: state.maximized ? null : panel });
  else if (type === 'apply') applyChanges();
  else if (type === 'dismiss') { offer = null; apply(); }
  else if (type === 'copy') copyForAgent();
  else if (type === 'picture') pictureForAgent();
  else if (type === 'open-web') typeAddress();
  else if (type === 'go' && addressFor(value)) { browse(addressFor(value)); webPage().focus(); }
  else if (type === 'back') web?.webContents.navigationHistory.goBack();
  else if (type === 'forward') web?.webContents.navigationHistory.goForward();
  else if (type === 'web-reload') web?.webContents.reload();
  else if (type === 'add-page') addPage();
  else if (type === 'add-chat') addChat(panel);
  else if (type === 'speak') toggleSpeak(panel);
  else if (type === 'stop-speaking') stopSpeaking();
  else if (type === 'spoken') finishedSpeaking(message);
  else if (type === 'star') toggleBookmark();
  else if (type === 'star-menu') starMenu();
  else if (type === 'bookmarks-menu') bookmarksMenu();
  else if (type === 'outside') { if (isPage(web?.webContents.getURL())) shell.openExternal(web.webContents.getURL()); }
  else if (type === 'close-web') change({ tree: closeWeb(state.tree), maximized: null });
  else if (type === 'drag-start') lift();
  else if (type === 'resize') { state = { ...state, tree: resize(state.tree, message.divider, point, width, height) }; apply(); }
  else if (type === 'move') { moving = { panel, drop: dropAt(state, panel, point, width, height) }; apply(); }
  else if (type === 'drag-end') {
    if (moving?.drop && !message.cancel) state = { ...state, tree: move(state.tree, moving.panel, moving.drop.target, moving.drop.zone) };
    moving = null;
    settle();
  }
};

// The ☰ button beside the star: the saved pages, on the web panel itself, and a way to save this one.
const bookmarksMenu = () => {
  const url = pageUrl();
  Menu.buildFromTemplate([
    { label: marks.has(bookmarks, url) ? 'Remove bookmark for this page' : 'Bookmark this page', enabled: isPage(url), click: toggleBookmark },
    { type: 'separator' },
    ...(bookmarks.length
      ? bookmarks.map((item) => ({ label: marks.labelFor(item), toolTip: item.url, click: () => browse(item.url) }))
      : [{ label: 'No bookmarks yet', enabled: false }])
  ]).popup({ window });
};

// Right-click on the star.
const starMenu = () => {
  const url = pageUrl();
  const saved = marks.has(bookmarks, url);
  Menu.buildFromTemplate([
    { label: saved ? 'Remove bookmark' : 'Bookmark this page', enabled: isPage(url), click: toggleBookmark },
    { label: 'Copy address', enabled: Boolean(url), click: () => clipboard.writeText(url) }
  ]).popup({ window });
};

// Right-click in the address box. The box is part of the app's own frame, not a page, so it gets no menu unless one is made here.
const addressContextMenu = (contents) => {
  contents.on('context-menu', async (_event, params) => {
    if (!window || window.isDestroyed() || !params.isEditable) return;
    const flags = params.editFlags || {};
    const url = pageUrl();
    const typed = (await clipboard.readText()).trim(); // a promise since Electron 45
    Menu.buildFromTemplate([
      { label: 'Undo', enabled: Boolean(flags.canUndo), click: () => contents.undo() },
      { label: 'Redo', enabled: Boolean(flags.canRedo), click: () => contents.redo() },
      { type: 'separator' },
      { label: 'Cut', enabled: Boolean(flags.canCut), click: () => contents.cut() },
      { label: 'Copy', enabled: Boolean(flags.canCopy), click: () => contents.copy() },
      { label: 'Paste', enabled: Boolean(flags.canPaste), click: () => contents.paste() },
      { label: 'Paste and go', enabled: Boolean(addressFor(typed)), click: () => fromFrame({ type: 'go', value: typed }) },
      { label: 'Select All', enabled: Boolean(flags.canSelectAll), click: () => contents.selectAll() },
      ...(url ? [{ type: 'separator' }, { label: 'Copy page address', click: () => clipboard.writeText(url) }] : [])
    ]).popup({ window, sourceType: params.menuSourceType });
  });
};

const focused = () => BrowserWindow.getFocusedWindow()?.webContents
  || [graph, web, ...pages.values()].find((view) => view?.webContents.isFocused())?.webContents
  || graph.webContents;

const about = () => showAbout({ dialog, shell, getWindow: () => window, updates,
  info: { version: app.getVersion(), installed: app.isPackaged && !option('profile'), electron: process.versions.electron, chrome: process.versions.chrome } });

const menu = () => Menu.buildFromTemplate([
  { label: 'Graph', submenu: [
    ...Object.entries(TWILITE).map(([name, url]) => ({ label: `Open the ${name.toLowerCase()} site`, click: () => graph.webContents.loadURL(url) })),
    { type: 'separator' },
    { label: 'Check for updates…', click: () => updates?.check({ asked: true }) },
    { type: 'separator' },
    { role: 'quit' }
  ] },
  { label: 'Agents', submenu: [
    ...NAMES.map((name, i) => ({ label: `Show ${name}`, accelerator: `CmdOrCtrl+${i + 1}`, click: () => showAi(name) })),
    { type: 'separator' },
    { label: 'Apply copied changes to the graph', accelerator: 'CmdOrCtrl+Shift+V', click: applyChanges },
    { label: 'Put selected cards in the chat', accelerator: 'CmdOrCtrl+Shift+C', click: copyForAgent },
    { label: 'Put a picture of the graph or web panel in the chat', accelerator: 'CmdOrCtrl+Shift+S', click: pictureForAgent },
    { type: 'separator' },
    { label: 'Put speaking instructions in the chat', click: guideToSpeak },
    { type: 'separator' },
    { label: 'Add an agent panel', accelerator: 'CmdOrCtrl+Shift+A', click: add },
    { label: 'Fill the window with the graph, or restore', accelerator: 'CmdOrCtrl+Shift+H', click: () => change({ maximized: state.maximized ? null : 'graph' }) },
    { label: 'Reset the layout', click: () => change({ tree: defaultTree(), maximized: null }) },
    { type: 'separator' },
    { label: 'Choose your AI…', click: () => { welcome = true; apply(); } },
    { label: 'Forget microphone permissions', click: () => { microphone = []; save(); } },
    { label: 'Sign out of everything…', click: signOut }
  ] },
  { role: 'editMenu' },
  { label: 'Bookmarks', submenu: [
    { label: marks.has(bookmarks, pageUrl()) ? 'Remove bookmark for this page' : 'Bookmark this page', accelerator: 'CmdOrCtrl+D', enabled: isPage(pageUrl()), click: toggleBookmark },
    { type: 'separator' },
    ...(bookmarks.length
      ? bookmarks.map((item) => ({ label: marks.labelFor(item), toolTip: item.url, click: () => browse(item.url) }))
      : [{ label: 'No bookmarks yet', enabled: false }])
  ] },
  { label: 'View', submenu: [
    { label: 'Web panel: type an address', accelerator: 'CmdOrCtrl+L', click: typeAddress },
    { label: 'Back', accelerator: 'Alt+Left', click: () => focused().navigationHistory.goBack() },
    { label: 'Reload', accelerator: 'CmdOrCtrl+R', click: () => focused().reload() },
    { label: 'Developer tools', accelerator: 'CmdOrCtrl+Shift+I', click: () => focused().toggleDevTools() }
  ] },
  { label: 'Help', submenu: [
    { label: `About Twilite ${app.getVersion()}`, click: about },
    { label: 'Check for updates…', click: () => updates?.check({ asked: true }) }
  ] }
]);

const picture = async (name, view) => fs.writeFileSync(path.join(shotDir, `${name}.png`), (await view.webContents.capturePage()).toPNG());

// For checking without hands: copy a file, apply it, select all and copy it back. Your clipboard text is put back.
const tryOut = async (file) => {
  const mine = await clipboard.readText();
  await look();
  const given = fs.readFileSync(file, 'utf8');
  if (isGuide(given)) await wait(10000); // the chat has to load before anything can be put in it
  await clipboard.writeText(given);
  await look();
  await wait(1000);
  if (isGuide(given)) {
    console.log('note', note);
    await picture('guide', agentPage(indexOf(usedPanel())));
    await clipboard.writeText(mine);
    return;
  }
  console.log('offer', JSON.stringify(offer));
  await picture('offer', frame);
  await applyChanges();
  await wait(5000);
  await picture('applied', graph);
  graph.webContents.focus();
  for (const type of ['keyDown', 'keyUp']) graph.webContents.sendInputEvent({ type, keyCode: 'A', modifiers: ['control'] });
  await wait(800);
  await copyForAgent();
  await wait(2000);
  console.log('note', note);
  console.log('copied', (await clipboard.readText()).slice(0, 4000));
  await clipboard.writeText(mine);
};

const takeShots = async () => {
  fs.mkdirSync(shotDir, { recursive: true });
  if (option('speak-test')) {
    welcome = false;
    showAi('Claude');
    const panel = usedPanel();
    await agentPage(indexOf(panel)).webContents.loadURL(testPage());
    toggleSpeak(panel);
    await wait(9000);
    await picture('speaking', frame);
    await wait(16000);
  }
  if (option('try')) { welcome = false; apply(); await tryOut(option('try')); }
  if (option('pick')) { fromFrame({ type: 'pick', value: option('pick') }); await wait(8000); }
  if (option('picture')) {
    await pictureForAgent();
    const items = await clipboard.read();
    console.log('picture note', note, 'clipboard types', items.map((item) => item.types.join(',')).join(' | '));
  }
  if (option('web')) {
    welcome = false;
    apply();
    // as Twilite's own links do: one for a new tab, then one that would replace the graph
    await graph.webContents.executeJavaScript(`void window.open(${JSON.stringify(option('web'))}, '_blank', 'noopener,noreferrer')`, true);
    await wait(5000);
    console.log('new tab link: web', web?.webContents.getURL(), 'graph', graph.webContents.getURL());
    await graph.webContents.executeJavaScript("void (window.location.href = 'https://example.org/')", true);
    await wait(5000);
    console.log('same tab link: web', web?.webContents.getURL(), 'graph', graph.webContents.getURL());
    await addPage();
    await wait(6000);
    await picture('added', graph);
    await picture('web', web);
    console.log('note', note);
  }
  if (option('chat')) {
    // a link to a conversation, as the graph or a chat would open it; then the button's own code, and a card for the address as given
    welcome = false;
    apply();
    await graph.webContents.executeJavaScript(`void window.open(${JSON.stringify(option('chat'))}, '_blank', 'noopener,noreferrer')`, true);
    await wait(8000);
    console.log('chat link: agent panels', openAgents(), 'AIs', state.ais, 'pages', [...pages].map(([key, view]) => `${key} ${view.webContents.getURL()}`), 'web panel', web ? web.webContents.getURL() : 'none');
    await addChat(usedPanel());
    console.log('button on a page that is no conversation yet:', note);
    const details = chatDetails('Claude', option('chat'), 'A chat for the check - Claude');
    await addCard(CHAT_CLASS_REF, (id, withImport) => chatCard(details, id, { withImport }), 'chat');
    await wait(5000);
    await picture('chat-added', graph);
    console.log('note', note);
  }
  if (process.argv.includes('--forget') && option('profile')) {
    const own = session.fromPartition(PARTITION);
    await own.cookies.set({ url: 'https://example.com/', name: 'try', value: '1', expirationDate: Date.now() / 1000 + 600 });
    console.log('cookies before', (await own.cookies.get({})).length);
    await forgetEverything();
    await wait(3000);
    console.log('cookies named try after', (await own.cookies.get({ name: 'try' })).length, 'asking again', welcome);
  }
  const { width, height } = window.getContentBounds();
  // behind the welcome screen the pages are hidden, and a hidden page cannot be pictured
  const parts = [['frame', frame], ...(welcome ? [] : [['graph', graph], ...openAgents().map((panel) => [panel, agentPage(indexOf(panel))])])];
  const placed = [];
  for (const [name, view] of parts) {
    fs.writeFileSync(path.join(shotDir, `${name}.png`), (await view.webContents.capturePage()).toPNG());
    placed.push({ name, ...view.getBounds() });
    console.log(name, view.webContents.getURL().slice(0, 80));
  }
  fs.writeFileSync(path.join(shotDir, 'parts.json'), JSON.stringify({ width, height, placed }));
  app.quit();
};

app.setAppUserModelId('zone.twilite.desktop'); // so the taskbar groups it as Twilite, not Electron
// One at a time: clicking the icon again brings the window forward. (Each --profile store counts on its own.)
if (!app.requestSingleInstanceLock()) app.exit();
app.on('second-instance', () => {
  if (window?.isMinimized()) window.restore();
  window?.focus();
});

app.whenReady().then(() => {
  load();
  loadBookmarks();
  if (option('agents') === '2') state = { ...state, tree: addAgent(defaultTree()), maximized: null };

  const own = session.fromPartition(PARTITION);
  own.setUserAgent(plainAgent(own.getUserAgent())); // sign-in pages turn away a browser that says it is Electron
  own.setPermissionRequestHandler((contents, permission, callback, details) => {
    ask(permission, details.requestingUrl || contents.getURL(), details.mediaTypes || []).then(callback, () => callback(false));
  });
  own.setPermissionCheckHandler((_contents, permission, origin, details) => allowed(permission, origin, details?.mediaType ? [details.mediaType] : []));

  window = new BaseWindow({ width: 1600, height: 950, minWidth: 900, minHeight: 500, title: 'Twilite', icon: path.join(here, 'icon.ico'), backgroundColor: '#0f0b1d' });
  updates = createUpdates({ updater: electronUpdater.autoUpdater, dialog, getWindow: () => window, version: app.getVersion(), installed: app.isPackaged && !shotDir && !option('profile'),
    log: (message) => console.log(`[updates] ${message}`) });
  Menu.setApplicationMenu(menu());

  frame = new WebContentsView({ webPreferences: { preload: path.join(here, 'frame-preload.cjs'), autoplayPolicy: 'no-user-gesture-required', contextIsolation: true, sandbox: true, nodeIntegration: false } });
  window.contentView.addChildView(frame);
  ipcMain.on('frame', (event, message) => { if (event.sender === frame.webContents) fromFrame(message); });
  frame.webContents.on('did-finish-load', apply);
  addressContextMenu(frame.webContents);

  graph = makePage(TWILITE.Live);
  graph.webContents.on('focus', () => { lastShot = 'graph'; });
  // Twilite asks to be kept open while there are unsaved changes. Electron shows no question of its own, so without this the
  // site menu and Reload would do nothing and say nothing.
  graph.webContents.on('will-prevent-unload', (event) => {
    const leave = leaving || dialog.showMessageBoxSync(window, {
      type: 'warning', buttons: ['Stay', 'Leave without saving'], defaultId: 0, cancelId: 0,
      message: 'Your graph has unsaved changes.',
      detail: 'Leaving or reloading this page can lose them. Stay, save, and then try again.'
    }) === 1;
    if (leave) event.preventDefault(); // in Electron this lets the page go
  });
  graph.webContents.on('will-navigate', (event) => {
    if (startsGitHubSignIn(graph.webContents.getURL(), event.url, Object.values(TWILITE).map(originOf))) {
      event.preventDefault();
      signingIn = { showing: layoutShows('web'), url: web ? web.webContents.getURL() : '' };
      browse(event.url);
      return;
    }
    if (!leavesGraph(graph.webContents.getURL(), event.url, Object.values(TWILITE).map(originOf))) return;
    event.preventDefault();
    browse(event.url);
  });
  window.on('resize', apply);
  window.on('closed', () => { window = null; app.quit(); });
  frame.webContents.loadFile(path.join(here, 'frame.html'));
  setInterval(hear, 700); // also while you are in another window: you want to hear it
  if (shotDir) setTimeout(takeShots, 20000);
  else {
    window.maximize();
    updates.start();
    look();
    setInterval(() => { if (window?.isFocused()) look(); }, 600);
  }
});

app.on('window-all-closed', () => app.quit());
