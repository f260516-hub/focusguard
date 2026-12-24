import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SETTINGS, MAX_GAP_MS, Tracker, addUsage, dayKey, decide, domainOf, inFocusHours, matchRule,
  memoryStorage, normaliseDomain, streak, summarise, topSites,
} from '../src/core.js';

process.env.TZ = 'UTC';
const at = (s) => new Date(s).getTime();          // local time (TZ fixed for the tests)
const settings = { ...DEFAULT_SETTINGS, focusHours: [] };

test('domains: www, subdomains, non-web pages', () => {
  assert.equal(domainOf('https://www.YouTube.com/watch?v=1'), 'youtube.com');
  assert.equal(domainOf('http://m.reddit.com/r/x'), 'm.reddit.com');
  assert.equal(domainOf('chrome://extensions'), null);
  assert.equal(domainOf('not a url'), null);
  assert.equal(normaliseDomain(' https://www.Twitch.tv/abc '), 'twitch.tv');
  assert.equal(normaliseDomain('localhost'), null);
});

test('the most specific rule wins and lookalikes do not match', () => {
  const rules = [{ domain: 'google.com', mode: 'limit', limitMinutes: 60 }, { domain: 'news.google.com', mode: 'block' }];
  assert.equal(matchRule('news.google.com', rules).mode, 'block');
  assert.equal(matchRule('mail.google.com', rules).domain, 'google.com');
  assert.equal(matchRule('notgoogle.com', rules), null);
  assert.equal(matchRule('google.com.evil.io', rules), null);
});

test('usage is split across midnight', () => {
  const u = addUsage({}, 'youtube.com', at('2026-12-24T23:58:00'), at('2026-12-25T00:03:00'));
  assert.equal(u['2026-12-24']['youtube.com'], 120);
  assert.equal(u['2026-12-25']['youtube.com'], 180);
});

