import test from 'node:test';
import assert from 'node:assert/strict';
import { newGame, derive, record, undo, exportRows, csv, METRICS, describe } from './docs/model.mjs';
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
  assert.equal(s.segments.length, 3);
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
test('invalid countdown, roster, empty-lineup tallies, and metrics are rejected', () => {
  const g = on(game(), '7', 800);
  assert.throws(() => record(g, { type: 'clock', remaining: 801 }), /counts down/);
  for (const remaining of [-1, 901, 1.2, NaN]) assert.throws(() => record(g, { type: 'clock', remaining }));
  assert.throws(() => record(game(), { type: 'stat', metric: 'shots_for' }));
  assert.throws(() => record(g, { type: 'stat', metric: 'unknown' }));
  assert.throws(() => on(g, '7', 799));
  assert.throws(() => on(g, '12', 799, '19'));
  assert.throws(() => newGame('', '', ['1', '01', '2', '3', '4', '5']));
});
test('totals export includes all six players through the last entered clock', () => {
  let g = on(game(), '7', 850);
  g = record(g, { type: 'clock', remaining: 800 });
  const rows = exportRows(g), headers = rows[0];
  assert.equal(rows.length, 7);
  assert.equal(rows[1][headers.indexOf('ice_seconds')], 50);
  assert.equal(rows[1][headers.indexOf('ice_seconds_5on5')], 50);
  assert.equal(rows[1][headers.indexOf('through_clock')], '13:20');
  assert.equal(derive(g).ended, false);
});
test('saved tally events keep their manual clock references and recording timestamps', () => {
  const g = record(on(game(), '7', 800), { type: 'stat', metric: 'zone_exits', player: '7' });
  const last = g.events.at(-1);
  assert.equal(last.remaining, 800);
  assert.equal(last.clock_source, 'last_entered_clock');
  assert.match(last.recorded_at, /^\d{4}-/);
  assert.equal(last.shift_ids['7'], derive(g).shifts[0].id);
});
test('two-player limit rejects a third player while allowing replacements and refilling open spots', () => {
  let g = on(on(game(), '7', 900), '12', 900);
  assert.throws(() => on(g, '19', 850), /Only two/);
  g = on(g, '19', 850, '7');
  assert.deepEqual(Object.keys(derive(g).active).sort(), ['12', '19']);
  g = record(g, { type: 'leave', player: '19', remaining: 800 });
  g = on(g, '24', 800);
  assert.equal(Object.keys(derive(g).active).length, 2);
  assert.throws(() => on(g, '44', 800), /Only two/);
});
test('older saved games with three active players remain readable and can be corrected', () => {
  let g = on(on(game(), '7', 900), '12', 900);
  g.events.push({ ...g.events.at(-1), id: 'legacy-third-player', inPlayer: '19' });
  assert.equal(Object.keys(derive(g).active).length, 3);
  assert.throws(() => on(g, '24', 850, '7'), /Only two/);
  g = record(g, { type: 'leave', player: '19', remaining: 850 });
  assert.equal(Object.keys(derive(g).active).length, 2);
  assert.equal(Object.keys(derive(on(g, '24', 850, '7')).active).length, 2);
});
test('player strength ice time aggregates overlapping intervals across every shift', () => {
  let g = on(on(game(), '7', 900), '12', 900);
  g = record(g, { type: 'strength', strength: 'PP', remaining: 840 });
  g = on(g, '19', 810, '7');
  g = record(g, { type: 'strength', strength: 'PK', remaining: 780 });
  g = on(g, '7', 750, '19');
  g = record(g, { type: 'end', remaining: 720 });
  const s = derive(g);
  assert.deepEqual(s.recordedStrengths, ['5on5', 'PP', 'PK']);
  for (const [n, total, even, pp, pk] of [['7', 120, 60, 30, 30], ['12', 180, 60, 60, 60], ['19', 60, 0, 30, 30], ['44', 0, 0, 0, 0]]) {
    assert.equal(s.totals[n].ice_seconds, total);
    assert.equal(s.totals[n].ice_by_strength['5on5'], even);
    assert.equal(s.totals[n].ice_by_strength.PP, pp);
    assert.equal(s.totals[n].ice_by_strength.PK, pk);
    assert.equal(Object.values(s.totals[n].ice_by_strength).reduce((a, b) => a + b, 0), total);
  }
  const rows = exportRows(g), headers = rows[0];
  assert.equal(rows.length, 7);
  assert.equal(rows[1][headers.indexOf('shifts')], 2);
  assert.equal(rows[1][headers.indexOf('ice_seconds_PP')], 30);
  assert.equal(rows[2][headers.indexOf('ice_seconds_PK')], 60);
  assert.ok(!headers.includes('ice_seconds_5on3'));
  assert.ok(rows.every(row => row.length === headers.length));
});
test('strength time excludes time spent on the bench and stops at the entered clock', () => {
  let g = record(game(), { type: 'strength', strength: 'PP', remaining: 800 });
  g = on(g, '7', 750);
  g = record(g, { type: 'clock', remaining: 700 });
  assert.equal(derive(g).totals['7'].ice_by_strength.PP, 50);
  assert.equal(derive(g).totals['7'].ice_by_strength['5on5'], 0);
});
test('recorded strengths appear immediately and disappear when their only change is undone', () => {
  const initial = on(game(), '7', 900);
  const pp = record(initial, { type: 'strength', strength: 'PP', remaining: 900 });
  assert.deepEqual(derive(pp).recordedStrengths, ['5on5', 'PP']);
  assert.ok(exportRows(pp)[0].includes('ice_seconds_PP'));
  assert.ok(!exportRows(pp)[0].includes('ice_seconds_PK'));
  assert.deepEqual(derive(undo(pp)).recordedStrengths, ['5on5']);
  assert.ok(!exportRows(undo(pp))[0].includes('ice_seconds_PP'));
});
test('player strength totals span periods without counting a shift through intermission', () => {
  let g = on(game(), '7', 120);
  g = record(g, { type: 'strength', strength: 'PP', remaining: 60 });
  g = record(g, { type: 'period' });
  g = on(g, '7', 870);
  g = record(g, { type: 'clock', remaining: 810 });
  const s = derive(g);
  assert.equal(s.totals['7'].ice_seconds, 180);
  assert.equal(s.totals['7'].ice_by_strength['5on5'], 60);
  assert.equal(s.totals['7'].ice_by_strength.PP, 120);
  assert.equal(s.totals['7'].shifts, 2);
});
test('undo restores per-strength totals after a replacement or strength change', () => {
  let g = on(game(), '7', 900);
  g = record(g, { type: 'strength', strength: 'PP', remaining: 840 });
  g = record(g, { type: 'clock', remaining: 800 });
  assert.deepEqual(derive(undo(on(g, '12', 780, '7'))), derive(g));
  assert.deepEqual(derive(undo(record(g, { type: 'strength', strength: 'PK', remaining: 750 }))), derive(g));
});
test('CSV quotes titles, supports Unicode and protects spreadsheet formula strings', () => {
  const result = csv([['Hawks, "home"', '=2+2', 'Équipe', 0, null]]);
  assert.equal(result, '\uFEFF"Hawks, ""home""","\'=2+2","Équipe","0",""\r\n');
});
test('every goal, shot, and zone tally credits both active players with a single undoable event', () => {
  const before = on(on(game(), '7', 900), '12', 900);
  for (const metric of METRICS) {
    const g = record(before, { type: 'stat', metric });
    const s = derive(g), event = g.events.at(-1);
    assert.equal(g.events.length, before.events.length + 1);
    assert.deepEqual(event.players, ['7', '12']);
    for (const n of ['7', '12']) {
      assert.equal(s.totals[n][metric], 1);
      assert.equal(s.active[n][metric], 1);
      assert.equal(event.shift_ids[n], s.active[n].id);
    }
    assert.equal(s.totals['19'][metric], 0);
    assert.deepEqual(derive(undo(g)), derive(before));
    assert.match(describe(event), /#7 \+ #12/);
  }
});
test('shared tallies apply only to players actually on the ice at the time of the tap', () => {
  let g = on(on(game(), '7', 900), '12', 900);
  g = record(g, { type: 'stat', metric: 'shots_for' });
  g = on(g, '19', 850, '7');
  g = record(g, { type: 'stat', metric: 'shots_for' });
  const s = derive(g);
  assert.equal(s.totals['7'].shots_for, 1);
  assert.equal(s.totals['12'].shots_for, 2);
  assert.equal(s.totals['19'].shots_for, 1);
  assert.equal(s.active['12'].shots_for, 2);
  assert.equal(s.active['19'].shots_for, 1);
});
test('a tally with one player on ice credits only that player', () => {
  const g = record(on(game(), '7', 900), { type: 'stat', metric: 'zone_exits' });
  assert.deepEqual(g.events.at(-1).players, ['7']);
  assert.equal(derive(g).totals['7'].zone_exits, 1);
  assert.equal(derive(g).totals['12'].zone_exits, 0);
});
test('earlier single-player tally events retain their original counts', () => {
  const old = on(on(game(), '7', 900), '12', 900);
  old.events.push({ id: 'old-stat', type: 'stat', period: 1, remaining: 900, player: '7', metric: 'shots_for', strength: '5on5', shift_id: derive(old).active['7'].id, recorded_at: '2026-11-30T20:00:00Z' });
  assert.equal(derive(old).totals['7'].shots_for, 1);
  assert.equal(derive(old).totals['12'].shots_for, 0);
  const g = record(old, { type: 'stat', metric: 'shots_for' });
  assert.equal(derive(g).totals['7'].shots_for, 2);
  assert.equal(derive(g).totals['12'].shots_for, 1);
  assert.deepEqual(derive(undo(g)), derive(old));
  assert.equal(describe(old.events.at(-1)), 'Shot for · #7');
});
test('pair change closes both shifts and opens two new ones at one timestamp', () => {
  let g = on(on(game(), '7', 900), '12', 900);
  g = record(g, { type: 'strength', strength: 'PP', remaining: 840 });
  const before = g;
  g = record(g, { type: 'pair_change', inPlayers: ['19', '24'], remaining: 780 });
  assert.equal(g.events.length, before.events.length + 1);
  const atChange = derive(g);
  assert.deepEqual(Object.keys(atChange.active), ['19', '24']);
  assert.notEqual(atChange.active['19'].id, atChange.active['24'].id);
  for (const n of ['7', '12']) {
    assert.equal(atChange.totals[n].ice_seconds, 120);
    assert.equal(atChange.totals[n].ice_by_strength['5on5'], 60);
    assert.equal(atChange.totals[n].ice_by_strength.PP, 60);
  }
  for (const n of ['19', '24']) assert.equal(atChange.active[n].start_remaining, 780);
  assert.deepEqual(derive(undo(g)), derive(before));
  g = record(g, { type: 'clock', remaining: 720 });
  g = record(g, { type: 'stat', metric: 'zone_entries' });
  const s = derive(g);
  for (const n of ['19', '24']) {
    assert.equal(s.totals[n].ice_seconds, 60);
    assert.equal(s.totals[n].ice_by_strength.PP, 60);
    assert.equal(s.totals[n].zone_entries, 1);
  }
  for (const n of ['7', '12']) assert.equal(s.totals[n].zone_entries, 0);
  const rows = exportRows(g), headers = rows[0];
  assert.equal(rows[3][headers.indexOf('zone_entries')], 1);
  assert.equal(rows[4][headers.indexOf('ice_seconds_PP')], 60);
});
test('pair change rejects incomplete, duplicate, active, unknown, and backdated incoming players', () => {
  const g = on(on(game(), '7', 850), '12', 850);
  for (const inPlayers of [undefined, [], ['19'], ['19', '19'], ['7', '19'], ['19', '99'], ['19', '24', '44']]) {
    assert.throws(() => record(g, { type: 'pair_change', inPlayers, remaining: 800 }));
  }
  assert.throws(() => record(on(game(), '7', 850), { type: 'pair_change', inPlayers: ['19', '24'], remaining: 800 }));
  assert.throws(() => record(g, { type: 'pair_change', inPlayers: ['19', '24'], remaining: 860 }), /counts down/);
});
test('pair and tally events capture their own recipients and ignore caller-supplied snapshots', () => {
  const before = on(on(game(), '7', 900), '12', 900), incoming = ['19', '24'];
  const g = record(before, { type: 'pair_change', inPlayers: incoming, outPlayers: ['44', '91'], remaining: 840 });
  incoming[0] = '44';
  assert.deepEqual(g.events.at(-1).inPlayers, ['19', '24']);
  assert.deepEqual(g.events.at(-1).outPlayers, ['7', '12']);
  const tally = record(g, { type: 'stat', player: '7', players: ['7', '12'], metric: 'shots_against' });
  assert.deepEqual(tally.events.at(-1).players, ['19', '24']);
  assert.equal(tally.events.at(-1).player, undefined);
});
test('one undo restores the outgoing pair with their existing shift tallies', () => {
  const before = record(on(on(game(), '7', 900), '12', 900), { type: 'stat', metric: 'shots_for' });
  const changed = record(before, { type: 'pair_change', inPlayers: ['19', '24'], remaining: 840 });
  const tallied = record(changed, { type: 'stat', metric: 'shots_against' });
  assert.deepEqual(derive(undo(tallied)), derive(changed));
  assert.deepEqual(derive(undo(undo(tallied))), derive(before));
});
test('goal tallies update both players and plus/minus tracks negative, tied, and positive totals', () => {
  let g = on(on(game(), '7', 900), '12', 900);
  const initial = g;
  g = record(g, { type: 'stat', metric: 'goals_against' });
  for (const n of ['7', '12']) {
    assert.equal(derive(g).totals[n].goals_against, 1);
    assert.equal(derive(g).totals[n].plus_minus, -1);
  }
  assert.deepEqual(derive(undo(g)), derive(initial));
  g = record(g, { type: 'stat', metric: 'goals_for' });
  for (const n of ['7', '12']) assert.equal(derive(g).totals[n].plus_minus, 0);
  g = record(g, { type: 'stat', metric: 'goals_for' });
  for (const n of ['7', '12']) {
    const totals = derive(g).totals[n];
    assert.equal(totals.goals_for, 2);
    assert.equal(totals.plus_minus, 1);
    assert.equal(totals.shots_for, 0);
    assert.equal(totals.shots_against, 0);
    assert.equal(derive(undo(g)).totals[n].plus_minus, 0);
  }
  assert.equal(derive(g).totals['19'].plus_minus, 0);
});
test('plus/minus combines goals from all of a player’s shifts and counts the current pair only', () => {
  let g = on(on(game(), '7', 900), '12', 900);
  g = record(g, { type: 'stat', metric: 'goals_for' });
  g = record(g, { type: 'stat', metric: 'goals_against' });
  g = record(g, { type: 'stat', metric: 'goals_against' });
  g = record(g, { type: 'pair_change', inPlayers: ['19', '24'], remaining: 840 });
  g = record(g, { type: 'stat', metric: 'goals_for' });
  g = on(g, '7', 800, '19');
  g = record(g, { type: 'stat', metric: 'goals_against' });
  const totals = derive(g).totals;
  assert.equal(totals['7'].shifts, 2);
  assert.equal(totals['7'].plus_minus, -2);
  assert.equal(totals['12'].plus_minus, -1);
  assert.equal(totals['19'].plus_minus, 1);
  assert.equal(totals['24'].plus_minus, 0);
});
test('older saved games default to zero goals and zero plus/minus without changing other tallies', () => {
  const old = on(on(game(), '7', 900), '12', 900);
  old.events.push({ id: 'old-shot', type: 'stat', period: 1, remaining: 900, player: '7', metric: 'shots_for', strength: '5on5', recorded_at: '2026-11-30T20:00:00Z' });
  const totals = derive(old).totals;
  for (const n of old.roster) {
    assert.equal(totals[n].goals_for, 0);
    assert.equal(totals[n].goals_against, 0);
    assert.equal(totals[n].plus_minus, 0);
  }
  assert.equal(totals['7'].shots_for, 1);
  assert.equal(totals['12'].shots_for, 0);
});
test('totals CSV contains goal counts and negative numeric plus/minus without a text prefix', () => {
  const g = record(on(on(game(), '7', 900), '12', 900), { type: 'stat', metric: 'goals_against' });
  const rows = exportRows(g), headers = rows[0];
  for (const row of rows.slice(1, 3)) {
    assert.equal(row[headers.indexOf('goals_for')], 0);
    assert.equal(row[headers.indexOf('goals_against')], 1);
    assert.equal(row[headers.indexOf('plus_minus')], -1);
  }
  assert.equal(csv([[-1, 0, 1, '-SUM(A1:A2)']]), '\uFEFF"-1","0","1","\'-SUM(A1:A2)"\r\n');
  assert.ok(!csv(rows).includes("'-1"));
});
