import test from 'node:test';
import assert from 'node:assert/strict';
import { add, clean, has, labelFor, remove, toggle } from './bookmarks.js';

test('adding puts the newest first and keeps one per address', () => {
  let list = add([], 'https://a.example/', 'A');
  list = add(list, 'https://b.example/x', 'B');
  assert.deepEqual(list.map((item) => item.title), ['B', 'A']);
  assert.equal(add(list, 'https://a.example', 'again').length, 2); // a trailing slash is the same page
  assert.equal(add(list, 'https://a.example/#top', 'again').length, 2);
});

test('only web pages can be saved', () => {
  assert.deepEqual(add([], 'file:///C:/secret.txt', 'x'), []);
  assert.deepEqual(add([], 'javascript:alert(1)', 'x'), []);
  assert.deepEqual(add([], '', 'x'), []);
});

test('toggle saves, then takes it back', () => {
  const on = toggle([], 'https://a.example/', 'A');
  assert.ok(has(on, 'https://a.example/'));
  assert.deepEqual(toggle(on, 'https://a.example/', 'A'), []);
  assert.deepEqual(remove(on, 'https://a.example'), []);
});

test('a damaged file gives a usable list', () => {
  assert.deepEqual(clean(null), []);
  assert.deepEqual(clean({ not: 'a list' }), []);
  const list = clean([{ url: 'https://a.example/', title: 5 }, { url: 'nope' }, null, { url: 'https://a.example/' }, { url: 'https://b.example/', title: '  B  ' }]);
  assert.deepEqual(list, [{ url: 'https://a.example/', title: '' }, { url: 'https://b.example/', title: 'B' }]);
});

test('menu labels are short and safe', () => {
  assert.equal(labelFor({ url: 'https://a.example/', title: '' }), 'a.example');
  assert.equal(labelFor({ url: 'https://a.example/', title: 'Fish & Chips' }), 'Fish && Chips');
  assert.ok(labelFor({ url: 'https://a.example/', title: 'x'.repeat(100) }).length <= 48);
});
