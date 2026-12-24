// A stand-in for the service worker, used when the pages are opened as a web page.
// It runs the real Tracker over localStorage, seeded with a plausible week.
import { DEFAULT_SETTINGS, Tracker, addUsage, dayKey } from './core.js';

const KEY = 'focusguard-demo';
export const DEMO_TAB = 'https://www.youtube.com/watch?v=demo';

function localStore() {
  const read = () => JSON.parse(localStorage.getItem(KEY) ?? '{}');
  return {
    async get(keys) { const all = read(); return Object.fromEntries(keys.filter((k) => k in all).map((k) => [k, all[k]])); },
    async set(obj) { localStorage.setItem(KEY, JSON.stringify({ ...read(), ...obj })); },
  };
}

export function seed(now = Date.now()) {
  const usage = {};
  const pattern = [
    { 'youtube.com': 2400, 'reddit.com': 1500, 'github.com': 5400, 'stackoverflow.com': 1800 },
    { 'youtube.com': 1500, 'reddit.com': 600, 'github.com': 7200, 'docs.python.org': 2400 },
    { 'youtube.com': 900, 'x.com': 400, 'github.com': 6000, 'wikipedia.org': 1200 },
    { 'youtube.com': 1800, 'reddit.com': 900, 'instagram.com': 600, 'github.com': 3600 },
    { 'youtube.com': 1200, 'github.com': 8000, 'leetcode.com': 3000 },
    { 'youtube.com': 600, 'reddit.com': 300, 'github.com': 4000, 'stackoverflow.com': 900 },
    { 'youtube.com': 1200, 'reddit.com': 1500, 'github.com': 2700, 'stackoverflow.com': 600 },
  ];
  pattern.forEach((day, i) => {
    const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - (6 - i));
    usage[dayKey(d.getTime())] = day;
  });
  localStorage.setItem(KEY, JSON.stringify({ settings: { ...DEFAULT_SETTINGS, focusHours: [] }, usage }));
}

export function createDemo() {
  if (!localStorage.getItem(KEY)) seed();
  const tracker = new Tracker({ storage: localStore() });
  return async (msg) => {
    switch (msg.type) {
      case 'snapshot': return tracker.snapshot(localStorage.getItem(KEY + '-tab') ?? DEMO_TAB);
      case 'check': return tracker.check(msg.domain);
      case 'snooze': return tracker.snooze(msg.rule);
      case 'startSession': return tracker.startSession(msg.minutes);
      case 'stopSession': return tracker.stopSession();
      case 'saveSettings': return tracker.saveSettings(msg.settings);
      case 'exportData': return localStore().get(['settings', 'usage']);
      case 'resetUsage': return localStore().set({ usage: {} });
      case 'addMinutes': {   // demo only: pretend the user just spent some minutes on a site
        const store = localStore(), { usage = {} } = await store.get(['usage']), now = Date.now();
        await store.set({ usage: addUsage(usage, msg.domain, now - msg.minutes * 60_000, now) });
        return { ok: true };
      }
      case 'reset': seed(); return { ok: true };
      default: return { error: 'unknown message' };
    }
  };
}
