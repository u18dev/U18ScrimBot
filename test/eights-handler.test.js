import test from 'node:test';
import assert from 'node:assert/strict';
import { setupEights } from '../src/eights.js';

test('8s setup exposes its interaction handler and registers voice listener', async () => {
  const listeners = new Map();
  const client = { on: (event, listener) => listeners.set(event, listener) };
  const db = { exec() {} };
  const eights = setupEights(client, db);
  assert.equal(typeof eights.handle, 'function');
  assert.equal(typeof listeners.get('voiceStateUpdate'), 'function');
  assert.equal(await eights.handle({ inGuild: () => false }), false);
  assert.equal(await eights.handle({ inGuild: () => true, isButton: () => false, isStringSelectMenu: () => false }), false);
});
