'use strict';
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let lastResult = null;

function sampleData() {
  const DAY = 86400000, now = Date.now();
  const lifts = [['Squat', 120], ['Bench Press', 85], ['Deadlift', 160],
    ['Overhead Press', 55], ['Barbell Row', 80]];
  const workouts = [];
  for (let i = 0; i < 16; i++) {
    const daysAgo = 47 + i * 3;
    workouts.push({ start_time: new Date(now - daysAgo * DAY).toISOString(),
      exercises: lifts.map(([title, w], j) => ({ exercise_template_id: 't' + j, title,
        sets: [{ type: 'warmup', weight_kg: w * 0.5, reps: 5 },
               { type: 'normal', weight_kg: w - i, reps: 5 }] })) });
  }
  return { workouts, templates: lifts.map(([title], j) =>
      ({ id: 't' + j, title, primary_muscle_group: ['quadriceps','chest','back','shoulders','back'][j] })),
    measurements: [{ date: new Date(now - 50 * DAY).toISOString(), weight_kg: 78.4 }] };
}

function render(r, sample) {
  lastResult = r;
  if (r.state === 'empty') {
    $('#result').innerHTML = `<div class="card"><h2>${esc(r.headline)}</h2>
      <p class="muted">${esc(r.message)}</p></div>`;
    return;
  }
  const liftRows = r.lifts.map(l => `<tr><td>${esc(l.title)}</td>
    <td>${l.lastWeight} kg × ${l.lastReps}</td>
    <td class="restart">${l.restartWeight} kg</td></tr>`).join('');
  const weeks = r.plan.map(p => `<div class="card week"><h3>Week ${p.week} · ${esc(p.label)}</h3>
    <p class="load">${esc(p.load)}</p><p class="muted">${p.sessions} sessions.
    ${esc(p.rule)}</p></div>`).join('');
  $('#result').innerHTML = `
    <div class="card verdict">
      <div><span class="pill">${sample ? 'Sample result' : 'Your Hevy history'}</span>
      <span class="pill">Confidence ${esc(r.confidence)}</span>
      <h2>${esc(r.headline)}</h2><p class="muted">${esc(r.message)}</p>
      <p class="muted">Before the break you trained about ${r.priorPerWeek}× per week
      (${r.totalWorkouts} workouts read). Last session ${esc(r.lastWorkoutDate.slice(0,10))}.</p></div>
      <div class="gap">${r.gapDays}<small>days away · ${esc(r.gapLabel)}</small></div>
    </div>
    <div class="grid">${weeks}</div>
    <div class="card"><h3>Restart loads</h3>
      <p class="muted">Week one top sets at ${r.restartPercent}% of your last known loads.</p>
      <table><thead><tr><th>Lift</th><th>Last top set</th><th>Restart</th></tr></thead>
      <tbody>${liftRows}</tbody></table></div>
    ${r.body ? `<div class="card"><h3>Body context</h3><p class="muted">
      Latest measurement ${r.body.latestKg} kg on ${esc(r.body.latestDate.slice(0,10))}.
      ${esc(r.body.note)}</p></div>` : ''}
    <div class="actions">
      <button class="btn primary" id="shareBtn" type="button">Download comeback card</button>
      <button class="btn" id="copyBtn" type="button">Copy result text</button>
    </div>`;
  $('#shareBtn').onclick = downloadCard;
  $('#copyBtn').onclick = async () => {
    await navigator.clipboard.writeText(
      `${r.headline}. Restarting at ${r.restartPercent}% with Comeback Compass.`);
    $('#copyBtn').textContent = 'Copied';
  };
  $('#result').scrollIntoView({ behavior: 'smooth' });
}

function downloadCard() {
  const r = lastResult; if (!r) return;
  const c = document.createElement('canvas'); c.width = 1200; c.height = 630;
  const x = c.getContext('2d');
  x.fillStyle = '#101820'; x.fillRect(0, 0, 1200, 630);
  x.fillStyle = '#ffb454'; x.font = '800 34px system-ui';
  x.fillText('COMEBACK COMPASS', 70, 100);
  x.fillStyle = '#f3f1ea'; x.font = '900 92px system-ui';
  x.fillText(r.headline, 70, 240);
  x.font = '600 40px system-ui'; x.fillStyle = '#a7b3c0';
  x.fillText(`Restarting at ${r.restartPercent}% · ${r.plan[0].sessions} sessions this week`, 70, 330);
  x.fillText('Week one goal: show up, not prove anything.', 70, 400);
  const a = document.createElement('a');
  a.download = 'comeback-card.png'; a.href = c.toDataURL('image/png'); a.click();
}

async function boot() {
  const params = new URLSearchParams(location.search);
  const me = await fetch('/api/me').then(r => r.json()).catch(() => ({}));
  if (!me.oauthConfigured) {
    $('#oauthNote').textContent =
      'Hevy connection opens once the OAuth app is registered. The sample comeback below shows the full result.';
  }
  if (me.connected) {
    $('#account').innerHTML =
      `<span class="pill">${esc(me.user?.username || 'Connected')}</span>
       <a class="btn" href="/auth/logout">Log out</a>`;
    $('#connectBtn').textContent = 'Re-run my comeback plan';
    $('#connectBtn').href = '#';
    $('#connectBtn').onclick = async e => { e.preventDefault(); loadAnalysis(); };
    loadAnalysis();
  }
  if (params.get('error')) {
    $('#result').innerHTML = `<div class="card error"><h2>Connection did not finish</h2>
      <p class="muted">${params.get('error') === 'access_denied'
        ? 'You declined Hevy access. Nothing was read. You can connect again any time.'
        : 'Something interrupted the Hevy connection. Please try again.'}</p></div>`;
  }
}
async function loadAnalysis() {
  $('#result').innerHTML = '<div class="card"><p class="muted">Reading your Hevy history…</p></div>';
  const data = await fetch('/api/analyze').then(r => r.json()).catch(() => null);
  if (!data || data.error) {
    $('#result').innerHTML = `<div class="card error"><h2>Could not read Hevy</h2>
      <p class="muted">${esc(data?.message || 'Please reconnect and try again.')}</p></div>`;
    return;
  }
  render(data.result, false);
}
function showSample() {
  /* analysis.js is CommonJS; in the browser it attaches via module shim. */
  const engine = window.__ccEngine;
  if (engine) render(engine.analyze(sampleData()), true);
}
$('#sampleBtn').onclick = showSample;
boot().then(() => {
  const params = new URLSearchParams(location.search);
  if (params.get('sample') === '1') {
    showSample();
    const y = Number(params.get('scroll') || 0);
    if (y > 0) setTimeout(() => window.scrollTo(0, y), 50);
  }
});
