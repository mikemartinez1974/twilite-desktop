import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_VOICE, LONGEST, SPEAKING_GUIDE, listen, parseSay, startListening } from './speech.js';

const block = (say, voice = 'bf_emma') => JSON.stringify({ say, voice });
const CHAT = 'https://claude.ai/chat/1';

// Runs the page through a series of looks and gives what was spoken at each.
const watch = (looks) => {
  let listening = startListening();
  return looks.map(([now, blocks, address = CHAT]) => {
    const result = listen(listening, { address, blocks }, now);
    listening = result.listening;
    return result.say.map((command) => command.say);
  });
};

test('a say command is read, and nothing else is', () => {
  assert.deepEqual(parseSay(block('Hello.')), { say: 'Hello.', voice: 'bf_emma' });
  assert.equal(parseSay('{"say": "Hel'), null); // still being written
  assert.equal(parseSay('console.log("say")'), null);
  assert.equal(parseSay('{"commands": []}'), null);
  assert.equal(parseSay('{"say": "   "}'), null);
  assert.equal(parseSay('{"say": "Hi", "voice": "../x"}').voice, DEFAULT_VOICE);
  assert.equal(parseSay(block('a'.repeat(LONGEST + 50))).say.length, LONGEST);
});

test('the example in the guide is not a command', () => {
  assert.equal(parseSay(SPEAKING_GUIDE.split('```json')[1].split('```')[0]), null);
});

test('what was there when you switched on is not spoken; a new one is, once', () => {
  assert.deepEqual(watch([
    [0, [block('old')]],
    [5000, [block('old')]],
    [5700, [block('old'), '{"say": "ne']],
    [6400, [block('old'), block('new')]],
    [7100, [block('old'), block('new')]],
    [7800, []], // the page redraws itself
    [8500, [block('old'), block('new')]]
  ]), [[], [], [], ['new'], [], [], []]);
});

test('the same words in a later reply are spoken again', () => {
  assert.deepEqual(watch([[0, []], [5000, [block('Yes.')]], [6000, [block('Yes.'), block('Yes.')]]]), [[], ['Yes.'], ['Yes.']]);
});

test('older messages loaded by scrolling up are not spoken', () => {
  assert.deepEqual(watch([[0, [block('b')]], [5000, [block('a'), block('b')]]]), [[], []]);
});

test('opening another chat does not replay it, even if it draws late', () => {
  assert.deepEqual(watch([
    [0, []],
    [5000, [], 'https://claude.ai/chat/2'],
    [7000, [block('x'), block('y')], 'https://claude.ai/chat/2'],
    [10000, [block('x'), block('y'), block('z')], 'https://claude.ai/chat/2']
  ]), [[], [], [], ['z']]);
});

test('the first reply of a new chat is spoken, but an old chat opened from there is not', () => {
  const blank = 'https://claude.ai/new';
  assert.deepEqual(watch([[0, [], blank], [5000, [], CHAT], [5700, [block('first')]]]), [[], [], ['first']]);
  assert.deepEqual(watch([[0, [], blank], [5000, [block('a'), block('b'), block('c')]]]), [[], []]);
});
