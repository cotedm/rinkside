import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, derive, record, undo, exportRows, csv } from './docs/model.mjs';
const game = () => newGame('Hawks, "home"', '2026-11-30', ['7', '12', '19', '24', '44', '91']);
const on = (g, player, remaining, outPlayer = null) => record(g, { type: 'substitution', inPlayer: player, remaining, outPlayer });
test('replacement uses a single time to close and open shifts; tallies stay with player', () => {
  let g = on(game(), '7', 900);
  g = record(g, { type: 'stat', player: '7', metric: 'shots_for' });
  g = on(g, '12', 845, '7');
  g = record(g, { type: 'clock', remaining: 800 });
  const s = derive(g);
  assert.equal(s.totals['7'].ice_seconds, 55);
  assert.equal(s.totals['12'].ice_seconds, 45);
  assert.equal(s.shifts[0].shots_for, 1);
  assert.equal(s.shifts[1].shots_for, 0);
  assert.deepEqual(Object.keys(s.active), ['12']);
});
test('multiple tracked players may be on ice without forcing a replacement', () => {
  let g = on(on(game(), '7', 900), '12', 890);
  g = on(g, '19', 850, '7');
  assert.deepEqual(Object.keys(derive(g).active).sort(), ['12', '19']);
  assert.equal(derive(g).totals['12'].ice_seconds, 40);
});
test('strength durations use countdown game time and persist through a substitution', () => {
  let g = on(game(), '7', 900);
  g = record(g, { type: 'strength', strength: 'PP', remaining: 800 });
  g = on(g, '12', 750, '7');
  g = record(g, { type: 'stat', metric: 'zone_entries', player: '12' });
  g = record(g, { type: 'strength', strength: 'PK', remaining: 680 });
  g = record(g, { type: 'clock', remaining: 650 });
  const s = derive(g);
  assert.equal(s.strengthTotals['5on5'], 100);
  assert.equal(s.strengthTotals.PP, 120);
  assert.equal(s.strengthTotals.PK, 30);
  assert.equal(g.events.at(-3).strength, 'PP');
  assert.equal(g.events.at(-3).clock_source, 'last_entered_clock');
});
test('undo substitution restores the outgoing player and shift exactly', () => {
  const before = on(game(), '7', 850);
  assert.deepEqual(derive(undo(on(before, '12', 800, '7'))), derive(before));
});
test('undo strength removes the change and restores the preceding clock', () => {
  const before = on(game(), '7', 850);
  assert.deepEqual(derive(undo(record(before, { type: 'strength', strength: 'PP', remaining: 800 }))), derive(before));
});
test('undo a tally removes exactly one from the shift and game totals', () => {
  const before = on(game(), '7', 900);
  const once = record(before, { type: 'stat', player: '7', metric: 'shots_against' });
  assert.deepEqual(derive(undo(once)), derive(before));
});
test('period changes close shifts at zero, reset lineup and preserve strength', () => {
  let g = on(game(), '7', 120);
  g = record(g, { type: 'strength', strength: 'PK', remaining: 60 });
  const before = g;
  g = record(g, { type: 'period' });
  let s = derive(g);
  assert.equal(s.period, 2); assert.equal(s.remaining, 900);
  assert.equal(s.totals['7'].ice_seconds, 120);
  assert.deepEqual(Object.keys(s.active), []);
  assert.equal(s.strength, 'PK'); assert.equal(s.strengthTotals.PK, 60);
  assert.equal(s.shifts[0].end_period, 1); assert.equal(s.shifts[0].end_remaining, 0);
  assert.deepEqual(derive(undo(g)), derive(before));
  g = record(g, { type: 'clock', remaining: 870 });
  s = derive(g); assert.equal(s.strengthTotals.PK, 90);
  assert.equal(exportRows(g, 'strength').length, 4);
});
test('finishing closes active shifts; undo reopens the game and its shifts', () => {
  const before = on(game(), '7', 50);
  const ended = record(before, { type: 'end', remaining: 0 });
  assert.equal(derive(ended).ended, true);
  assert.equal(derive(ended).totals['7'].ice_seconds, 50);
  assert.equal(Object.keys(derive(ended).active).length, 0);
  assert.throws(() => record(ended, { type: 'clock', remaining: 0 }), /ended/);
  assert.deepEqual(derive(undo(ended)), derive(before));
});
test('invalid countdown, roster, and bench tallies are rejected', () => {
  const g = on(game(), '7', 800);
  assert.throws(() => record(g, { type: 'clock', remaining: 801 }), /counts down/);
  for (const remaining of [-1, 901, 1.2, NaN]) assert.throws(() => record(g, { type: 'clock', remaining }));
  assert.throws(() => record(g, { type: 'stat', player: '12', metric: 'shots_for' }));
  assert.throws(() => on(g, '7', 799));
  assert.throws(() => on(g, '12', 799, '19'));
  assert.throws(() => newGame('', '', ['1', '01', '2', '3', '4', '5']));
});
test('exports include all six players and explicitly mark open interval durations', () => {
  let g = on(game(), '7', 850);
  g = record(g, { type: 'clock', remaining: 800 });
  assert.equal(exportRows(g, 'players').length, 7);
  const shifts = exportRows(g, 'shifts');
  assert.equal(shifts[1][shifts[0].indexOf('duration_seconds')], 50);
  assert.equal(shifts[1][shifts[0].indexOf('status')], 'in_progress_through_last_clock');
  assert.equal(derive(g).ended, false);
});
test('event log separates manual clock references from actual recording timestamps', () => {
  const g = record(on(game(), '7', 800), { type: 'stat', metric: 'zone_exits', player: '7' });
  const rows = exportRows(g, 'events'), headers = rows[0], last = rows.at(-1);
  assert.equal(last[headers.indexOf('clock_reference')], '13:20');
  assert.equal(last[headers.indexOf('clock_source')], 'last_entered_clock');
  assert.match(last[headers.indexOf('recorded_at')], /^\d{4}-/);
  assert.equal(last[headers.indexOf('shift_id')], derive(g).shifts[0].id);
});
test('CSV quotes titles, supports Unicode and protects spreadsheet formula strings', () => {
  const result = csv([['Hawks, "home"', '=2+2', 'Équipe', 0, null]]);
  assert.equal(result, '\uFEFF"Hawks, ""home""","\'=2+2","Équipe","0",""\r\n');
});
