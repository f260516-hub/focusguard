import { fmt, matchRule } from './core.js';
import { send } from './api.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

async function render() {
  const s = await send({ type: 'snapshot' });
  const { settings } = s;
  $('streak').textContent = s.streak ? `${s.streak}-day streak` : 'new streak starts today';
  $('streak').title = `Days within your goal of ${settings.dailyGoalMinutes} minutes on limited sites`;

  const c = s.current;
  if (!c) $('current').innerHTML = '<span class="muted">This page is not tracked.</span>';
  else if (!c.rule) $('current').innerHTML = `<b>${esc(c.domain)}</b><br><span class="muted">No limit on this site.</span>`;
  else {
    const pct = c.limitSeconds ? Math.min(100, (100 * c.usedSeconds) / c.limitSeconds) : 100;
    const label = c.action === 'block' ? { limit: 'Limit reached', focus: 'Blocked during focus hours', session: 'Blocked during your focus session', blocked: 'Always blocked' }[c.reason]
      : c.snoozedUntil ? `Snoozed until ${new Date(c.snoozedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : `${fmt(c.remainingSeconds)} left today`;
    $('current').innerHTML = `<div class="row" style="justify-content:space-between"><b>${esc(c.rule)}</b><span>${fmt(c.usedSeconds)} / ${fmt(c.limitSeconds)}</span></div>
      <div class="bar ${pct >= 100 ? 'over' : ''}" style="margin:6px 0"><i style="width:${pct}%"></i></div><span class="muted">${label}</span>`;
  }

  if (s.session) {
    const left = Math.max(0, Math.round((s.session.endsAt - s.now) / 1000));
    $('session').innerHTML = `<span><b>${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}</b> left, limited sites are blocked</span><button id="stop">End</button>`;
    $('stop').onclick = async () => { await send({ type: 'stopSession' }); render(); };
  } else {
    $('session').innerHTML = [25, 50, 90].map((m) => `<button data-m="${m}" class="${m === 25 ? 'primary' : ''}">${m} min</button>`).join('');
    for (const b of $('session').querySelectorAll('button')) b.onclick = async () => { await send({ type: 'startSession', minutes: +b.dataset.m }); render(); };
  }

  const max = Math.max(60, ...s.top.map((t) => t.seconds));
  $('sites').innerHTML = s.top.length ? s.top.map((t) => {
    const limited = matchRule(t.domain, settings.rules);
    return `<div class="site"><span>${esc(t.domain)} ${limited ? '<span class="muted">·limited</span>' : ''}</span><span class="muted">${fmt(t.seconds)}</span>
      <div class="bar"><i style="width:${(100 * t.seconds) / max}%;${limited ? '' : 'opacity:.45'}"></i></div></div>`;
  }).join('') : '<p class="muted">Nothing yet today.</p>';

  const goal = settings.dailyGoalMinutes * 60;
  const wmax = Math.max(goal, ...s.week.map((d) => d.limitedSeconds));
  $('week').innerHTML = s.week.map((d) => {
    const day = new Date(d.day + 'T12:00:00').toLocaleDateString([], { weekday: 'narrow' });
    return `<div title="${d.day}: ${fmt(d.limitedSeconds)} on limited sites, ${fmt(d.totalSeconds)} in total"><b class="${d.limitedSeconds > goal ? 'over' : ''}" style="height:${(60 * d.limitedSeconds) / wmax}px"></b>${day}</div>`;
  }).join('');
}

render();
setInterval(render, 1000);
