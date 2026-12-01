export const PERIOD_SECONDS = 900;
export const MAX_ON_ICE = 2;
export const STRENGTHS = ['5on5', 'PP', 'PK', '5on3', '4on4', '4on3', '3on3'];
export const METRICS = ['goals_for', 'goals_against', 'shots_for', 'shots_against', 'zone_entries', 'zone_exits'];
export const LABELS = { goals_for: 'Goal for', goals_against: 'Goal against', shots_for: 'Shot for', shots_against: 'Shot against', zone_entries: 'Zone entry', zone_exits: 'Zone exit' };
const id = () => globalThis.crypto.randomUUID();
export const clock = seconds => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
export const elapsed = (period, remaining) => (period - 1) * PERIOD_SECONDS + PERIOD_SECONDS - remaining;
const emptyStats = () => Object.fromEntries(METRICS.map(k => [k, 0]));
export function newGame(name, date, roster) {
  if (roster.length !== 6 || new Set(roster).size !== 6 || roster.some(n => !/^\d{1,2}$/.test(n))) throw Error('Enter six different jersey numbers, using one or two digits each.');
  if (new Set(roster.map(Number)).size !== 6) throw Error('Each player needs a different jersey number.');
  return { version: 1, id: id(), name: name.trim() || 'Hockey game', date, roster, events: [{ id: id(), type: 'start', period: 1, remaining: 900, recorded_at: new Date().toISOString() }] };
}
export function derive(game) {
  const state = { period: 1, remaining: 900, strength: '5on5', ended: false, active: {}, shifts: [], segments: [], totals: Object.fromEntries(game.roster.map(n => [n, { ...emptyStats(), shifts: 0, ice_seconds: 0, ice_by_strength: Object.fromEntries(STRENGTHS.map(s => [s, 0])) }])), strengthTotals: Object.fromEntries(STRENGTHS.map(s => [s, 0])) };
  let segment = { strength: '5on5', period: 1, start_remaining: 900, start_elapsed: 0, end_remaining: null, end_elapsed: null };
  const closeShift = (player, at, remaining, period) => {
    const shift = state.active[player];
    if (!shift) return;
    shift.end_elapsed = at; shift.end_remaining = remaining; shift.end_period = period;
    delete state.active[player];
  };
  const startShift = (player, event, at) => {
    const shift = { id: event.type === 'pair_change' ? `${event.id}:${player}` : event.id, player, period: event.period, start_remaining: event.remaining, start_elapsed: at, end_elapsed: null, end_remaining: null, end_period: null, ...emptyStats() };
    state.shifts.push(shift); state.active[player] = shift;
    state.totals[player].shifts++;
  };
  const closeSegment = (at, remaining) => {
    segment.end_elapsed = at; segment.end_remaining = remaining;
    state.segments.push(segment);
  };
  for (const event of game.events) {
    const at = elapsed(event.period, event.remaining);
    if (event.type === 'period') {
      const boundary = (event.period - 1) * 900;
      for (const player of Object.keys(state.active)) closeShift(player, boundary, 0, event.period - 1);
      closeSegment(boundary, 0);
      segment = { strength: state.strength, period: event.period, start_remaining: 900, start_elapsed: boundary, end_remaining: null, end_elapsed: null };
    }
    state.period = event.period; state.remaining = event.remaining;
    if (event.type === 'substitution') {
      if (event.outPlayer) closeShift(event.outPlayer, at, event.remaining, event.period);
      startShift(event.inPlayer, event, at);
    }
    if (event.type === 'pair_change') {
      for (const player of event.outPlayers) closeShift(player, at, event.remaining, event.period);
      for (const player of event.inPlayers) startShift(player, event, at);
    }
    if (event.type === 'leave') closeShift(event.player, at, event.remaining, event.period);
    if (event.type === 'strength') {
      closeSegment(at, event.remaining);
      state.strength = event.strength;
      segment = { strength: state.strength, period: event.period, start_remaining: event.remaining, start_elapsed: at, end_remaining: null, end_elapsed: null };
    }
    if (event.type === 'stat') {
      // Earlier versions stored one player per tap. Preserve those saved counts.
      for (const player of event.players ?? [event.player]) {
        state.totals[player][event.metric]++;
        state.active[player][event.metric]++;
      }
    }
    if (event.type === 'end') {
      for (const player of Object.keys(state.active)) closeShift(player, at, event.remaining, event.period);
      closeSegment(at, event.remaining);
      state.ended = true;
    }
  }
  if (!state.ended) state.segments.push(segment);
  const now = elapsed(state.period, state.remaining);
  for (const shift of state.shifts) {
    const end = shift.end_elapsed ?? now;
    const total = state.totals[shift.player];
    total.ice_seconds += end - shift.start_elapsed;
    for (const segment of state.segments) {
      const overlap = Math.max(0, Math.min(end, segment.end_elapsed ?? now) - Math.max(shift.start_elapsed, segment.start_elapsed));
      total.ice_by_strength[segment.strength] += overlap;
    }
  }
  for (const item of state.segments) state.strengthTotals[item.strength] += (item.end_elapsed ?? now) - item.start_elapsed;
  for (const total of Object.values(state.totals)) total.plus_minus = total.goals_for - total.goals_against;
  state.recordedStrengths = STRENGTHS.filter(strength => state.segments.some(segment => segment.strength === strength));
  return state;
}
export function record(game, action) {
  const state = derive(game);
  if (state.ended) throw Error('This game has ended. Undo the end-game action to continue.');
  const event = { ...action, id: id(), recorded_at: new Date().toISOString(), period: action.type === 'period' ? state.period + 1 : state.period, remaining: action.type === 'period' ? 900 : (action.remaining ?? state.remaining) };
  if (!Number.isInteger(event.remaining) || event.remaining < 0 || event.remaining > 900) throw Error('Enter a clock time between 00:00 and 15:00.');
  if (action.type !== 'period' && event.remaining > state.remaining) throw Error(`The clock counts down. Enter ${clock(state.remaining)} or earlier in this period.`);
  if (action.type === 'substitution') {
    if (!game.roster.includes(action.inPlayer) || state.active[action.inPlayer]) throw Error('Choose a player who is on the bench.');
    if (action.outPlayer && !state.active[action.outPlayer]) throw Error('The player being replaced must be on the ice.');
    if (Object.keys(state.active).length + (action.outPlayer ? 0 : 1) > MAX_ON_ICE) throw Error('Only two players can be on the ice. Replace an on-ice player, or end a shift first.');
  } else if (action.type === 'pair_change') {
    const players = Object.keys(state.active);
    if (players.length !== MAX_ON_ICE) throw Error('Put two players on the ice before changing the pair.');
    if (!Array.isArray(action.inPlayers) || action.inPlayers.length !== MAX_ON_ICE || new Set(action.inPlayers).size !== MAX_ON_ICE || action.inPlayers.some(n => !game.roster.includes(n) || state.active[n])) throw Error('Choose two different players from the bench.');
    event.inPlayers = [...action.inPlayers];
    event.outPlayers = players;
  } else if (action.type === 'leave') {
    if (!state.active[action.player]) throw Error('That player is already on the bench.');
  } else if (action.type === 'stat') {
    const players = Object.keys(state.active);
    if (!players.length || !METRICS.includes(action.metric)) throw Error('Put a player on the ice before recording a tally.');
    if (players.length > MAX_ON_ICE) throw Error('End a shift to return to two players before recording a tally.');
    event.players = players;
    event.shift_ids = Object.fromEntries(players.map(n => [n, state.active[n].id]));
    delete event.player;
    delete event.shift_id;
    event.strength = state.strength;
    event.clock_source = 'last_entered_clock';
    event.remaining = state.remaining;
  } else if (action.type === 'strength') {
    if (!STRENGTHS.includes(action.strength) || action.strength === state.strength) throw Error('Choose a different strength.');
  } else if (!['clock', 'period', 'end'].includes(action.type)) throw Error('Unknown action.');
  return { ...game, events: [...game.events, event] };
}
export function undo(game) {
  if (game.events.length <= 1) throw Error('Nothing to undo yet.');
  return { ...game, events: game.events.slice(0, -1) };
}
export function describe(event) {
  switch (event.type) {
    case 'start': return 'Game started';
    case 'substitution': return `#${event.inPlayer} on${event.outPlayer ? ` · #${event.outPlayer} off` : ''}`;
    case 'pair_change': return `${event.inPlayers.map(n => `#${n}`).join(' + ')} on · ${event.outPlayers.map(n => `#${n}`).join(' + ')} off`;
    case 'leave': return `#${event.player} off the ice`;
    case 'stat': return `${LABELS[event.metric]} · ${(event.players ?? [event.player]).map(n => `#${n}`).join(' + ')}`;
    case 'strength': return `Strength changed to ${event.strength}`;
    case 'clock': return 'Clock updated';
    case 'period': return `Period ${event.period} started · shifts cleared`;
    case 'end': return 'Game ended';
  }
}
export function csv(rows) {
  return '\uFEFF' + rows.map(row => row.map(value => {
    let text = value == null ? '' : String(value);
    if (typeof value !== 'number' && /^[\s]*[=+\-@\t\r]/.test(text)) text = `'${text}`;
    return `"${text.replaceAll('"', '""')}"`;
  }).join(',')).join('\r\n') + '\r\n';
}
export function exportRows(game) {
  const state = derive(game);
  const common = [game.id, game.name, game.date];
  const headers = ['game_id', 'game', 'date'];
  return [[...headers, 'jersey', 'shifts', 'ice_seconds', 'ice_time', ...METRICS, 'plus_minus', ...state.recordedStrengths.map(strength => `ice_seconds_${strength}`), 'through_period', 'through_clock', 'game_ended'], ...game.roster.map(n => [...common, n, state.totals[n].shifts, state.totals[n].ice_seconds, clock(state.totals[n].ice_seconds), ...METRICS.map(k => state.totals[n][k]), state.totals[n].plus_minus, ...state.recordedStrengths.map(strength => state.totals[n].ice_by_strength[strength]), state.period, clock(state.remaining), state.ended])];
}