test('focus hours, including windows that cross midnight', () => {
  const w = [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' }, { days: [5], start: '22:00', end: '02:00' }];
  assert.equal(inFocusHours(w, at('2026-12-21T10:30:00')), true);    // Monday morning
  assert.equal(inFocusHours(w, at('2026-12-21T12:00:00')), false);   // end is exclusive
  assert.equal(inFocusHours(w, at('2026-12-26T10:30:00')), false);   // Saturday
  assert.equal(inFocusHours(w, at('2026-12-25T23:00:00')), true);    // Friday night
  assert.equal(inFocusHours(w, at('2026-12-26T01:30:00')), true);    // early Saturday, from Friday's window
  assert.equal(inFocusHours(w, at('2026-12-27T01:30:00')), false);   // early Sunday: no Saturday window
});

test('decisions: limit, block, snooze, session, focus hours', () => {
  const now = at('2026-12-24T15:00:00');
  const usage = { '2026-12-24': { 'youtube.com': 29 * 60, 'm.youtube.com': 30, 'github.com': 9999 } };
  const state = { snoozes: {}, snoozeCount: {}, session: null };
  let d = decide('youtube.com', now, settings, usage, state);
  assert.equal(d.action, 'allow'); assert.equal(d.remainingSeconds, 30);
  usage['2026-12-24']['m.youtube.com'] = 60;                     // subdomain time counts toward the rule
  d = decide('www.youtube.com', now, settings, usage, state);
  assert.deepEqual([d.action, d.reason, d.canSnooze], ['block', 'limit', true]);
  assert.equal(decide('github.com', now, settings, usage, state).action, 'allow');
  const s2 = { ...settings, rules: [...settings.rules, { domain: 'tiktok.com', mode: 'block' }] };
  assert.deepEqual([decide('tiktok.com', now, s2, usage, state).reason, decide('tiktok.com', now, s2, usage, state).canSnooze], ['blocked', false]);
  assert.equal(decide('youtube.com', now, settings, usage, { ...state, snoozes: { 'youtube.com': now + 1000 } }).action, 'allow');
  assert.equal(decide('reddit.com', now, settings, {}, { ...state, session: { endsAt: now + 1 } }).reason, 'session');
  assert.equal(decide('reddit.com', now, settings, {}, { ...state, session: { endsAt: now + 1 }, snoozes: { 'reddit.com': now + 99 } }).reason, 'session');
  const focus = { ...settings, focusHours: [{ days: [4], start: '14:00', end: '16:00' }] };
  assert.equal(decide('reddit.com', now, focus, {}, state).reason, 'focus');
  assert.equal(decide('reddit.com', now, settings, {}, { ...state, snoozeCount: { '2026-12-24': 3 } }).action, 'allow');
});

test('statistics: week summary, top sites and streaks', () => {
  const now = at('2026-12-24T12:00:00');
  const usage = {
    '2026-12-20': { 'youtube.com': 7200 },                        // over the 60-minute goal
    '2026-12-21': { 'youtube.com': 600 },
    '2026-12-22': { 'github.com': 9000 },                          // unlimited site: does not count
    '2026-12-23': { 'reddit.com': 1200, 'youtube.com': 1200 },
    '2026-12-24': { 'youtube.com': 300, 'github.com': 600 },
  };
  const week = summarise(usage, settings, now, 7);
  assert.equal(week.length, 7);
  assert.deepEqual(week.at(-1), { day: '2026-12-24', totalSeconds: 900, limitedSeconds: 300 });
  assert.deepEqual(topSites(usage, now).map((x) => x.domain), ['github.com', 'youtube.com']);
  assert.equal(streak(usage, settings, now), 4);                   // Dec 21 to Dec 24
});

function clock(start) {
  let t = at(start);
  const now = () => t;
  now.advance = (ms) => { t += ms; };
  return now;
}

test('tracker counts only visible, focused, active time', async () => {
  const now = clock('2026-12-24T15:00:00');
  const tr = new Tracker({ storage: memoryStorage(), now });
  await tr.update({ url: 'https://www.youtube.com/watch?v=x' });
  now.advance(60_000);
  await tr.update({ url: 'https://youtube.com/feed' });                 // same site, new page
  now.advance(30_000);
  await tr.update({ url: 'https://youtube.com/feed', focused: false }); // switched to another app
  now.advance(10 * 60_000);
  await tr.update({ url: 'https://youtube.com/feed', idle: true });     // nothing counted while away
  now.advance(5 * 60_000);
  await tr.update({ url: 'https://github.com/' });
  now.advance(45_000);
  const snap = await tr.snapshot('https://github.com/');
  assert.deepEqual(snap.top, [{ domain: 'youtube.com', seconds: 90 }, { domain: 'github.com', seconds: 45 }]);
});

test('tracker caps a single gap (sleep or a stopped service worker)', async () => {
  const now = clock('2026-12-24T15:00:00');
  const storage = memoryStorage();
  const tr = new Tracker({ storage, now });
  await tr.update({ url: 'https://reddit.com/' });
  now.advance(3 * 3600_000);                                            // laptop slept for 3 hours
  await tr.update({ url: 'https://reddit.com/' });
  assert.equal(storage.dump().usage['2026-12-24']['reddit.com'], MAX_GAP_MS / 1000);
});

test('tracker blocks at the limit, and snoozes are limited per day', async () => {
  const now = clock('2026-12-24T15:00:00');
  const storage = memoryStorage({ settings: { rules: [{ domain: 'reddit.com', mode: 'limit', limitMinutes: 2 }], focusHours: [], maxSnoozesPerDay: 2, snoozeMinutes: 5 } });
  const tr = new Tracker({ storage, now });
  let d;
  for (let i = 0; i < 3; i++) { d = await tr.update({ url: 'https://reddit.com/' }); now.advance(60_000); }
  d = await tr.update({ url: 'https://reddit.com/' });
  assert.deepEqual([d.action, d.reason], ['block', 'limit']);
  assert.equal(storage.dump().state.current, null);                    // blocked page time is not counted
  assert.equal((await tr.snooze('reddit.com')).ok, true);
  assert.equal((await tr.update({ url: 'https://reddit.com/' })).action, 'allow');
  now.advance(6 * 60_000);
  assert.equal((await tr.update({ url: 'https://reddit.com/' })).action, 'block');
  assert.equal((await tr.snooze('reddit.com')).ok, true);
  now.advance(6 * 60_000);
  await tr.update({ url: 'https://reddit.com/' });
  const third = await tr.snooze('reddit.com');
  assert.equal(third.ok, false);
  assert.equal(third.decision.snoozesLeft, 0);
});

test('focus sessions block every rule until they end', async () => {
  const now = clock('2026-12-24T15:00:00');
  const tr = new Tracker({ storage: memoryStorage({ settings: { focusHours: [] } }), now });
  await tr.startSession(25);
  assert.equal((await tr.update({ url: 'https://youtube.com/' })).reason, 'session');
  assert.equal((await tr.update({ url: 'https://github.com/' })).action, 'allow');
  now.advance(25 * 60_000);
  assert.equal((await tr.update({ url: 'https://youtube.com/' })).action, 'allow');
  assert.equal((await tr.snapshot()).session, null);
});

test('settings are cleaned when saved', async () => {
  const tr = new Tracker({ storage: memoryStorage(), now: () => at('2026-12-24T15:00:00') });
  const s = await tr.saveSettings({ rules: [{ domain: 'https://www.Netflix.com/browse', mode: 'limit', limitMinutes: 45 }, { domain: '???', mode: 'block' }] });
  assert.deepEqual(s.rules, [{ domain: 'netflix.com', mode: 'limit', limitMinutes: 45 }]);
  assert.equal(dayKey(at('2026-12-24T23:59:59')), '2026-12-24');
});

test('check reports a site without counting a visit', async () => {
  const tr = new Tracker({ storage: memoryStorage({ settings: { focusHours: [] }, usage: { '2026-12-24': { 'reddit.com': 1500 } } }), now: () => at('2026-12-24T15:00:00') });
  const d = await tr.check('reddit.com');
  assert.deepEqual([d.action, d.reason, d.usedSeconds, d.snoozesLeft], ['block', 'limit', 1500, 3]);
  assert.equal((await tr.check('github.com')).action, 'allow');
});
