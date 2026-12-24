import { domainOf, fmt } from './core.js';
import { send } from './api.js';

const p = new URLSearchParams(location.search);
const url = p.get('url') ?? '', rule = p.get('rule') ?? domainOf(url) ?? 'this site';
const $ = (id) => document.getElementById(id);
const PHRASE = 'I choose to spend five more minutes here';

async function render() {
  const [snap, d] = await Promise.all([send({ type: 'snapshot' }), send({ type: 'check', domain: rule })]);
  if (d.action === 'allow') {   // e.g. a new day, a snooze, or the session ended
    if (url && globalThis.chrome?.runtime?.id) { location.replace(url); return; }
    $('title').textContent = `${rule} is open again`;
    $('detail').textContent = d.snoozedUntil ? 'You are in a snooze.' : 'You are within your limit.';
    $('snoozeBox').innerHTML = '';
    return;
  }
  const reason = d.reason ?? p.get('reason');
  $('title').textContent = { limit: `You've used your time on ${rule} today`, focus: `${rule} is paused during focus hours`,
    session: `${rule} is paused until your focus session ends`, blocked: `${rule} is blocked` }[reason] ?? `${rule} is paused`;
  $('detail').textContent = reason === 'limit' ? `${fmt(d.usedSeconds)} of ${fmt(d.limitSeconds)} used today. It opens again tomorrow.`
    : reason === 'session' && d.endsAt ? `Your session ends at ${new Date(d.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}.`
    : reason === 'focus' ? 'Focus hours are set in the settings.' : '';
  if (!d.canSnooze) { $('snoozeBox').innerHTML = reason === 'limit' || reason === 'focus' ? '<p class="muted">No snoozes left today.</p>' : ''; return; }
  $('snoozeBox').innerHTML = `<p>Need it for something real? Type <b>${PHRASE}</b> to get ${snap.settings.snoozeMinutes} minutes (${d.snoozesLeft} left today).</p>
    <p class="row" style="justify-content:center"><input id="phrase" style="width:320px" autocomplete="off" aria-label="Type the phrase"><button id="go" disabled>Snooze</button></p><p id="msg" class="muted"></p>`;
  const input = $('phrase');
  input.oninput = () => { $('go').disabled = input.value.trim().toLowerCase() !== PHRASE.toLowerCase(); };
  input.onpaste = (e) => e.preventDefault();   // the friction is the point
  $('go').onclick = async () => {
    const r = await send({ type: 'snooze', rule, returnTo: url });
    if (!r.ok) $('msg').textContent = 'No snoozes left today.';
    else if (!globalThis.chrome?.runtime?.id) $('msg').textContent = 'Snoozed. In the extension this tab now goes back to the site.';
  };
}
setInterval(async () => {   // reopen the site by itself once it is allowed again
  const d = await send({ type: 'check', domain: rule });
  if (d.action === 'allow' && url && globalThis.chrome?.runtime?.id) location.replace(url);
}, 15000);
render();
