// Focusguard core: every rule, every time calculation and every decision lives here,
// with no browser APIs, so it runs (and is tested) in Node exactly as in the extension.

export const DEFAULT_SETTINGS = {
  rules: [
    { domain: 'youtube.com', mode: 'limit', limitMinutes: 30 },
    { domain: 'reddit.com', mode: 'limit', limitMinutes: 20 },
    { domain: 'instagram.com', mode: 'limit', limitMinutes: 15 },
    { domain: 'x.com', mode: 'limit', limitMinutes: 15 },
  ],
  // During these windows every rule blocks, as if its limit were already used up.
  focusHours: [{ days: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' }],
  idleSeconds: 60,          // stop counting after this long without keyboard or mouse
  snoozeMinutes: 5,
  maxSnoozesPerDay: 3,
  dailyGoalMinutes: 60,     // total time on limited sites that still counts as a good day
};

export const MAX_GAP_MS = 2 * 60 * 1000; // never credit more than this in one step (sleep, killed worker)

// --- domains and rules -------------------------------------------------------

export function domainOf(url) {
  let u;
  try { u = new URL(url); } catch { return null; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  const host = u.hostname.toLowerCase().replace(/\.$/, '');
  return host.startsWith('www.') ? host.slice(4) : host;
}

export function normaliseDomain(input) {
  const s = String(input).trim().toLowerCase();
  if (!s) return null;
  const d = domainOf(s.includes('://') ? s : `https://${s}`);
  return d && /^[a-z0-9.-]+\.[a-z]{2,}$/.test(d) ? d : null;
}

/** The most specific rule covering a domain: m.youtube.com matches youtube.com. */
export function matchRule(domain, rules) {
  if (!domain) return null;
  let best = null;
  for (const r of rules) {
    if (domain === r.domain || domain.endsWith('.' + r.domain)) {
      if (!best || r.domain.length > best.domain.length) best = r;
    }
  }
  return best;
}

// --- time --------------------------------------------------------------------

const pad = (n) => String(n).padStart(2, '0');
export function dayKey(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function nextMidnight(ts) {
  const d = new Date(ts);
  d.setHours(24, 0, 0, 0);
  return d.getTime();
}
const minutesOf = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };

/** Credit [from, to) to a domain, splitting the interval at local midnights. */
export function addUsage(usage, domain, from, to) {
  let t = from;
  while (t < to) {
    const end = Math.min(to, nextMidnight(t));
    const key = dayKey(t);
    usage[key] ??= {};
    usage[key][domain] = (usage[key][domain] ?? 0) + (end - t) / 1000;
    t = end;
  }
  return usage;
}

/** Is `ts` inside any focus window? Windows may cross midnight (22:00 to 02:00). */
export function inFocusHours(windows, ts) {
  const d = new Date(ts);
  const day = d.getDay(), mins = d.getHours() * 60 + d.getMinutes();
  for (const w of windows) {
    const s = minutesOf(w.start), e = minutesOf(w.end);
    if (s === e) continue;
    if (s < e) {
      if (w.days.includes(day) && mins >= s && mins < e) return true;
    } else {
      if (w.days.includes(day) && mins >= s) return true;                 // evening part
      if (w.days.includes((day + 6) % 7) && mins < e) return true;        // early-morning part belongs to yesterday's window
    }
  }
  return false;
}

export function secondsToday(usage, domainOrRule, now) {
  const today = usage[dayKey(now)] ?? {};
  let total = 0;
  for (const [d, s] of Object.entries(today)) {
    if (d === domainOrRule || d.endsWith('.' + domainOrRule)) total += s;
  }
  return total;
}

// --- decisions ---------------------------------------------------------------

/**
 * Should this domain be allowed right now?
 * Returns { action: 'allow' } or { action: 'block', reason, ... }.
 * reason: 'blocked' (always-block rule), 'session' (focus session), 'focus' (focus hours), 'limit'.
 */
export function decide(domain, now, settings, usage, state) {
  const rule = matchRule(domain, settings.rules);
  if (!rule) return { action: 'allow', tracked: false };
  const used = secondsToday(usage, rule.domain, now);
  const limit = rule.mode === 'block' ? 0 : rule.limitMinutes * 60;
  const info = { rule: rule.domain, usedSeconds: Math.round(used), limitSeconds: limit };
  if (rule.mode === 'block') return { action: 'block', reason: 'blocked', canSnooze: false, ...info };
  if (state.session && state.session.endsAt > now) return { action: 'block', reason: 'session', canSnooze: false, endsAt: state.session.endsAt, ...info };
  const snoozedUntil = state.snoozes?.[rule.domain] ?? 0;
  if (snoozedUntil > now) return { action: 'allow', tracked: true, snoozedUntil, ...info };
  const snoozesLeft = settings.maxSnoozesPerDay - (state.snoozeCount?.[dayKey(now)] ?? 0);
  const canSnooze = snoozesLeft > 0;
  if (inFocusHours(settings.focusHours, now)) return { action: 'block', reason: 'focus', canSnooze, snoozesLeft, ...info };
  if (used >= limit) return { action: 'block', reason: 'limit', canSnooze, snoozesLeft, ...info };
  return { action: 'allow', tracked: true, remainingSeconds: Math.round(limit - used), ...info };
}

// --- statistics --------------------------------------------------------------

export function summarise(usage, settings, now, days = 7) {
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - i);
    const key = dayKey(d.getTime());
    const entries = usage[key] ?? {};
    let limited = 0, total = 0;
    for (const [domain, s] of Object.entries(entries)) {
      total += s;
      if (matchRule(domain, settings.rules)) limited += s;
    }
    out.push({ day: key, totalSeconds: Math.round(total), limitedSeconds: Math.round(limited) });
  }
  return out;
}

export function topSites(usage, now, n = 8) {
  return Object.entries(usage[dayKey(now)] ?? {}).sort((a, b) => b[1] - a[1]).slice(0, n)
    .map(([domain, s]) => ({ domain, seconds: Math.round(s) }));
}

/** Consecutive days, ending yesterday (today still counts if already under goal), within the goal. */
export function streak(usage, settings, now) {
  const goal = settings.dailyGoalMinutes * 60;
  const firstDay = Object.keys(usage).sort()[0];
  if (!firstDay) return 0;
  let count = 0;
  const d = new Date(now); d.setHours(12, 0, 0, 0);
  const todayOk = summarise(usage, settings, now, 1)[0].limitedSeconds <= goal;
  if (todayOk) count++;
  for (;;) {
    d.setDate(d.getDate() - 1);
    const key = dayKey(d.getTime());
    if (key < firstDay) break;
    const limited = summarise(usage, settings, d.getTime(), 1)[0].limitedSeconds;
    if (limited > goal) break;
    count++;
  }
  return count;
}

export function pruneUsage(usage, now, keepDays = 60) {
  const d = new Date(now); d.setDate(d.getDate() - keepDays);
  const cutoff = dayKey(d.getTime());
  for (const k of Object.keys(usage)) if (k < cutoff) delete usage[k];
  return usage;
}

export const fmt = (seconds) => {
  const m = Math.floor(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)}h ${m % 60}m` : `${m}m`;
};

// --- the tracker ----------------------------------------------------------------

/**
 * The extension's state machine. Storage is an async key/value store (chrome.storage.local
 * in the extension, a Map in tests). Every method loads, changes and saves state, because
 * a Manifest V3 service worker can be stopped at any moment and must not keep it in memory.
 */
export class Tracker {
  constructor({ storage, now = () => Date.now() }) {
    this.storage = storage;
    this.now = now;
  }

  async load() {
    const { settings, usage, state } = await this.storage.get(['settings', 'usage', 'state']);
    return {
      settings: { ...DEFAULT_SETTINGS, ...(settings ?? {}) },
      usage: usage ?? {},
      state: { current: null, snoozes: {}, snoozeCount: {}, session: null, ...(state ?? {}) },
    };
  }

  async save(data) {
    await this.storage.set({ usage: data.usage, state: data.state });
  }

  /** Credit time since the last update to whatever was being tracked. */
  flush(data, now) {
    const cur = data.state.current;
    if (cur && cur.domain && now > cur.since) {
      addUsage(data.usage, cur.domain, cur.since, Math.min(now, cur.since + MAX_GAP_MS));
    }
    if (cur) cur.since = now;
  }

  /**
   * Report what the user is looking at. Call on every tab switch, URL change, window focus
   * change, idle change and periodic tick. Returns the decision for the active page.
   */
  async update({ url, focused = true, idle = false }) {
    const now = this.now();
    const data = await this.load();
    this.flush(data, now);
    const domain = focused && !idle ? domainOf(url) : null;
    const decision = domain ? decide(domain, now, data.settings, data.usage, data.state) : { action: 'allow', tracked: false };
    // Only count time on pages the user can actually see; a blocked page is not "time spent".
    data.state.current = domain && decision.action === 'allow' ? { domain, since: now } : null;
    if (data.state.session && data.state.session.endsAt <= now) data.state.session = null;
    pruneUsage(data.usage, now);
    await this.save(data);
    return { domain, ...decision };
  }

  /** The decision for a site without visiting it (used by the block page). */
  async check(domain) {
    const now = this.now();
    const data = await this.load();
    this.flush(data, now);
    return { domain, ...decide(domainOf(`https://${domain}`), now, data.settings, data.usage, data.state) };
  }

  async snooze(ruleDomain) {
    const now = this.now();
    const data = await this.load();
    const decision = decide(ruleDomain, now, data.settings, data.usage, data.state);
    if (decision.action !== 'block' || !decision.canSnooze) return { ok: false, decision };
    const key = dayKey(now);
    data.state.snoozeCount[key] = (data.state.snoozeCount[key] ?? 0) + 1;
    data.state.snoozes[decision.rule] = now + data.settings.snoozeMinutes * 60_000;
    await this.save(data);
    return { ok: true, until: data.state.snoozes[decision.rule] };
  }

  async startSession(minutes) {
    const data = await this.load();
    data.state.session = { startedAt: this.now(), endsAt: this.now() + minutes * 60_000 };
    await this.save(data);
    return data.state.session;
  }

  async stopSession() {
    const data = await this.load();
    data.state.session = null;
    await this.save(data);
  }

  async saveSettings(patch) {
    const data = await this.load();
    const settings = { ...data.settings, ...patch };
    settings.rules = (settings.rules ?? []).map((r) => ({ ...r, domain: normaliseDomain(r.domain) })).filter((r) => r.domain);
    await this.storage.set({ settings });
    return settings;
  }

  async snapshot(activeUrl) {
    const now = this.now();
    const data = await this.load();
    this.flush(data, now);   // include the time on the current page, without saving
    const domain = domainOf(activeUrl ?? '');
    return {
      now,
      settings: data.settings,
      session: data.state.session && data.state.session.endsAt > now ? data.state.session : null,
      current: domain ? { domain, ...decide(domain, now, data.settings, data.usage, data.state) } : null,
      top: topSites(data.usage, now),
      week: summarise(data.usage, data.settings, now, 7),
      streak: streak(data.usage, data.settings, now),
      focusHoursNow: inFocusHours(data.settings.focusHours, now),
      usage: data.usage,
    };
  }
}

/** A storage adapter over a plain Map, with the chrome.storage.local get/set shape. */
export function memoryStorage(initial = {}) {
  const m = new Map(Object.entries(structuredClone(initial)));
  return {
    async get(keys) { return Object.fromEntries(keys.filter((k) => m.has(k)).map((k) => [k, structuredClone(m.get(k))])); },
    async set(obj) { for (const [k, v] of Object.entries(obj)) m.set(k, structuredClone(v)); },
    dump: () => Object.fromEntries(m),
  };
}
