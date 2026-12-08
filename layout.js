// Where the panels go: one graph panel, up to two agent panels and a web panel, arranged any way. No Electron here, so it can be tested.
//
// The arrangement is a tree. A leaf is a panel's id. A node is { dir: 'row' | 'col', items: [...], sizes: [...] }, its items side by side (row)
// or stacked (col), each with its share of the space. A node never holds one item, nor a node of its own direction.
export const HEADER = 38;
export const GAP = 8;
export const MIN_WIDTH = 260;
export const MIN_HEIGHT = 150;
export const EDGE = 28; // this close to the window's edge, a dropped panel takes the whole side
export const GRAPH = 'graph';
export const AGENTS = ['agent0', 'agent1'];
export const WEB = 'web';
export const DEFAULT_AIS = ['ChatGPT', 'Claude'];
const PANELS = [GRAPH, ...AGENTS, WEB];

export const defaultTree = () => ({ dir: 'row', items: [GRAPH, 'agent0'], sizes: [0.6, 0.4] });

export const panelsIn = (tree) => (typeof tree === 'string' ? [tree] : tree.items.flatMap(panelsIn));

// Removes single-item nodes, folds a node into a parent of the same direction, and makes each node's shares add to 1.
const tidy = (tree) => {
  if (typeof tree === 'string') return tree;
  const items = [];
  const sizes = [];
  tree.items.forEach((item, index) => {
    const child = item === null ? null : tidy(item);
    if (child === null) return;
    const share = tree.sizes[index] > 0 ? tree.sizes[index] : 1 / tree.items.length;
    if (typeof child !== 'string' && child.dir === tree.dir) {
      child.items.forEach((grandchild, i) => { items.push(grandchild); sizes.push(share * child.sizes[i]); });
    } else { items.push(child); sizes.push(share); }
  });
  if (!items.length) return null;
  if (items.length === 1) return items[0];
  const total = sizes.reduce((sum, size) => sum + size, 0);
  return { dir: tree.dir, items, sizes: sizes.map((size) => size / total) };
};

const replace = (tree, panel, value) => {
  if (tree === panel) return value;
  if (typeof tree === 'string') return tree;
  return { ...tree, items: tree.items.map((item) => replace(item, panel, value)) };
};

// Moving halves what a panel lands on, so repeated moves could squeeze one to nothing: no item is left with less than a fair share.
const roomy = (tree) => (typeof tree === 'string' ? tree
  : tidy({ ...tree, items: tree.items.map(roomy), sizes: tree.sizes.map((size) => Math.max(size, 0.22)) }));

export const remove = (tree, panel) => (panel === GRAPH ? tree : tidy(replace(tree, panel, null)));

// A new agent panel takes a share of the right-hand side.
export const addAgent = (tree) => {
  const open = panelsIn(tree);
  const panel = AGENTS.find((id) => !open.includes(id));
  if (!panel) return tree;
  const part = 1 / (open.length + 1);
  return tidy({ dir: 'row', items: [tree, panel], sizes: [1 - part, part] });
};

const closeInto = (tree) => {
  if (typeof tree === 'string') return tree;
  const web = tree.items.indexOf(WEB);
  const graph = tree.items.indexOf(GRAPH);
  if (web < 0 || graph < 0) return { ...tree, items: tree.items.map(closeInto) };
  const sizes = tree.sizes.map((size, i) => (i === graph ? size + tree.sizes[web] : size));
  return { ...tree, items: tree.items.map((item, i) => (i === web ? null : item)), sizes };
};

// The web panel opens beside the graph, taking half of it, and gives that back when it closes.
export const openWeb = (tree) => (panelsIn(tree).includes(WEB) ? tree : tidy(replace(tree, GRAPH, { dir: 'row', items: [GRAPH, WEB], sizes: [0.5, 0.5] })));
export const closeWeb = (tree) => (panelsIn(tree).includes(WEB) ? tidy(closeInto(tree)) : tree);

// Moves a panel: onto the middle of another the two swap places; onto a side of one it goes there. A target of null means a side of the window.
export const move = (tree, panel, target, zone) => {
  const open = panelsIn(tree);
  if (!open.includes(panel) || open.length < 2 || panel === target || (target && !open.includes(target))) return tree;
  if (zone === 'middle') {
    if (!target) return tree;
    return replace(replace(replace(tree, panel, '?'), target, panel), '?', target);
  }
  const without = tidy(replace(tree, panel, null));
  const dir = zone === 'left' || zone === 'right' ? 'row' : 'col';
  const first = zone === 'left' || zone === 'top';
  const beside = target || without;
  const part = target ? 0.5 : 1 / open.length;
  const node = { dir, items: first ? [panel, beside] : [beside, panel], sizes: first ? [part, 1 - part] : [1 - part, part] };
  return roomy(tidy(target ? replace(without, target, node) : node));
};

const valid = (tree, seen) => {
  if (typeof tree === 'string') {
    if (!PANELS.includes(tree) || seen.has(tree)) return false;
    seen.add(tree);
    return true;
  }
  return Boolean(tree) && (tree.dir === 'row' || tree.dir === 'col') && Array.isArray(tree.items) && Array.isArray(tree.sizes)
    && tree.items.length > 1 && tree.items.every((item) => valid(item, seen));
};

// A saved layout, or part of one, made whole and sensible.
export const normalize = (saved = {}, names = []) => {
  const seen = new Set();
  const tree = valid(saved.tree, seen) && seen.has(GRAPH) ? tidy(saved.tree) : defaultTree();
  const ais = [0, 1].map((index) => (names.includes(saved.ais?.[index]) || !names.length ? saved.ais?.[index] : null) || DEFAULT_AIS[index]);
  return { tree, ais, maximized: panelsIn(tree).includes(saved.maximized) ? saved.maximized : null };
};

