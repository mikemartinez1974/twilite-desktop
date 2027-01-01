// Draws what is around the panels: a bar over each (the web panel has a second, for the address) (drag it to move the panel, double-click it to fill the window) and the dividers between them. The pages themselves are laid over this by main.js.
let press = null; // { kind: 'resize' | 'move', id, x, y, started }

const element = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const place = (node, rect) => Object.assign(node.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
const choose = (options, value, onChange, title) => {
  const select = element('select', { title }, ...Object.entries(options).map(([key, label]) => element('option', { value: key, textContent: label })));
  select.value = value;
  select.addEventListener('change', () => onChange(select.value));
  return select;
};
const button = (textContent, title, onClick, disabled = false) => {
  const node = element('button', { textContent, title, disabled });
  node.addEventListener('click', onClick);
  return node;
};

const send = (message) => window.frame.send(message);

// The one line being spoken. It outlives the bars, which are drawn again on every change.
let playing = null;
window.frame.onPlay((sound) => {
  if (playing) { playing.onended = null; playing.onerror = null; playing.pause(); URL.revokeObjectURL(playing.src); playing = null; }
  if (!sound) return;
  const audio = new Audio(URL.createObjectURL(new Blob([sound], { type: 'audio/mpeg' })));
  const done = (failed) => {
    if (playing !== audio) return;
    playing = null;
    URL.revokeObjectURL(audio.src);
    send({ type: 'spoken', failed, seconds: audio.currentTime });
  };
  audio.onended = () => done('');
  audio.onerror = () => done('the sound could not be read');
  playing = audio;
  audio.play().catch((error) => done(error.message));
});

// Asked once, on first run (and from the Agents menu).
const ask = (names) => element('div', { className: 'welcome' },
  element('h1', { textContent: 'Which AI do you use?' }),
  element('p', { textContent: 'It opens beside your graph. You sign in on its own page, once. Twilite does not read or keep your password.' }),
  element('div', { className: 'choices' }, ...names.map((name) => button(name, `Open ${name} beside the graph`, () => send({ type: 'pick', value: name })))),
  button('Not now', 'Go to the graph. You can pick an AI in any agent panel', () => send({ type: 'skip' }))
);

// Enter goes there; clicking in selects what is there, ready to be typed over.
const addressBox = (url) => {
  const input = element('input', { className: 'address', value: url, placeholder: 'Search or type an address', spellcheck: false });
  input.addEventListener('focus', () => input.select());
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') { send({ type: 'go', value: input.value }); input.blur(); }
    if (event.key === 'Escape') { input.value = url; input.blur(); }
  });
  return input;
};

// Saves this page, or takes it back. Right-click for more.
const star = (starred, disabled) => {
  const node = button(starred ? '★' : '☆', starred ? 'Remove bookmark (Ctrl+D)' : 'Bookmark this page (Ctrl+D)', () => send({ type: 'star' }), disabled);
  node.addEventListener('contextmenu', (event) => { event.preventDefault(); send({ type: 'star-menu' }); });
  return node;
};

