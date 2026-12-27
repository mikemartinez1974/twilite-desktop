// Reads copied text and says what pasting it into a graph would do. Pure: main.js does the clipboard and the pasting.
// The editor's own paste (components/GraphEditor/handlers/pasteHandler.js) does the real work and the real checking.

const SIDE_NODES = new Set(['import', 'export']); // plumbing, not cards a person thinks of

const parse = (text) => {
  try {
    const value = JSON.parse(text);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch { return null; }
};

// A whole message, a code block inside it, or the JSON in the middle of some prose.
const candidates = (text) => {
  const trimmed = String(text || '').trim();
  const found = [trimmed];
  for (const match of trimmed.matchAll(/```[^\n`]*\n([\s\S]*?)```/g)) found.push(match[1].trim());
  const from = trimmed.indexOf('{');
  const to = trimmed.lastIndexOf('}');
  if (from >= 0 && to > from) found.push(trimmed.slice(from, to + 1));
  return found;
};
const payloadIn = (text) => {
  for (const candidate of candidates(text)) {
    const value = parse(candidate);
    if (value && (typeof value.action === 'string' || Array.isArray(value.nodes) || value.type === 'nodegraph-data')) return value;
  }
  return null;
};

const list = (many, one) => (Array.isArray(many) ? many : one ? [one] : []);
const idsOf = (command) => (Array.isArray(command.ids) ? command.ids.length : command.id ? 1 : 0);
const cards = (nodes) => nodes.filter((node) => !SIDE_NODES.has(node?.type)).length;

const count = (command, total) => {
  if (!command || typeof command !== 'object') return false;
  const action = String(command.action || '');
  const edge = command.type === 'edge';
  if (action === 'transaction' || action === 'batch') {
    const commands = list(command.commands);
    return commands.length > 0 && commands.map((child) => count(child, total)).every(Boolean);
  }
  if (action === 'create' || action === 'createNodes' || action === 'createEdges') {
    const nodes = action === 'createEdges' ? [] : list(command.nodes, command.node);
    const edges = action === 'createNodes' ? [] : list(command.edges, command.edge);
    total.added += cards(nodes);
    total.connected += edges.length;
    total.other += nodes.length - cards(nodes);
  } else if (action === 'updateNode' || action === 'updateNodes') total.changed += idsOf(command);
  else if (action === 'updateEdge' || action === 'updateEdges') total.rewired += idsOf(command);
  else if (action === 'update') total[edge ? 'rewired' : 'changed'] += idsOf(command);
  else if (action === 'delete') total[edge ? 'cut' : 'removed'] += idsOf(command);
  else if (action === 'deleteNode' || action === 'deleteNodes') total.removed += idsOf(command);
  else if (action === 'deleteEdge' || action === 'deleteEdges') total.cut += idsOf(command);
  else if (action === 'translate' || action === 'move') total.moved += idsOf(command) || 1;
  else if (action === 'duplicate') total.added += idsOf(command);
  else if (action === 'clearGraph') total.clears = true;
  else if (action === 'setTheme') total.theme = true;
  else return false;
  return true;
};

const some = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// null when the text is not a change to a graph. `removes` is true when something would be taken away.
export function describeChanges(text) {
  const payload = payloadIn(text);
  // what the graph itself copies is not a change to apply
  if (!payload || payload.type === 'nodegraph-data') return null;
  const total = { added: 0, connected: 0, changed: 0, rewired: 0, removed: 0, cut: 0, moved: 0, other: 0, clears: false, theme: false };
  if (typeof payload.action === 'string') {
    if (!count(payload, total)) return null;
  } else {
    if (!payload.nodes.length || !payload.nodes.every((node) => typeof node?.type === 'string')) return null;
    count({ action: 'create', nodes: payload.nodes, edges: payload.edges }, total);
  }
  const parts = [
    total.clears && 'clears the whole graph',
    total.removed && `removes ${some(total.removed, 'card')}`,
    total.cut && `removes ${some(total.cut, 'connection')}`,
    total.added && some(total.added, 'new card'),
    total.connected && some(total.connected, 'connection'),
    total.changed && `changes ${some(total.changed, 'card')}`,
    total.rewired && `changes ${some(total.rewired, 'connection')}`,
    total.moved && `moves ${some(total.moved, 'card')}`,
    total.theme && 'a new theme'
  ].filter(Boolean);
  return { summary: parts.join(', ') || some(total.other || 1, 'change'), removes: Boolean(total.clears || total.removed || total.cut) };
}

// The cards without their connection points: most of the length, and an AI needs none of it. Edges still name the points they use.
const slim = (copy) => {
  const { type, nodes, edges } = parse(String(copy).trim()) || {};
  return JSON.stringify({ type, nodes: nodes?.map(({ ports, handles, inputs, outputs, ...node }) => node), edges });
};

// What goes in a chat's message box: how to answer, then the cards. No braces in the note, so that Apply never takes it for a change.
export function forAgent(copy) {
  return [
    'These are cards from my Twilite graph, the ones I have selected.',
    'If I ask for changes, answer with one json code block that I can copy back into the graph. Its top level is "action": "transaction" with a "commands" list, using createNodes, createEdges, updateNode or delete. Keep the existing ids and change only what I ask for. Do not send the cards back in the form they have below. The full rules are at https://twilite.zone/library/documentation/guide/core.md',
    `\`\`\`json\n${slim(copy)}\n\`\`\``,
    'What I want: '
  ].join('\n\n');
}

// The change that saves a web page as a card: what the editor makes for a pasted address (createWebPageNode), named for the page.
export const PAGE_CLASS_REF = 'tlz://twilite.zone/library/classes/nodes/web-page.node-class.node';

// `withImport` brings the class's import too, for a graph that has none yet: a graph may only use a class it imports.
export function pageCard(url, title, id, { withImport = false } = {}) {
  const host = new URL(url).hostname.replace(/^www\./, '');
  const name = String(title || '').trim() || host;
  const bridge = { id: `${id}-class`, type: 'import', label: 'Web Page class', width: 320, height: 140,
    data: { bridge: { ref: PAGE_CLASS_REF, resourceKind: 'node-class', key: 'web-page', scope: 'focused-graph', grants: ['read', 'create', 'update'] } } };
  return JSON.stringify({ action: 'transaction', commands: [{ action: 'createNodes', nodes: [{
    id, type: 'web-page', label: name, width: 560, height: 420, visible: true, showLabel: false, resizable: true,
    data: {
      classRef: PAGE_CLASS_REF,
      title: name, url, frame: { status: 'unchecked', reason: '', url: '' }, players: {}, presentation: { baseLevel: 'detail' }
    }
  }, ...(withImport ? [bridge] : [])] }] });
}

// The guide for an AI, as the graph's guide button copies it: the short handshake, or the full guide ending on its closing line
// (twilite's onboardingPrompt.js). Looked for before changes, since the guide holds example changes of its own.
export function isGuide(text) {
  const value = String(text || '').trim();
  return (value.startsWith("I'm using Twilite, a tool") && value.includes('/library/documentation/guide/core.md'))
    || value.endsWith('Do not write a graph until I ask for one, or you have offered one and I have said yes.');
}

// How many cards the graph put on the clipboard, or null if this is not its copy.
export function copiedCards(text) {
  const payload = parse(String(text || '').trim());
  return payload?.type === 'nodegraph-data' && Array.isArray(payload.nodes) ? payload.nodes.length : null;
}

// The change that records a conversation as a Chat card (the recipe in twilite's guide, "Recording a chat"): the title, which AI, the date and the address the conversation is at. Nothing is read from
// the chat. `withImport` brings the class's import too, for a graph that has none yet.
export const CHAT_CLASS_REF = 'tlz://twilite.zone/library/classes/nodes/chat.node-class.node';

// What the page calls itself is the title, without the AI's own name tacked on the end ("Garden beds - Claude").
export const chatDetails = (assistant, url, pageTitle, now = new Date()) => {
  const named = String(pageTitle || '').replace(/\s*[-|\u2013\u2014\u00b7]\s*(ChatGPT|Claude|Gemini|Grok)\s*$/i, '').trim();
  const title = !named || named.toLowerCase() === String(assistant).toLowerCase() ? `${assistant} chat` : named;
  return { assistant, url, title, date: now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) };
};

export function chatCard({ assistant, url, title, date }, id, { withImport = false } = {}) {
  const bridge = { id: `${id}-class`, type: 'import', label: 'Chat Class', width: 320, height: 140,
    data: { bridge: { ref: CHAT_CLASS_REF, resourceKind: 'node-class', key: 'chat', scope: 'focused-graph', grants: ['read', 'create', 'update'] } } };
  return JSON.stringify({ action: 'transaction', commands: [{ action: 'createNodes', nodes: [{
    id, type: 'chat', label: title, width: 500, height: 360, visible: true, showLabel: true,
    data: { title, classRef: CHAT_CLASS_REF, assistant, date, body: '', chatUrl: url, link: '', sharedOn: '', check: false }
  }, ...(withImport ? [bridge] : [])] }] });
}
