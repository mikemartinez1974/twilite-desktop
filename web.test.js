import test from 'node:test';
import assert from 'node:assert/strict';
import { addressFor, chatAt, isConversation, leavesGraph, opensInPanel, plainAgent, startsGitHubSignIn, backOnTwilite } from './web.js';

const homes = ['https://twilite.zone', 'https://dev.twilite.zone'];

test('links for a new tab go to the web panel; pop-ups and sign-ins do not', () => {
  assert.ok(opensInPanel('https://example.com/a', 'foreground-tab'));
  assert.ok(opensInPanel('http://example.com/', 'background-tab'));
  assert.ok(opensInPanel('https://github.com/someone/project', 'foreground-tab'));
  assert.ok(!opensInPanel('https://example.com/', 'new-window'));
  assert.ok(!opensInPanel('https://accounts.google.com/o/oauth2', 'foreground-tab'));
  assert.ok(!opensInPanel('https://github.com/apps/twilite/installations/new', 'foreground-tab'));
  assert.ok(!opensInPanel('about:blank', 'foreground-tab'));
  assert.ok(!opensInPanel('file:///C:/secret.txt', 'foreground-tab'));
});

test('the graph panel keeps Twilite, sign-in and checkout, and gives other pages away', () => {
  const from = 'https://twilite.zone/?doc=x';
  assert.ok(leavesGraph(from, 'https://example.com/', homes));
  assert.ok(!leavesGraph(from, 'https://dev.twilite.zone/', homes));
  assert.ok(!leavesGraph(from, 'https://checkout.stripe.com/c/pay', homes));
  assert.ok(!leavesGraph(from, 'https://github.com/login/oauth/authorize', homes));
  assert.ok(!leavesGraph('https://github.com/login', 'https://example.com/', homes));
});

test('the address box takes an address or a search', () => {
  assert.equal(addressFor(' https://a.com/x '), 'https://a.com/x');
  assert.equal(addressFor('twilite.zone/library'), 'https://twilite.zone/library');
  assert.equal(addressFor('localhost:3000'), 'https://localhost:3000');
  assert.equal(addressFor('trams in lisbon'), 'https://www.google.com/search?q=trams%20in%20lisbon');
  assert.equal(addressFor('lisbon'), 'https://www.google.com/search?q=lisbon');
  assert.equal(addressFor('javascript:alert(1)'), 'https://www.google.com/search?q=javascript%3Aalert(1)');
  assert.equal(addressFor(''), '');
});

test('the browser string leaves out Electron and the app, and keeps everything else', () => {
  const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) twilite-desktop/0.0.6 Chrome/156.0.8078.100 Electron/45.4.1 Safari/537.36';
  assert.equal(plainAgent(ua), 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.8078.100 Safari/537.36');
  assert.equal(plainAgent('Mozilla/5.0 Chrome/156.0 Safari/537.36'), 'Mozilla/5.0 Chrome/156.0 Safari/537.36');
  assert.equal(plainAgent(undefined), '');
});

test('Connect GitHub is taken to the web panel, and its end is recognised', () => {
  const homes = ['https://twilite.zone', 'https://dev.twilite.zone'];
  assert.ok(startsGitHubSignIn('https://twilite.zone/', 'https://twilite.zone/api/github/login?returnTo=%2F', homes));
  assert.ok(startsGitHubSignIn('https://dev.twilite.zone/x', 'https://dev.twilite.zone/api/github/login', homes));
  assert.ok(!startsGitHubSignIn('https://twilite.zone/', 'https://twilite.zone/api/github/logout', homes));
  assert.ok(!startsGitHubSignIn('https://example.com/', 'https://twilite.zone/api/github/login', homes));
  assert.ok(!startsGitHubSignIn('https://twilite.zone/', 'https://github.com/login', homes));
  assert.ok(backOnTwilite('https://twilite.zone/?githubAuth=failed', homes));
  assert.ok(!backOnTwilite('https://twilite.zone/api/github/callback?code=1', homes));
  assert.ok(!backOnTwilite('https://github.com/login/oauth/authorize', homes));
});

test('a link to a conversation belongs to that AI; its front page, sign-in and other sites do not', () => {
  const ais = { ChatGPT: 'https://chatgpt.com/', Claude: 'https://claude.ai/new', Gemini: 'https://gemini.google.com/app', Grok: 'https://grok.com/' };
  assert.equal(chatAt('https://claude.ai/chat/abc', ais), 'Claude');
  assert.equal(chatAt('https://chatgpt.com/c/123', ais), 'ChatGPT');
  assert.equal(chatAt('https://chatgpt.com/share/xyz', ais), 'ChatGPT');
  assert.equal(chatAt('https://gemini.google.com/app/9f2c', ais), 'Gemini');
  assert.equal(chatAt('https://grok.com/chat/7', ais), 'Grok');
  assert.equal(chatAt('https://claude.ai/login', ais), '');
  assert.equal(chatAt('https://chatgpt.com/auth/login', ais), '');
  assert.equal(chatAt('http://claude.ai/chat/abc', ais), '');
  assert.equal(chatAt('https://example.com/c/1', ais), '');
  assert.equal(chatAt('not an address', ais), '');
  assert.ok(isConversation('https://claude.ai/chat/abc', ais));
  assert.ok(isConversation('https://gemini.google.com/app/9f2c', ais));
  assert.ok(!isConversation('https://claude.ai/new', ais));
  assert.ok(!isConversation('https://claude.ai/', ais));
  assert.ok(!isConversation('https://chatgpt.com/', ais));
  assert.ok(!isConversation('https://gemini.google.com/app', ais));
  assert.ok(!isConversation('https://claude.ai/login', ais));
});
