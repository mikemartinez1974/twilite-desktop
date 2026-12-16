import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createUpdates, READY } from './updates.js';

const setup = ({ installed = true, answer = READY.Later } = {}) => {
  const updater = Object.assign(new EventEmitter(), { calls: [], quit: null, async checkForUpdates() { this.calls.push('check'); }, quitAndInstall(...args) { this.quit = args; } });
  const said = [];
  const dialog = { async showMessageBox(_window, options) { said.push(options); return { response: answer }; } };
  const updates = createUpdates({ updater, dialog, getWindow: () => null, version: '0.0.2', installed });
  return { updater, said, updates };
};

test('a copy run from the source never checks, and says why when asked', async () => {
  const { updater, said, updates } = setup({ installed: false });
  assert.equal(await updates.check(), false);
  assert.equal(updater.calls.length, 0);
  assert.equal(said.length, 0);
  await updates.check({ asked: true });
  assert.equal(updater.calls.length, 0);
  assert.match(said[0].message, /installed app/);
});

test('the installed app checks, and downloads by itself but installs only when you say', () => {
  const { updater, updates } = setup();
  assert.equal(updater.autoDownload, true);
  assert.equal(updater.autoInstallOnAppQuit, true);
  return updates.check().then(() => assert.deepEqual(updater.calls, ['check']));
});

test('when you ask and there is nothing newer, it says so; when it checks by itself, it stays quiet', async () => {
  const quiet = setup();
  await quiet.updates.check();
  quiet.updater.emit('update-not-available');
  assert.equal(quiet.said.length, 0);

  const asked = setup();
  await asked.updates.check({ asked: true });
  asked.updater.emit('update-not-available');
  assert.match(asked.said[0].message, /up to date/);
  assert.match(asked.said[0].detail, /version 0\.0\.2/);
});

test('a finished download asks first, and restarts only on Restart', async () => {
  const later = setup({ answer: READY.Later });
  later.updater.emit('update-downloaded', { version: '0.0.3' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.match(later.said[0].message, /0\.0\.3 is ready/);
  assert.equal(later.updater.quit, null);

  const now = setup({ answer: READY.Restart });
  now.updater.emit('update-downloaded', { version: '0.0.3' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(now.updater.quit, [false, true]);
});

test('once an update is downloaded it does not check again', async () => {
  const { updater, updates } = setup();
  updater.emit('update-downloaded', { version: '0.0.3' });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(await updates.check(), false);
  assert.equal(updater.calls.length, 0);
});

test('a failed check says so only when you asked, and only once', async () => {
  const quiet = setup();
  await quiet.updates.check();
  quiet.updater.emit('error', new Error('offline'));
  assert.equal(quiet.said.length, 0);

  const asked = setup();
  asked.updater.checkForUpdates = async function () { this.emit('error', new Error('offline')); throw new Error('offline'); };
  await asked.updates.check({ asked: true });
  assert.equal(asked.said.length, 1);
  assert.match(asked.said[0].message, /Could not check/);
});
