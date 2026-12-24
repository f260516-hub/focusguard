import { normaliseDomain } from './core.js';
import { send } from './api.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
let settings;

function renderRules() {
  $('rules').innerHTML = settings.rules.map((r, i) => `<tr>
    <td>${esc(r.domain)}</td>
    <td><select data-i="${i}" class="mode"><option value="limit" ${r.mode === 'limit' ? 'selected' : ''}>Daily limit</option><option value="block" ${r.mode === 'block' ? 'selected' : ''}>Always block</option></select></td>
    <td><input data-i="${i}" class="limit" type="number" min="1" value="${r.limitMinutes ?? 30}" ${r.mode === 'block' ? 'disabled' : ''} style="width:90px"></td>
    <td><button data-i="${i}" class="del">Remove</button></td></tr>`).join('');
  for (const el of document.querySelectorAll('.mode')) el.onchange = () => { settings.rules[el.dataset.i].mode = el.value; renderRules(); };
  for (const el of document.querySelectorAll('.limit')) el.onchange = () => { settings.rules[el.dataset.i].limitMinutes = Math.max(1, +el.value); };
  for (const el of document.querySelectorAll('.del')) el.onclick = () => { settings.rules.splice(+el.dataset.i, 1); renderRules(); };
}

function renderHours() {
  $('hours').innerHTML = settings.focusHours.map((w, i) => `<div class="row" style="margin:6px 0;flex-wrap:wrap">
    ${DAYS.map((d, k) => `<label><input type="checkbox" data-i="${i}" data-k="${k}" class="day" ${w.days.includes(k) ? 'checked' : ''}>${d}</label>`).join(' ')}
    <input type="time" data-i="${i}" class="start" value="${w.start}"> to <input type="time" data-i="${i}" class="end" value="${w.end}">
    <button data-i="${i}" class="delh">Remove</button></div>`).join('') || '<p class="muted">No focus hours.</p>';
  for (const el of document.querySelectorAll('.day')) el.onchange = () => {
    const w = settings.focusHours[el.dataset.i], k = +el.dataset.k;
    w.days = el.checked ? [...new Set([...w.days, k])].sort() : w.days.filter((d) => d !== k);
  };
  for (const el of document.querySelectorAll('.start')) el.onchange = () => { settings.focusHours[el.dataset.i].start = el.value; };
  for (const el of document.querySelectorAll('.end')) el.onchange = () => { settings.focusHours[el.dataset.i].end = el.value; };
  for (const el of document.querySelectorAll('.delh')) el.onclick = () => { settings.focusHours.splice(+el.dataset.i, 1); renderHours(); };
}

async function load() {
  settings = structuredClone((await send({ type: 'snapshot' })).settings);
  $('goal').value = settings.dailyGoalMinutes;
  $('idle').value = settings.idleSeconds;
  $('snooze').value = settings.snoozeMinutes;
  $('snoozes').value = settings.maxSnoozesPerDay;
  renderRules();
  renderHours();
}

$('add').onsubmit = (e) => {
  e.preventDefault();
  const domain = normaliseDomain($('newDomain').value);
  if (!domain) { $('addError').textContent = 'That does not look like a website address.'; return; }
  if (settings.rules.some((r) => r.domain === domain)) { $('addError').textContent = `${domain} already has a rule.`; return; }
  $('addError').textContent = '';
  settings.rules.push({ domain, mode: $('newMode').value, limitMinutes: Math.max(1, +$('newLimit').value || 30) });
  $('newDomain').value = '';
  renderRules();
};
$('addHours').onclick = () => { settings.focusHours.push({ days: [1, 2, 3, 4, 5], start: '09:00', end: '12:00' }); renderHours(); };
$('save').onclick = async () => {
  settings.dailyGoalMinutes = Math.max(0, +$('goal').value);
  settings.idleSeconds = Math.max(15, +$('idle').value);
  settings.snoozeMinutes = Math.min(60, Math.max(1, +$('snooze').value));
  settings.maxSnoozesPerDay = Math.min(20, Math.max(0, +$('snoozes').value));
  settings = await send({ type: 'saveSettings', settings });
  renderRules();
  $('saved').textContent = 'Saved.';
  setTimeout(() => { $('saved').textContent = ''; }, 2000);
};
$('export').onclick = async () => {
  const data = await send({ type: 'exportData' });
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' })), download: 'focusguard-data.json' });
  a.click();
};
$('reset').onclick = async () => { if (confirm('Delete all usage history? Your rules stay.')) await send({ type: 'resetUsage' }); };
load();