const box = (x, y, width, height) => ({ x: Math.round(x), y: Math.round(y), width: Math.max(0, Math.round(width)), height: Math.max(0, Math.round(height)) });

const walk = (tree, rect, path, panels, dividers) => {
  if (typeof tree === 'string') { panels[tree] = rect; return; }
  const across = tree.dir === 'row';
  const space = (across ? rect.width : rect.height) - GAP * (tree.items.length - 1);
  let at = across ? rect.x : rect.y;
  let used = 0;
  let total = 0;
  tree.items.forEach((item, index) => {
    total += tree.sizes[index];
    // measured from the start, so that rounding never leaves a gap or an overlap
    const end = index === tree.items.length - 1 ? space : Math.round(space * total);
    const length = end - used;
    used = end;
    walk(item, across ? box(at, rect.y, length, rect.height) : box(rect.x, at, rect.width, length), [...path, index], panels, dividers);
    at += length;
    if (index < tree.items.length - 1) {
      dividers.push({ id: [...path, index].join('.'), axis: across ? 'x' : 'y', ...(across ? box(at, rect.y, GAP, rect.height) : box(rect.x, at, rect.width, GAP)) });
      at += GAP;
    }
  });
};

// `panels` are whole panels (header included), `dividers` the strips between them.
export const computeLayout = (state, width, height) => {
  const whole = box(0, 0, width, height);
  if (state.maximized) return { panels: { [state.maximized]: whole }, dividers: [] };
  const panels = {};
  const dividers = [];
  walk(state.tree, whole, [], panels, dividers);
  return { panels, dividers };
};

// The least a part of the tree needs along a direction.
const least = (tree, dir) => {
  const one = dir === 'row' ? MIN_WIDTH : MIN_HEIGHT;
  if (typeof tree === 'string') return one;
  const parts = tree.items.map((item) => least(item, dir));
  return tree.dir === dir ? parts.reduce((sum, part) => sum + part, 0) + GAP * (parts.length - 1) : Math.max(...parts);
};

// The tree after a divider has been dragged to a point. Only the two items beside the divider change.
export const resize = (tree, id, point, width, height) => {
  const path = String(id).split('.').map(Number);
  const index = path.pop();
  const copy = structuredClone(tree);
  let node = copy;
  let rect = box(0, 0, width, height);
  for (const step of path) {
    const { panels } = computeLayout({ tree: { ...node, items: node.items.map((_, i) => `p${i}`) } }, rect.width, rect.height);
    const inner = panels[`p${step}`];
    rect = box(rect.x + inner.x, rect.y + inner.y, inner.width, inner.height);
    node = node.items?.[step];
    if (!node) return tree;
  }
  if (typeof node === 'string' || !(index >= 0 && index < node.items.length - 1)) return tree;
  const across = node.dir === 'row';
  const space = (across ? rect.width : rect.height) - GAP * (node.items.length - 1);
  const before = node.sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
  const pair = node.sizes[index] + node.sizes[index + 1];
  const start = (across ? rect.x : rect.y) + space * before + GAP * index;
  const low = least(node.items[index], node.dir);
  const high = space * pair - least(node.items[index + 1], node.dir);
  const wanted = (across ? point.x : point.y) - start;
  const length = high < low ? (space * pair) / 2 : Math.min(high, Math.max(low, wanted));
  node.sizes[index] = length / space;
  node.sizes[index + 1] = pair - length / space;
  return copy;
};

const half = (rect, zone) => {
  if (zone === 'left') return box(rect.x, rect.y, rect.width / 2, rect.height);
  if (zone === 'right') return box(rect.x + rect.width / 2, rect.y, rect.width / 2, rect.height);
  if (zone === 'top') return box(rect.x, rect.y, rect.width, rect.height / 2);
  if (zone === 'bottom') return box(rect.x, rect.y + rect.height / 2, rect.width, rect.height / 2);
  return rect;
};

// Where a dragged panel would go if dropped at a point: { target, zone, preview }, or null.
export const dropAt = (state, panel, point, width, height) => {
  const { panels } = computeLayout(state, width, height);
  const count = Object.keys(panels).length;
  if (count < 2) return null;
  const edges = { left: point.x, right: width - point.x, top: point.y, bottom: height - point.y };
  const [nearest, distance] = Object.entries(edges).sort((a, b) => a[1] - b[1])[0];
  if (distance < EDGE) {
    const whole = box(0, 0, width, height);
    const part = 1 / count;
    const strip = nearest === 'left' || nearest === 'right' ? width * part : height * part;
    const preview = nearest === 'left' ? box(0, 0, strip, height) : nearest === 'right' ? box(width - strip, 0, strip, height)
      : nearest === 'top' ? box(0, 0, width, strip) : box(0, height - strip, width, strip);
    return { target: null, zone: nearest, preview: preview || whole };
  }
  const found = Object.entries(panels).find(([, r]) => point.x >= r.x && point.x < r.x + r.width && point.y >= r.y && point.y < r.y + r.height);
  if (!found || found[0] === panel) return null;
  const [target, rect] = found;
  const across = (point.x - rect.x) / rect.width;
  const down = (point.y - rect.y) / rect.height;
  const sides = { left: across, right: 1 - across, top: down, bottom: 1 - down };
  const [side, how] = Object.entries(sides).sort((a, b) => a[1] - b[1])[0];
  const zone = how < 0.3 ? side : 'middle';
  return { target, zone, preview: half(rect, zone) };
};
