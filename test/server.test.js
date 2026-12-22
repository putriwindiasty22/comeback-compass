'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { sessions, freshAccessToken } = require('../server');
test('parallel calls share one single-use refresh token exchange', async () => {
  const sid = 'test-session';
  sessions.set(sid, { tokens: { access_token: 'old', refresh_token: 'refresh-once', expiresAt: 0 },
    user: null, expiresAt: Date.now() + 60000 });
  const originalFetch = global.fetch; let calls = 0;
  global.fetch = async () => { calls += 1;
    await new Promise(r => setTimeout(r, 20));
    return { ok: true, status: 200, json: async () => ({
      access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 }) }; };
  try {
    const session = { sid, ...sessions.get(sid) };
    const tokens = await Promise.all([freshAccessToken(session),
      freshAccessToken(session), freshAccessToken(session)]);
    assert.deepEqual(tokens, ['new-access', 'new-access', 'new-access']);
    assert.equal(calls, 1);
    assert.equal(sessions.get(sid).tokens.refresh_token, 'new-refresh');
  } finally { global.fetch = originalFetch; sessions.delete(sid); }
});
