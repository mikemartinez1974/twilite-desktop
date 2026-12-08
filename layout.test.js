import test from 'node:test';
import assert from 'node:assert/strict';
import { GAP, MIN_HEIGHT, MIN_WIDTH, addAgent, closeWeb, computeLayout, defaultTree, dropAt, move, normalize, openWeb, panelsIn, remove, resize } from './layout.js';

const W = 1600;
const H = 900;
const ZONES = ['left', 'right', 'top', 'bottom', 'middle'];
const overlaps = (a, b) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
const three = () => addAgent(defaultTree());

// every arrangement that moving panels around can reach
const reachable = () => {
  const seen = new Map([[JSON.stringify(three()), three()]]);
  const queue = [three()];
  while (queue.length && seen.size < 200) {
    const tree = queue.shift();
    for (const panel of panelsIn(tree)) {
      for (const target of [null, ...panelsIn(tree)]) {
        for (const zone of ZONES) {
          const next = move(tree, panel, target, zone);
          const key = JSON.stringify(next, (_, value) => (typeof value === 'number' ? Math.round(value * 100) : value));
          if (!seen.has(key)) { seen.set(key, next); queue.push(next); }
        }
      }
    }
  }
  return [...seen.values()];
};

const filled = (tree) => {
  const { panels, dividers } = computeLayout({ tree }, W, H);
  const all = [...Object.values(panels), ...dividers];
  for (let i = 0; i < all.length; i += 1) for (let j = i + 1; j < all.length; j += 1) assert.equal(overlaps(all[i], all[j]), false, JSON.stringify(tree));
  const area = all.reduce((sum, r) => sum + r.width * r.height, 0);
  assert.ok(area >= W * H - 200 && area <= W * H, `fills: ${JSON.stringify(tree)}`);
};

test('however the panels are moved, all three are there once and fill the window without overlapping', () => {
  const trees = reachable();
  assert.ok(trees.length > 20);
  for (const tree of trees) {
    assert.deepEqual(panelsIn(tree).sort(), ['agent0', 'agent1', 'graph']);
    filled(tree);
  }
});

test('moving: to a side, stacked, swapped, and to a whole side of the window', () => {
  const tree = three();
  assert.deepEqual(panelsIn(move(tree, 'agent1', 'graph', 'left')), ['agent1', 'graph', 'agent0']);
  assert.deepEqual(panelsIn(move(tree, 'graph', 'agent1', 'middle')), ['agent1', 'agent0', 'graph']);
  const stacked = computeLayout({ tree: move(tree, 'agent1', 'agent0', 'bottom') }, W, H).panels;
  assert.equal(stacked.agent0.x, stacked.agent1.x);
  assert.ok(stacked.agent1.y > stacked.agent0.y);
  const under = computeLayout({ tree: move(tree, 'graph', null, 'bottom') }, W, H).panels;
  assert.equal(under.graph.width, W);
  assert.ok(under.graph.y > under.agent0.y);
});

test('a dragged divider ends up where it was dragged, and only its two neighbours change', () => {
  for (const tree of reachable()) {
    for (const before of computeLayout({ tree }, W, H).dividers) {
      const target = (before.axis === 'x' ? before.x : before.y) + 15; // further can be past what the neighbour may shrink to
      const after = computeLayout({ tree: resize(tree, before.id, { x: target, y: target }, W, H) }, W, H).dividers.find((d) => d.id === before.id);
      assert.ok(Math.abs((before.axis === 'x' ? after.x : after.y) - target) <= 2, `${JSON.stringify(tree)} ${before.id}`);
    }
  }
  const tree = three();
  const was = computeLayout({ tree }, W, H).panels;
  const now = computeLayout({ tree: resize(tree, '0', { x: was.graph.width - 100, y: 0 }, W, H) }, W, H).panels;
  assert.ok(Math.abs(now.agent1.width - was.agent1.width) <= 1);
});

test('no panel can be dragged away to nothing', () => {
  for (const tree of reachable()) {
    for (const divider of computeLayout({ tree }, W, H).dividers) {
      for (const at of [-5000, 5000]) {
        for (const panel of Object.values(computeLayout({ tree: resize(tree, divider.id, { x: at, y: at }, W, H) }, W, H).panels)) {
          assert.ok(panel.width >= MIN_WIDTH - GAP && panel.height >= MIN_HEIGHT - GAP, `${panel.width}x${panel.height} ${JSON.stringify(tree)}`);
        }
      }
    }
  }
});

test('where a dropped panel goes', () => {
  const state = { tree: three() };
  const { graph } = computeLayout(state, W, H).panels;
  const at = (x, y) => { const drop = dropAt(state, 'agent1', { x, y }, W, H); return drop && [drop.target, drop.zone]; };
  assert.deepEqual(at(graph.width / 2, H / 2), ['graph', 'middle']);
  assert.deepEqual(at(60, H / 2), ['graph', 'left']);
  assert.deepEqual(at(graph.width / 2, H - 60), ['graph', 'bottom']);
  assert.deepEqual(at(graph.width / 2, H - 5), [null, 'bottom']);
  assert.equal(at(W - 150, H / 2), null, 'onto itself');
});

test('closing, adding and a bad saved layout', () => {
  assert.equal(remove(defaultTree(), 'agent0'), 'graph');
  assert.equal(remove(three(), 'graph').items.length, 3, 'the graph panel stays');
  assert.deepEqual(panelsIn(addAgent(remove(three(), 'agent0'))), ['graph', 'agent1', 'agent0']);
  assert.deepEqual(normalize({ tree: { dir: 'row', items: ['agent0', 'agent0'], sizes: [1, 1] }, ais: ['Nobody'], maximized: 'x' }, ['ChatGPT', 'Claude']),
    { tree: defaultTree(), ais: ['ChatGPT', 'Claude'], maximized: null });
  assert.equal(normalize({ tree: 'graph' }).tree, 'graph');
});

test('the web panel opens beside the graph and gives the room back when closed', () => {
  for (const tree of [defaultTree(), three(), 'graph', move(three(), 'graph', null, 'bottom')]) {
    const open = openWeb(tree);
    assert.deepEqual(panelsIn(open).sort(), [...panelsIn(tree), 'web'].sort());
    filled(open);
    assert.equal(openWeb(open), open);
    const back = closeWeb(open);
    assert.deepEqual(computeLayout({ tree: back }, W, H).panels, computeLayout({ tree }, W, H).panels, JSON.stringify(tree));
  }
  assert.deepEqual(panelsIn(openWeb(defaultTree())), ['graph', 'web', 'agent0']);
});
