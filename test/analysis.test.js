'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { analyze, restartFactor } = require('../src/analysis');
const DAY = 86400000, now = Date.parse('2026-12-22T00:00:00Z');
const workout = (daysAgo, weight) => ({ start_time: new Date(now - daysAgo * DAY).toISOString(),
  exercises: [{ exercise_template_id: 'sq', title: 'Squat',
    sets: [{ type: 'warmup', weight_kg: 40, reps: 5 }, { type: 'normal', weight_kg: weight, reps: 5 }] }] });

test('restart factor drops with longer gaps', () => {
  assert.equal(restartFactor(3), 0.95); assert.equal(restartFactor(47), 0.7);
  assert.equal(restartFactor(200), 0.5);
});
test('47 day gap plans a 70 percent comeback', () => {
  const r = analyze({ workouts: [workout(47, 100), workout(50, 100), workout(54, 95)], now });
  assert.equal(r.state, 'comeback'); assert.equal(r.gapDays, 47);
  assert.equal(r.restartPercent, 70); assert.equal(r.lifts[0].restartWeight, 70);
  assert.equal(r.plan.length, 3);
});
test('recent training is active, not a comeback', () => {
  const r = analyze({ workouts: [workout(2, 100)], now });
  assert.equal(r.state, 'active');
});
test('empty input fabricates nothing', () => {
  assert.equal(analyze({ workouts: [], now }).state, 'empty');
});
