import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { CHAT_CLASS_REF, chatCard, chatDetails, copiedCards, describeChanges, forAgent, isGuide, pageCard } from './changes.js';

const reply = (command) => `Here are your tasks.\n\n\`\`\`json\n${JSON.stringify(command, null, 2)}\n\`\`\`\n\nSay if you want more.`;

test('a reply with new cards says how many, leaving plumbing out', () => {
  const command = { action: 'transaction', commands: [
    { action: 'createNodes', nodes: [{ id: 'a', type: 'import' }, { id: 'b', type: 'chat' }, { id: 'c', type: 'content' }] },
    { action: 'createEdges', edges: [{ id: 'e', source: 'b', target: 'c' }] }
  ] };
  assert.deepEqual(describeChanges(reply(command)), { summary: '2 new cards, 1 connection', removes: false });
  assert.deepEqual(describeChanges(JSON.stringify(command)), { summary: '2 new cards, 1 connection', removes: false });
});

test('deleting is said first and flagged', () => {
  const command = { action: 'transaction', commands: [
    { action: 'updateNode', id: 'a', updates: {} },
    { action: 'delete', type: 'node', ids: ['b', 'c'] }
  ] };
  assert.deepEqual(describeChanges(reply(command)), { summary: 'removes 2 cards, changes 1 card', removes: true });
  assert.equal(describeChanges('{"action":"clearGraph"}').removes, true);
});

test('a whole graph written out counts as new cards', () => {
  assert.equal(describeChanges(JSON.stringify({ nodes: [{ id: 'a', type: 'root' }], edges: [] })).summary, '1 new card');
});

test('ordinary copying is ignored', () => {
  for (const text of ['', 'hello', 'const a = { b: 1 };', '{"name":"x"}', '{"action":"sign-in"}', '{"nodes":["a","b"]}', '{"action":"transaction","commands":[]}']) {
    assert.equal(describeChanges(text), null, text);
  }
});

test('what the graph copied is not offered back to it', () => {
  const copy = JSON.stringify({ type: 'nodegraph-data', nodes: [{ id: 'a', type: 'content' }], edges: [] });
  assert.equal(describeChanges(copy), null);
  assert.equal(copiedCards(copy), 1);
  assert.equal(copiedCards('hello'), null);
});

test('what goes in the chat holds the cards and is not offered to the graph', () => {
  const copy = JSON.stringify({ type: 'nodegraph-data', nodes: [{ id: 'a', type: 'content', ports: [{ id: 'root' }], handles: [], data: { content: { value: 'a ``` fence' } } }], edges: [] }, null, 2);
  const text = forAgent(copy);
  assert.ok(text.includes('a ``` fence'));
  assert.ok(!text.includes('"ports"') && !text.includes('"handles"'));
  assert.ok(text.endsWith('What I want: '));
  assert.equal(describeChanges(text), null);
});

test('a web page becomes one card, named for the page or else the site', () => {
  const text = pageCard('https://www.example.com/a', 'Trams', 'id1');
  assert.equal(describeChanges(text).summary, '1 new card');
  assert.equal(JSON.parse(text).commands[0].nodes[0].label, 'Trams');
  assert.equal(JSON.parse(pageCard('https://www.example.com/a', ' ', 'id2')).commands[0].nodes[0].label, 'example.com');
});

test('a graph that does not import the class gets the import with the card', () => {
  const nodes = JSON.parse(pageCard('https://example.com/', 'A', 'id3', { withImport: true })).commands[0].nodes;
  assert.deepEqual(nodes.map((node) => node.type), ['web-page', 'import']);
  assert.equal(nodes[1].data.bridge.ref, nodes[0].data.classRef);
  assert.equal(describeChanges(pageCard('https://example.com/', 'A', 'id4', { withImport: true })).summary, '1 new card');
});

test('the guide for an AI is told apart from other copied text', () => {
  const short = fs.readFileSync(new URL('../twilite/public/library/documentation/guide/handshake.md', import.meta.url), 'utf8');
  assert.equal(isGuide(short), true);
  assert.equal(isGuide('Some guide.\n\n---\n\nThat was the guide to Twilite. Do not write a graph until I ask for one, or you have offered one and I have said yes.\n'), true);
  for (const text of ['', 'hello', 'I was told: ' + short, '{"action":"clearGraph"}']) assert.equal(isGuide(text), false);
});

test('a conversation becomes a Chat card that points back to it, and the change is one the graph accepts', () => {
  const details = chatDetails('Claude', 'https://claude.ai/chat/abc', 'Planning the garden beds - Claude', new Date(2026, 11, 26));
  assert.deepEqual(details, { assistant: 'Claude', url: 'https://claude.ai/chat/abc', title: 'Planning the garden beds', date: '26 December 2026' });
  const change = JSON.parse(chatCard(details, 'c1', { withImport: true }));
  assert.equal(change.action, 'transaction');
  const [card, bridge] = change.commands[0].nodes;
  assert.equal(card.type, 'chat');
  assert.equal(card.data.classRef, CHAT_CLASS_REF);
  assert.equal(card.data.chatUrl, 'https://claude.ai/chat/abc');
  assert.equal(card.data.assistant, 'Claude');
  assert.equal(card.data.link, '');
  assert.equal(card.data.body, '');
  assert.ok(!('position' in card));
  assert.equal(bridge.type, 'import');
  assert.equal(bridge.data.bridge.key, 'chat');
  assert.equal(JSON.parse(chatCard(details, 'c1')).commands[0].nodes.length, 1);
  assert.deepEqual(describeChanges(chatCard(details, 'c1')), { summary: '1 new card', removes: false });
});

test('a page with no title of its own gets a plain one', () => {
  assert.equal(chatDetails('ChatGPT', 'https://chatgpt.com/c/1', 'ChatGPT').title, 'ChatGPT chat');
  assert.equal(chatDetails('Gemini', 'https://gemini.google.com/app/1', '').title, 'Gemini chat');
  assert.equal(chatDetails('Grok', 'https://grok.com/chat/1', 'Tide tables | Grok').title, 'Tide tables');
});