window.frame.onState((state) => {
  const { layout, names } = state;
  if (state.welcome) {
    document.body.replaceChildren(document.querySelector('script'), ask(names));
    return;
  }
  // the bars are drawn again on every change, so keep what is being typed
  const box = document.activeElement?.classList.contains('address') ? document.activeElement : null;
  const typing = box && { value: box.value, start: box.selectionStart, end: box.selectionEnd };
  const nodes = [];
  for (const [panel, rect] of Object.entries(layout.panels)) {
    let controls;
    let name = 'Graph';
    let second = null;
    if (panel === 'graph') {
      const { offer, note } = state;
      controls = offer ? [
        element('b', { textContent: 'Graph' }),
        element('span', { className: `line${offer.removes ? ' removes' : ''}`, textContent: `Changes copied: ${offer.summary}`, title: offer.summary }),
        button('Apply', 'Paste these changes into the graph in focus (Ctrl+Shift+V). Undo takes them back', () => send({ type: 'apply' })),
        button('Dismiss', 'Leave the graph as it is', () => send({ type: 'dismiss' }))
      ] : [
        element('b', { textContent: 'Graph' }),
        element('span', { className: 'line', textContent: note, title: note }),
        button('Add to chat', "Put the selected cards in the chat's message box. You send it (Ctrl+Shift+C)", () => send({ type: 'copy' })),
        button('📷', "Put a picture of the graph, or of the web panel if you used it last, in the chat's message box. You send it (Ctrl+Shift+S)", () => send({ type: 'picture' })),
        button('+ Agent', 'Add an agent panel', () => send({ type: 'add' }), state.agents >= 2),
        button('+ Web', 'Open the web panel (Ctrl+L)', () => send({ type: 'open-web' }))
      ];
    } else if (panel === 'web') {
      const { url, back, forward } = state.web;
      name = 'Web';
      controls = [
        element('b', { textContent: 'Web' }),
        element('span', { className: 'spacer' }),
        button('Add to graph', 'Save this page as a card in the graph', () => send({ type: 'add-page' }), !url),
        button('↗', 'Open in my browser', () => send({ type: 'outside' }), !url),
        button('✕', 'Close the web panel', () => send({ type: 'close-web' }))
      ];
      second = element('div', { className: 'bar second' },
        button('←', 'Back (Alt+Left)', () => send({ type: 'back' }), !back),
        button('→', 'Forward', () => send({ type: 'forward' }), !forward),
        button('⟳', 'Reload', () => send({ type: 'web-reload' }), !url),
        addressBox(url),
        star(state.web.starred, !url),
        button('☰', 'Your bookmarks', () => send({ type: 'bookmarks-menu' })));
    } else {
      name = state.ais[Number(panel.slice(-1))];
      const on = state.voice.on.includes(panel);
      const line = state.voice.line?.panel === panel ? state.voice.line.say : '';
      controls = [
        choose(Object.fromEntries(names.map((n) => [n, n])), name, (value) => send({ type: 'ai', panel, value }), 'Which AI this panel shows'),
        line ? element('span', { className: 'line', textContent: `Speaking: ${line}`, title: line }) : element('span', { className: 'spacer' }),
        ...(line ? [button('Stop', 'Stop speaking', () => send({ type: 'stop-speaking' }))] : []),
        ...(state.voice.can.includes(name) ? [button(on ? '🔊 Speak: on' : '🔈 Speak', 'Speak the say commands in new replies. While on, the app reads the code blocks in this chat', () => send({ type: 'speak', panel }))] : []),
        button('Add to graph', 'Put this conversation in the graph as a Chat card that points back to it. Nothing in the chat is read or sent', () => send({ type: 'add-chat', panel })),
        button('⟳', 'Reload', () => send({ type: 'reload', panel })),
        button('✕', 'Close this panel. Its conversation is kept while the app is open', () => send({ type: 'close', panel }))
      ];
    }
    const bar = element('div', { className: `bar${panel === 'graph' && state.offer ? ' ready' : ''}`, title: state.maximized ? 'Double-click to restore' : 'Drag to move. Double-click to fill the window' }, ...controls);
    const onBar = (event) => !event.target.closest('select, button');
    bar.addEventListener('pointerdown', (event) => {
      if (event.button === 0 && onBar(event)) press = { kind: 'move', id: panel, x: event.clientX, y: event.clientY, started: false };
    });
    bar.addEventListener('dblclick', (event) => { if (onBar(event)) send({ type: 'maximize', panel }); });
    const node = element('div', { className: 'panel' }, bar, ...(second ? [second] : []), element('div', { className: 'hold', textContent: name }));
    place(node, rect);
    nodes.push(node);
  }
  for (const divider of layout.dividers) {
    const node = element('div', { className: `divider ${divider.axis}` });
    place(node, divider);
    node.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      press = { kind: 'resize', id: divider.id, x: event.clientX, y: event.clientY, started: false };
    });
    nodes.push(node);
  }
  if (state.preview) {
    const outline = element('div', { className: 'preview' });
    place(outline, state.preview);
    nodes.push(outline);
  }
  const script = document.querySelector('script');
  document.body.replaceChildren(script, ...nodes);
  const address = document.querySelector('.address');
  if (!address) return;
  if (state.web.focus) address.focus();
  else if (typing) {
    address.focus();
    address.value = typing.value;
    address.setSelectionRange(typing.start, typing.end);
  }
});

// listened for on the window, because what was pressed is redrawn as it moves
window.addEventListener('pointermove', (event) => {
  if (!press) return;
  if (!(event.buttons & 1)) { stop(); return; }
  if (!press.started) {
    if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < 5) return;
    press.started = true;
    document.body.classList.add('dragging');
    send({ type: 'drag-start' });
  }
  const point = { x: event.clientX, y: event.clientY };
  send(press.kind === 'resize' ? { type: 'resize', divider: press.id, ...point } : { type: 'move', panel: press.id, ...point });
});
const stop = (cancel = false) => {
  if (!press) return;
  const { started } = press;
  press = null;
  if (!started) return;
  document.body.classList.remove('dragging');
  send({ type: 'drag-end', cancel });
};
window.addEventListener('pointerup', () => stop());
window.addEventListener('keydown', (event) => { if (event.key === 'Escape') stop(true); });
window.addEventListener('blur', () => stop(true));
