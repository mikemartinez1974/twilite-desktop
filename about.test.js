import test from 'node:test';
import assert from 'node:assert/strict';
import { ABOUT_BUTTONS, RELEASES, aboutText, showAbout } from './about.js';

test('the About box names the version, and says whether this is the installed app', () => {
  const installed = aboutText({ version: '0.0.2', installed: true, electron: '45.4.1', chrome: '140.0' });
  assert.equal(installed.message, 'Twilite 0.0.2');
  assert.match(installed.detail, /installed app/);
  assert.match(installed.detail, /Electron 45\.4\.1 · Chromium 140\.0/);
  assert.match(aboutText({ version: '0.0.2', installed: false }).detail, /source folder/);
});

const run = async (response) => {
  const calls = { checked: 0, opened: [], shown: null };
  const dialog = { async showMessageBox(_window, options) { calls.shown = options; return { response }; } };
  const shell = { async openExternal(url) { calls.opened.push(url); } };
  const updates = { async check(options) { calls.checked += 1; calls.options = options; } };
  await showAbout({ dialog, shell, getWindow: () => null, updates, info: { version: '0.0.2', installed: true } });
  return calls;
};

test('OK just closes it; the other buttons check for updates or open the release page', async () => {
  const ok = await run(ABOUT_BUTTONS.OK);
  assert.equal(ok.checked, 0);
  assert.deepEqual(ok.opened, []);
  assert.match(ok.shown.message, /0\.0\.2/);

  const check = await run(ABOUT_BUTTONS.Check);
  assert.equal(check.checked, 1);
  assert.deepEqual(check.options, { asked: true });

  const page = await run(ABOUT_BUTTONS.Releases);
  assert.deepEqual(page.opened, [RELEASES]);
});
