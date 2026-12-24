// Service worker: connects browser events to the Tracker. All logic is in core.js.
import { Tracker, fmt } from './core.js';

const storage = {
  get: (keys) => chrome.storage.local.get(keys),
  set: (obj) => chrome.storage.local.set(obj),
};
const tracker = new Tracker({ storage });
const BLOCK_PAGE = chrome.runtime.getURL('blocked.html');

async function activeTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  return tab;
}

let queue = Promise.resolve();
// Serialise updates: events arrive in bursts and each update is a load-change-save cycle.
function refresh() {
  queue = queue.then(doRefresh).catch((e) => console.error('focusguard', e));
  return queue;
}

async function doRefresh() {
  const tab = await activeTab();
  const win = tab ? await chrome.windows.get(tab.windowId) : null;
  const { settings } = await chrome.storage.local.get('settings');
  const idleState = await chrome.idle.queryState(settings?.idleSeconds ?? 60);
  const url = tab?.url ?? '';
  const decision = await tracker.update({ url, focused: Boolean(win?.focused), idle: idleState !== 'active' });
  if (decision.action === 'block' && tab && !url.startsWith(BLOCK_PAGE)) {
    const q = new URLSearchParams({ url, reason: decision.reason, rule: decision.rule });
    await chrome.tabs.update(tab.id, { url: `${BLOCK_PAGE}?${q}` });
  }
  const left = decision.remainingSeconds;
  await chrome.action.setBadgeText({ text: left != null && left < 3600 ? fmt(left) : '' });
  await chrome.action.setBadgeBackgroundColor({ color: left != null && left < 300 ? '#dc2626' : '#4f46e5' });
}

chrome.tabs.onActivated.addListener(refresh);
chrome.tabs.onUpdated.addListener((id, change) => { if (change.url || change.status === 'complete') refresh(); });
chrome.windows.onFocusChanged.addListener(refresh);
chrome.idle.onStateChanged.addListener(refresh);
chrome.alarms.onAlarm.addListener((a) => { if (a.name === 'tick') refresh(); });
chrome.runtime.onInstalled.addListener(() => chrome.alarms.create('tick', { periodInMinutes: 0.5 }));
chrome.runtime.onStartup.addListener(() => chrome.alarms.create('tick', { periodInMinutes: 0.5 }));

// Messages from the popup, options page and block page.
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  (async () => {
    await queue;
    switch (msg.type) {
      case 'snapshot': return tracker.snapshot((await activeTab())?.url);
      case 'check': return tracker.check(msg.domain);
      case 'snooze': {
        const r = await tracker.snooze(msg.rule);
        if (r.ok && msg.returnTo && sender.tab) await chrome.tabs.update(sender.tab.id, { url: msg.returnTo });
        return r;
      }
      case 'startSession': { const s = await tracker.startSession(msg.minutes); await refresh(); return s; }
      case 'stopSession': await tracker.stopSession(); await refresh(); return { ok: true };
      case 'saveSettings': { const s = await tracker.saveSettings(msg.settings); await refresh(); return s; }
      case 'exportData': return chrome.storage.local.get(['settings', 'usage']);
      case 'resetUsage': await chrome.storage.local.set({ usage: {} }); return { ok: true };
      default: return { error: 'unknown message' };
    }
  })().then(reply, (e) => reply({ error: String(e) }));
  return true; // keep the channel open for the async reply
});
