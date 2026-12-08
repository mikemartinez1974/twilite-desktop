import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));

// frame.js and the preload run only inside the app, so nothing else here would notice a typing mistake in them.
test('every script can be read, and every one the app needs goes into the installer', () => {
  const scripts = fs.readdirSync(here).filter((name) => /\.c?js$/.test(name) && !name.includes('.test.'));
  const packed = JSON.parse(fs.readFileSync(`${here}package.json`, 'utf8')).build.files;
  for (const name of scripts) {
    execFileSync(process.execPath, ['--check', `${here}${name}`], { stdio: 'pipe' });
    assert.ok(packed.includes(name), `${name} is missing from build.files`);
  }
});
