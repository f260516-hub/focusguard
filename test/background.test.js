// Runs the real service worker against a fake `chrome` object.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dayKey } from '../src/core.js';

function fakeChrome(initial) {
  const store = structuredClone(initial);
  const listeners = {};
  const on = (name) => ({ addListener: (fn) => { (listeners[name] ??= []).push(fn); } });
  const state = { tab: { id: 7, windowId: 1, url: 'https://github.com/' }, focused: true, idle: 'active', updates: [], badge: '' };
  const chrome = {
    runtime: { id: 'test', getURL: (p) => `chrome-extension://test/${p}`, onInstalled: on('installed'), onStartup: on('startup'), onMessage: on('message') },
    storage: { local: {
      get: async (keys) => Object.fromEntries((Array.isArray(keys) ? keys : [keys]).filter((k) => k in store).map((k) => [k, structuredClone(store[k])])),
      set: async (obj) => { Object.assign(store, structuredClone(obj)); },
    } },
    tabs: {
      query: async () => [state.tab],
      update: async (id, { url }) => { state.updates.push({ id, url }); state.tab.url = url; },
      onActivated: on('activated'), onUpdated: on('updated'),
    },
    windows: { get: async () => ({ focused: state.focused }), onFocusChanged: on('focus') },
    idle: { queryState: async () => state.idle, onStateChanged: on('idle') },
    alarms: { create: () => {}, onAlarm: on('alarm') },
    action: { setBadgeText: async ({ text }) => { state.badge = text; }, setBadgeBackgroundColor: async () => {} },
  };
  const fire = async (name, ...args) => { for (const fn of listeners[name] ?? []) await fn(...args); };
  const message = (msg) => new Promise((resolve) => { listeners.message[0](msg, { tab: state.tab }, resolve); });
  return { chrome, state, store, fire, message };
}

test('the service worker blocks a site over its limit and lets snoozes through', async () => {
  const today = dayKey(Date.now());
  const fake = fakeChrome({
    settings: { focusHours: [], rules: [{ domain: 'reddit.com', mode: 'limit', limitMinutes: 20 }, { domain: 'youtube.com', mode: 'limit', limitMinutes: 30 }] },
    usage: { [today]: { 'reddit.com': 20 * 60, 'youtube.com': 25 * 60 } },
  });
  globalThis.chrome = fake.chrome;
  await import('../src/background.js');

  fake.state.tab.url = 'https://www.youtube.com/watch?v=1';
  await fake.fire('updated', 7, { url: fake.state.tab.url });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fake.state.updates.length, 0);
  assert.equal(fake.state.badge, '5m');                                    // 5 minutes left on YouTube

  fake.state.tab.url = 'https://old.reddit.com/r/programming';
  await fake.fire('activated', { tabId: 7 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fake.state.updates.length, 1);
  const blocked = new URL(fake.state.updates[0].url);
  assert.equal(blocked.pathname, '/blocked.html');
  assert.equal(blocked.searchParams.get('reason'), 'limit');
  assert.equal(blocked.searchParams.get('rule'), 'reddit.com');

  // The block page itself is not re-blocked, and asks about the site.
  await fake.fire('alarm', { name: 'tick' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fake.state.updates.length, 1);
  const check = await fake.message({ type: 'check', domain: 'reddit.com' });
  assert.equal(check.reason, 'limit');

  const r = await fake.message({ type: 'snooze', rule: 'reddit.com', returnTo: 'https://old.reddit.com/r/programming' });
  assert.equal(r.ok, true);
  assert.equal(fake.state.updates.at(-1).url, 'https://old.reddit.com/r/programming');
  await fake.fire('activated', { tabId: 7 });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fake.state.updates.length, 2);                              // allowed during the snooze

  const s = await fake.message({ type: 'saveSettings', settings: { rules: [{ domain: 'Reddit.com', mode: 'block' }] } });
  assert.deepEqual(s.rules, [{ domain: 'reddit.com', mode: 'block' }]);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(new URL(fake.state.updates.at(-1).url).searchParams.get('reason'), 'blocked');
});
