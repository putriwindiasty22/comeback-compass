'use strict';
/* Comeback Compass analysis engine. Pure functions, no I/O.
   Input shapes follow the Hevy API: workouts with exercises[].sets[],
   exercise templates, body measurements. Defensive about null fields. */
const DAY = 86400000;
const num = v => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const round1 = v => Math.round(v * 10) / 10;

function workoutDate(w) {
  const t = Date.parse(w.start_time || w.created_at || w.date || '');
  return Number.isFinite(t) ? t : null;
}
function topSet(exercise) {
  let best = null;
  for (const s of exercise.sets || []) {
    if (s.type === 'warmup') continue;
    const weight = num(s.weight_kg), reps = num(s.reps);
    if (weight == null || reps == null || reps <= 0) continue;
    const e1rm = weight * (1 + reps / 30);
    if (!best || e1rm > best.e1rm) best = { weight, reps, e1rm, rpe: num(s.rpe) };
  }
  return best;
}

/* Restart load factor by gap length. Conservative, evidence-framed:
   short breaks keep most load, long breaks restart well below last top set. */
function restartFactor(gapDays) {
  if (gapDays < 7) return 0.95;
  if (gapDays < 14) return 0.9;
  if (gapDays < 30) return 0.8;
  if (gapDays < 60) return 0.7;
  if (gapDays < 120) return 0.6;
  return 0.5;
}
function gapLabel(gapDays) {
  if (gapDays < 7) return 'Short pause';
  if (gapDays < 14) return 'One week away';
  if (gapDays < 30) return 'A few weeks away';
  if (gapDays < 60) return 'A real break';
  if (gapDays < 120) return 'A long break';
  return 'A full restart';
}

function analyze({ workouts = [], templates = [], measurements = [], now = Date.now() } = {}) {
  const dated = workouts.map(w => ({ w, t: workoutDate(w) })).filter(x => x.t != null)
    .sort((a, b) => b.t - a.t);
  if (!dated.length) {
    return { state: 'empty', headline: 'No workouts found yet',
      message: 'Log a few sessions in Hevy and Comeback Compass can plan your return from your own history.' };
  }
  const templateById = new Map(templates.map(t => [t.id, t]));
  const lastT = dated[0].t;
  const gapDays = Math.max(0, Math.floor((now - lastT) / DAY));
  const factor = restartFactor(gapDays);

  /* Prior rhythm: sessions per week in the 8 weeks before the last workout. */
  const windowStart = lastT - 56 * DAY;
  const priorSessions = dated.filter(x => x.t >= windowStart && x.t <= lastT).length;
  const priorPerWeek = round1(priorSessions / 8);

  /* Last known top set per exercise, most recent first. */
  const seen = new Map();
  for (const { w, t } of dated) {
    for (const ex of w.exercises || []) {
      const key = ex.exercise_template_id || ex.title;
      if (!key || seen.has(key)) continue;
      const top = topSet(ex);
      if (!top) continue;
      const tpl = templateById.get(ex.exercise_template_id);
      seen.set(key, { title: ex.title || (tpl && tpl.title) || 'Exercise',
        muscle: (tpl && tpl.primary_muscle_group) || null,
        lastWeight: top.weight, lastReps: top.reps, lastDate: new Date(t).toISOString(),
        restartWeight: round1(top.weight * factor) });
    }
    if (seen.size >= 8) break;
  }
  const lifts = [...seen.values()].slice(0, 6);

  const targetPerWeek = priorPerWeek >= 4 ? 3 : priorPerWeek >= 2 ? Math.max(2, Math.round(priorPerWeek)) : 2;
  const plan = [
    { week: 1, label: 'Re-entry', sessions: targetPerWeek,
      load: `${Math.round(factor * 100)}% of last top sets`,
      rule: 'Leave 3 reps in reserve. Soreness is data, not a target.' },
    { week: 2, label: 'Rebuild', sessions: targetPerWeek,
      load: `${Math.min(100, Math.round(factor * 100) + 10)}% of last top sets`,
      rule: 'Add load only if every top set felt RPE 7 or lower.' },
    { week: 3, label: 'Resume', sessions: Math.min(6, targetPerWeek + 1),
      load: 'Back to normal programming if week 2 felt controlled',
      rule: 'One hard set per lift maximum until rhythm feels automatic again.' },
  ];

  const sortedM = measurements.map(m => ({ t: Date.parse(m.date || m.created_at || ''),
      weight: num(m.weight_kg) })).filter(m => Number.isFinite(m.t) && m.weight != null)
    .sort((a, b) => b.t - a.t);
  const body = sortedM.length ? { latestKg: sortedM[0].weight,
    latestDate: new Date(sortedM[0].t).toISOString(),
    note: 'Body weight is context for load choices, never a verdict.' } : null;

  const confidence = dated.length >= 12 ? 'High' : dated.length >= 5 ? 'Medium' : 'Low';
  return { state: gapDays < 7 ? 'active' : 'comeback', gapDays, gapLabel: gapLabel(gapDays),
    lastWorkoutDate: new Date(lastT).toISOString(), totalWorkouts: dated.length,
    priorPerWeek, restartPercent: Math.round(factor * 100), lifts, plan, body, confidence,
    headline: gapDays < 7 ? 'You are still in rhythm'
      : `Back after ${gapDays} days`,
    message: gapDays < 7
      ? 'Your last session was recent. Keep the rhythm; the restart plan below is ready if life interrupts.'
      : `Start at ${Math.round(factor * 100)}% of your last top sets for ${targetPerWeek} sessions this week. The goal of week one is showing up, not proving anything.` };
}
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { analyze, restartFactor };
}
if (typeof window !== 'undefined') window.__ccEngine = { analyze, restartFactor };
