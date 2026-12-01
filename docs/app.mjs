import { MAX_ON_ICE, STRENGTHS, METRICS, LABELS, clock, elapsed, newGame, derive, record, undo, describe, csv, exportRows } from './model.mjs';

const $ = selector => document.querySelector(selector);
const app = $('#app'), modal = $('#modal');
const KEY = 'rinkside-v1:' + new URL('.', import.meta.url).pathname;
const TALLY_UI = {
  goals_for: { label: 'Goals for', tone: 'for goal' },
  goals_against: { label: 'Goals against', tone: 'against goal' },
  shots_for: { label: 'Shots for', tone: 'for' },
  shots_against: { label: 'Shots against', tone: 'against' },
  zone_entries: { label: 'Zone entries', tone: 'entry' },
  zone_exits: { label: 'Zone exits', tone: 'exit' },
};
const signed = value => value > 0 ? `+${value}` : String(value);
const icons = {
  undo: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 4 3 9l5 5M3 9h10a7 7 0 0 1 0 14" transform="translate(1 -2)"/></svg>',
  export: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12m-4-4 4 4 4-4M4 16v4h16v-4"/></svg>',
  edit: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m15 4 5 5M4 20l5-1L21 7l-5-5L4 14v6Z"/></svg>',
  info: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.1"/></svg>',
  rink: '<svg viewBox="0 0 48 48" aria-hidden="true"><rect x="3" y="8" width="42" height="32" rx="11"/><path d="M24 8v32M14 9v30m20-30v30"/><circle cx="24" cy="24" r="6"/></svg>',
};
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const localDate = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
let data = { version: 1, games: [], current: null }, selected = null, toastTimer, storageProblem = '';
try {
  const saved = localStorage.getItem(KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (parsed.version !== 1 || !Array.isArray(parsed.games)) throw Error('Unrecognized saved data');
    parsed.games.forEach(game => derive(game));
    data = parsed;
  }
} catch {
  storageProblem = 'Saved games could not be loaded. Your existing storage has been kept. Download a backup from Help before resetting it.';
}
const current = () => data.games.find(game => game.id === data.current);
function persist(next) {
  if (storageProblem) throw Error(storageProblem);
  try { localStorage.setItem(KEY, JSON.stringify(next)); }
  catch { throw Error('This phone could not save the change. Free some browser storage and try again. Export your saved game before closing.'); }
  data = next;
  $('#save-status').textContent = 'Saved on this phone';
}
function showToast(message) {
  $('#toast').textContent = message;
  $('#toast').classList.add('visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 2600);
}
function changeGame(game, selectedPlayer) {
  persist({ ...data, games: data.games.map(g => g.id === game.id ? game : g) });
  if (selectedPlayer !== undefined) selected = selectedPlayer;
  const state = derive(game);
  if (!state.active[selected]) selected = Object.keys(state.active)[0] ?? null;
  render();
}
function commit(action, selectedPlayer) {
  const next = record(current(), action);
  changeGame(next, selectedPlayer);
  if (navigator.vibrate) navigator.vibrate(15);
  return next;
}
function performUndo() {
  try {
    const game = current(), last = game.events.at(-1);
    changeGame(undo(game), last.outPlayers?.[0] ?? last.outPlayer ?? last.player ?? selected);
    showToast(`Undone: ${describe(last)}`);
  } catch (error) { showToast(error.message); }
}

function renderSetup() {
  document.querySelector('.footer-actions')?.remove();
  const roster = data.games.at(-1)?.roster ?? Array(6).fill('');
  app.innerHTML = `<section class="setup-shell">
    <div class="setup-intro"><p class="eyebrow">Your game. One tap at a time.</p><h1>Ready for puck drop.</h1><p>Six players. Every shift. A simple way to keep your eyes on the ice and your stats in one place.</p></div>
    <form id="setup-form" class="card setup-card">
      <div class="section-heading"><h2>Set up your game</h2><span class="small-pill">NEW SESSION</span></div>
      <div class="field-row"><div class="field"><label for="game-name">Game name</label><input id="game-name" name="name" maxlength="80" placeholder="e.g. Hawks vs. Wolves" autocomplete="off"></div><div class="field"><label for="game-date">Game date</label><input id="game-date" name="date" type="date" required value="${localDate()}"></div></div>
      <div class="setup-divider"></div><label class="field-label" for="player-0">Your six players</label><p class="hint" style="margin-top:7px">Enter their jersey numbers. You only need to do this once.</p>
      <div class="roster-fields">${roster.map((number, i) => `<label class="roster-field"><span aria-hidden="true">#</span><input class="roster-input" id="player-${i}" name="player-${i}" aria-label="Player ${i + 1} jersey number" inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2" required autocomplete="off" value="${esc(number)}"></label>`).join('')}</div>
      <div class="setup-details"><span>15-minute periods</span><span>Clock counts down</span><span>CSV export</span></div>
      <p class="form-error" id="setup-error" role="alert">${esc(storageProblem)}</p>
      <div class="setup-footer"><p class="hint">Autosaved on this phone.<br>Undo any recording action.</p><button class="button primary" type="submit">Start game</button></div>
    </form><p class="local-note">Your games stay in this browser on this phone. Export your CSVs before clearing browser data.</p>
  </section>`;
  $('#setup-form').addEventListener('submit', event => {
    event.preventDefault();
    try {
      const fields = new FormData(event.target);
      const game = newGame(fields.get('name'), fields.get('date'), Array.from({ length: 6 }, (_, i) => fields.get(`player-${i}`).trim()));
      persist({ ...data, games: [...data.games, game], current: game.id });
      selected = null; render(); showToast('Tap a jersey to put your first player on the ice.');
    } catch (error) { $('#setup-error').textContent = error.message; }
  });
}
function activityItems(events) {
  return events.slice().reverse().map(event => `<li class="activity-item"><div class="activity-icon" aria-hidden="true">${event.type === 'stat' ? '+' : ['substitution', 'pair_change'].includes(event.type) ? '↔' : event.type === 'strength' ? 'S' : '◷'}</div><div class="activity-content"><strong>${esc(describe(event))}</strong><small>${event.type === 'stat' ? `${esc(event.strength)} · clock reference` : event.type === 'period' ? 'New period · 15-minute clock' : 'Recorded game time'}</small></div><span class="activity-time">P${event.period} · ${clock(event.remaining)}</span></li>`).join('');
}
function render() {
  const game = current();
  if (!game) return renderSetup();
  const state = derive(game), active = state.active[selected];
  const activePlayers = Object.keys(state.active), activeCount = activePlayers.length;
  const live = activeCount > 0 && activeCount <= MAX_ON_ICE && !state.ended;
  const lineupWarning = state.ended || activeCount === MAX_ON_ICE ? '' : activeCount === 0 ? 'No players on ice. Add two players.' : activeCount === 1 ? 'Only 1 of 2 players on ice. Add one more.' : `${activeCount} players on ice. End a shift to get back to two.`;
  const recent = game.events.filter(e => e.type !== 'start').slice(-5);
  const currentSegment = state.segments.at(-1);
  const segmentSeconds = (currentSegment.end_elapsed ?? elapsed(state.period, state.remaining)) - currentSegment.start_elapsed;
  app.innerHTML = `<div class="page-heading"><div><p class="eyebrow">${state.ended ? 'Final whistle' : 'Game day notebook'}</p><h1>${esc(game.name)}</h1><p class="game-subtitle">${esc(game.date)} <span aria-hidden="true">/</span> 6 players <span aria-hidden="true">/</span> 15-minute periods</p></div><span class="small-pill">${state.ended ? 'COMPLETE' : 'RECORDING'}</span></div>
    ${state.ended ? '<div class="ended-banner">Game saved. Export your results below, or use Undo to reopen the game.</div>' : ''}
    <div class="game-grid"><div class="main-column">
      <section class="card clock-card" aria-label="Game clock"><div class="clock-top"><p class="eyebrow">Last entered game clock</p><button class="period-button" id="period-button" ${state.ended ? 'disabled' : ''}>Period ${state.period}</button></div><div class="clock-main"><button id="clock-button" class="clock-value" aria-label="Update game clock, currently ${clock(state.remaining)}" ${state.ended ? 'disabled' : ''}>${clock(state.remaining)}${icons.edit}</button><div class="clock-aside"><div class="strength-value">${state.strength}</div><p class="hint">${clock(segmentSeconds)} this interval</p></div></div><div class="clock-footer"><span>Manual clock · durations through P${state.period} ${clock(state.remaining)}</span><button id="clock-update" ${state.ended ? 'disabled' : ''}>Update time</button></div></section>
      <section class="card"><div class="section-heading"><h2>Your lineup</h2><div class="lineup-tools"><span class="hint">${activeCount} / ${MAX_ON_ICE} on ice</span>${activeCount === MAX_ON_ICE && !state.ended ? '<button class="text-button" id="pair-button">Change pair</button>' : ''}</div></div><div class="roster">${game.roster.map(n => `<button class="jersey ${state.active[n] ? 'on' : ''} ${selected === n ? 'selected' : ''}" data-player="${n}" aria-pressed="${selected === n}" aria-label="Player ${n}, ${state.active[n] ? 'on ice, select to manage shift' : 'on bench, start shift'}" ${state.ended ? 'disabled' : ''}><span class="jersey-number">${n}</span><span class="jersey-status">${state.active[n] ? 'On ice' : 'Bench'}</span></button>`).join('')}</div>${lineupWarning ? `<p class="lineup-warning" role="status">${icons.info}${lineupWarning}</p>` : '<p class="roster-hint">' + icons.info + ' Tap a bench jersey to change the pair.</p>'}</section>
      <section class="card tally-card"><div class="section-heading"><div class="player-context"><div><h2>On-ice tallies</h2><p>${live ? activePlayers.map(n => `#${n}`).join(' + ') + (activeCount === 2 ? ' · +1 to both' : ' · +1 each tap') : state.ended ? 'Game complete' : 'Put players on the ice to record tallies'}</p></div></div>${active ? `<button class="text-button" id="leave-button">End #${selected} shift</button>` : ''}</div>
        <div class="tallies">${METRICS.map(key => `<button class="tally ${TALLY_UI[key].tone}" data-stat="${key}" ${live ? '' : 'disabled'} aria-label="Add ${LABELS[key].toLowerCase()} to every on-ice player"><span class="tally-label">${TALLY_UI[key].label}</span><span class="tally-bottom"><span class="tally-player-counts">${activeCount ? activePlayers.map(n => `<span class="tally-player"><small>#${n}</small><span class="tally-count" data-tally-player="${n}">${state.active[n][key]}</span></span>`).join('') : '<span class="tally-count">0</span>'}</span><span class="plus" aria-hidden="true">+</span></span></button>`).join('')}</div><div class="tally-note"><span>Current shift totals</span><span>One tap = +1 each</span></div>
      </section>
      <section class="card"><div class="section-heading"><h2>Ice strength</h2><span class="hint">Stays until changed</span></div><div class="strength-buttons">${STRENGTHS.map(s => `<button class="strength-button ${s === state.strength ? 'chosen' : ''}" data-strength="${s}" aria-pressed="${s === state.strength}" ${state.ended ? 'disabled' : ''}>${s}</button>`).join('')}</div><div class="strength-summary">${STRENGTHS.filter(s => state.strengthTotals[s] || s === state.strength).map(s => `<span class="strength-total">${s}<strong>${clock(state.strengthTotals[s])}</strong></span>`).join('')}</div><p class="hint" style="margin-top:11px;font-size:.75rem">Game totals through the last entered clock.</p></section>
    </div><aside class="side-column">
      <section class="card"><div class="section-heading"><h2>Game totals</h2><span class="small-pill">ALL SHIFTS</span></div><div class="stats-scroll" tabindex="0" role="region" aria-label="Player game totals; scroll horizontally for strength ice time"><table class="stats-table"><caption>Recorded totals for your six players</caption><thead><tr><th scope="col">Player</th><th scope="col"><abbr title="Goals for">GF</abbr></th><th scope="col"><abbr title="Goals against">GA</abbr></th><th scope="col" title="Goals for minus goals against">+/-</th><th scope="col"><abbr title="Shots for">SF</abbr></th><th scope="col"><abbr title="Shots against">SA</abbr></th><th scope="col"><abbr title="Zone entries">ENT</abbr></th><th scope="col"><abbr title="Zone exits">EXT</abbr></th><th scope="col">Ice time</th>${state.recordedStrengths.map(strength => `<th scope="col" data-strength-column="${strength}">${strength}<span class="strength-column-label">Ice time</span></th>`).join('')}</tr></thead><tbody>${game.roster.map(n => `<tr class="${n === selected ? 'selected-row' : ''}" data-totals-player="${n}"><td>#${n}</td>${METRICS.map((k, i) => `<td data-total-metric="${k}">${state.totals[n][k]}</td>${i === 1 ? `<td data-plus-minus>${signed(state.totals[n].plus_minus)}</td>` : ''}`).join('')}<td>${clock(state.totals[n].ice_seconds)}</td>${state.recordedStrengths.map(strength => `<td data-strength-time="${strength}">${clock(state.totals[n].ice_by_strength[strength])}</td>`).join('')}</tr>`).join('')}</tbody></table></div><p class="table-key">GF / GA: goals for / against · +/-: GF minus GA<br>SF / SA: shots for / against · ENT / EXT: zone entries / exits<br>Swipe the table for ice time at each recorded strength.</p></section>
      <section class="card"><div class="section-heading"><h2>Recent activity</h2>${recent.length ? '<button class="text-button" id="all-activity">View all</button>' : '<span class="small-pill">GAME LOG</span>'}</div>${recent.length ? `<ul class="activity-list">${activityItems(recent)}</ul>` : `<div class="empty-state">${icons.rink}The ice is fresh.<br>Your shifts and tallies will appear here.</div>`}</section>
      ${!state.ended ? '<button class="text-button" id="end-game">Finish game</button>' : ''}
      <p class="hint" style="font-size:.75rem;text-align:center">Saved in this browser · export before clearing data</p>
    </aside></div>`;
  document.querySelector('.footer-actions')?.remove();
  const footer = document.createElement('footer'); footer.className = 'footer-actions';
  footer.innerHTML = `<div class="footer-actions-inner"><button class="button undo-button" id="undo-button" ${game.events.length <= 1 ? 'disabled' : ''}>${icons.undo}Undo last</button><span class="undo-description">${game.events.length > 1 ? esc(describe(game.events.at(-1))) : 'Your game is saved as you go'}</span><button class="button primary export-button" id="export-button">${icons.export}Export CSV</button></div>`;
  document.body.append(footer);
  document.querySelectorAll('[data-player]').forEach(button => button.onclick = () => {
    const n = button.dataset.player;
    if (state.active[n]) { selected = n; render(); }
    else if (activeCount === MAX_ON_ICE) pairDialog(n);
    else shiftDialog(n);
  });
  document.querySelectorAll('[data-stat]').forEach(button => button.onclick = () => {
    try { commit({ type: 'stat', metric: button.dataset.stat }); }
    catch (error) { showToast(error.message); }
  });
  document.querySelectorAll('[data-strength]').forEach(button => button.onclick = () => {
    if (button.dataset.strength === state.strength) return;
    clockDialog({ title: `Switch to ${button.dataset.strength}`, copy: `${state.strength} ends and ${button.dataset.strength} starts at this game time.`, label: 'Save strength', action: { type: 'strength', strength: button.dataset.strength } });
  });
  const updateClock = () => clockDialog({ title: 'Update game clock', copy: 'Enter the time showing on the rink clock. This updates shift and strength durations.', label: 'Save time', action: { type: 'clock' } });
  $('#clock-button').onclick = updateClock; $('#clock-update').onclick = updateClock;
  $('#period-button').onclick = periodDialog;
  if ($('#pair-button')) $('#pair-button').onclick = () => pairDialog();
  if ($('#leave-button')) $('#leave-button').onclick = () => clockDialog({ title: `End #${selected}’s shift`, copy: 'Record this player leaving without a tracked replacement.', label: 'End shift', action: { type: 'leave', player: selected } });
  $('#undo-button').onclick = performUndo;
  $('#export-button').onclick = exportTotals;
  if ($('#all-activity')) $('#all-activity').onclick = () => openModal('Game log', `<p class="modal-copy">Newest first. Tallies use the last entered game clock.</p><ul class="activity-list all-events">${activityItems(game.events)}</ul>`);
  if ($('#end-game')) $('#end-game').onclick = () => clockDialog({ title: 'Finish this game', copy: 'Enter the final clock time. Open shifts and the strength interval will end here. Your game stays saved.', label: 'Finish game', action: { type: 'end' }, defaultRemaining: 0 });
}

function openModal(title, body) {
  if (modal.open) modal.close();
  modal.innerHTML = `<div class="modal-top"><h2 id="modal-title">${esc(title)}</h2><button class="icon-button close-modal" aria-label="Close dialog">✕</button></div>${body}`;
  modal.querySelector('.close-modal').onclick = () => modal.close();
  modal.showModal();
}
function clockDialog({ title, copy, label, action, extra = '', beforeSave, defaultRemaining }) {
  const state = derive(current()), remaining = defaultRemaining ?? state.remaining;
  openModal(title, `<p class="modal-copy">${esc(copy)}</p><form id="clock-form">${extra}<p class="field-label">Period ${state.period} · game time remaining</p><div class="clock-fields"><label for="clock-mm">Minutes<input class="clock-input" id="clock-mm" inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2" required value="${String(Math.floor(remaining / 60)).padStart(2, '0')}" autocomplete="off"></label><span class="colon" aria-hidden="true">:</span><label for="clock-ss">Seconds<input class="clock-input" id="clock-ss" inputmode="numeric" pattern="[0-9]{1,2}" maxlength="2" required value="${String(remaining % 60).padStart(2, '0')}" autocomplete="off"></label></div><p class="hint">Last recorded: ${clock(state.remaining)}. The clock counts down.</p><p id="clock-error" class="form-error" role="alert"></p><div class="modal-actions"><button class="button secondary" type="button" id="cancel-clock">Cancel</button><button class="button primary" type="submit">${esc(label)}</button></div></form>`);
  $('#cancel-clock').onclick = () => modal.close();
  for (const input of modal.querySelectorAll('.clock-input')) input.addEventListener('focus', () => input.select());
  $('#clock-form').onsubmit = event => {
    event.preventDefault();
    try {
      const mm = $('#clock-mm').value, ss = $('#clock-ss').value;
      if (!/^\d{1,2}$/.test(mm) || !/^\d{1,2}$/.test(ss) || Number(ss) > 59) throw Error('Use whole minutes and seconds from 00 to 59.');
      const change = { ...action, ...(beforeSave ? beforeSave() : {}), remaining: Number(mm) * 60 + Number(ss) };
      commit(change, change.inPlayer ?? change.inPlayers?.[0]);
      modal.close();
      showToast(action.type === 'substitution' ? `#${action.inPlayer} is on the ice.` : action.type === 'pair_change' ? 'Both players changed.' : 'Saved.');
    } catch (error) { $('#clock-error').textContent = error.message; }
  };
}
function shiftDialog(player) {
  if (!player) {
    const state = derive(current());
    openModal('Change one player', `<p class="modal-copy">Choose the incoming player, then choose who they replace.</p><div class="choice-list">${current().roster.filter(n => !state.active[n]).map(n => `<button class="choice" data-single-incoming="${n}">#${n}</button>`).join('')}</div>`);
    for (const button of modal.querySelectorAll('[data-single-incoming]')) button.onclick = () => shiftDialog(button.dataset.singleIncoming);
    return;
  }
  const state = derive(current()), players = Object.keys(state.active);
  let replacing = players.length < MAX_ON_ICE ? '' : state.active[selected] ? selected : players[0];
  const choices = players.length < MAX_ON_ICE ? [...players, ''] : players;
  const extra = `<p class="field-label">Who is #${player} replacing?</p><div class="choice-list">${choices.map(n => `<button class="choice" type="button" data-replace="${n}" aria-pressed="${n === replacing}">${n ? `#${n}` : 'Nobody (open spot)'}</button>`).join('')}</div><p class="hint" style="margin:-8px 0 20px">${players.length < MAX_ON_ICE ? 'An open spot is available. Leave Nobody selected to fill it.' : 'Both spots are full. Choose a player to replace.'}</p>`;
  clockDialog({ title: `Put #${player} on the ice`, copy: 'One time records the incoming player’s start and the outgoing player’s end.', label: `Start #${player}’s shift`, action: { type: 'substitution', inPlayer: player }, extra, beforeSave: () => ({ outPlayer: replacing || null }) });
  modal.querySelectorAll('[data-replace]').forEach(button => button.onclick = () => {
    replacing = button.dataset.replace;
    modal.querySelectorAll('[data-replace]').forEach(b => b.setAttribute('aria-pressed', String(b === button)));
  });
  if (players.length === MAX_ON_ICE) {
    const bothButton = document.createElement('button');
    bothButton.type = 'button'; bothButton.className = 'text-button'; bothButton.id = 'change-both-instead'; bothButton.textContent = 'Change both players instead';
    bothButton.onclick = () => pairDialog(player);
    $('#clock-form').prepend(bothButton);
  }
}
function pairDialog(firstPlayer) {
  const game = current(), state = derive(game), outgoing = Object.keys(state.active);
  const bench = game.roster.filter(n => !state.active[n]);
  const incoming = firstPlayer && bench.includes(firstPlayer) ? [firstPlayer] : [];
  const extra = `<p class="field-label">Coming off: ${outgoing.map(n => `#${n}`).join(' + ')}</p><p class="hint" style="margin-top:10px">Choose two incoming players.</p><div class="choice-list">${bench.map(n => `<button class="choice" type="button" data-incoming="${n}" aria-pressed="${incoming.includes(n)}">#${n}</button>`).join('')}</div><p class="hint" id="pair-count" role="status">${incoming.length} / 2 chosen</p>`;
  clockDialog({ title: 'Change both players', copy: 'End both current shifts and start the new pair at one game time.', label: 'Change pair', action: { type: 'pair_change' }, extra, beforeSave: () => {
    if (incoming.length !== MAX_ON_ICE) throw Error('Choose two incoming players.');
    return { inPlayers: [...incoming] };
  } });
  const updateChoices = () => {
    for (const button of modal.querySelectorAll('[data-incoming]')) {
      const chosen = incoming.includes(button.dataset.incoming);
      button.setAttribute('aria-pressed', String(chosen));
      button.disabled = incoming.length === MAX_ON_ICE && !chosen;
    }
    $('#pair-count').textContent = `${incoming.length} / 2 chosen`;
  };
  for (const button of modal.querySelectorAll('[data-incoming]')) button.onclick = () => {
    const n = button.dataset.incoming, index = incoming.indexOf(n);
    if (index >= 0) incoming.splice(index, 1);
    else if (incoming.length < MAX_ON_ICE) incoming.push(n);
    updateChoices();
  };
  const singleButton = document.createElement('button');
  singleButton.type = 'button'; singleButton.className = 'text-button'; singleButton.id = 'change-one-instead'; singleButton.textContent = 'Change one player instead';
  singleButton.onclick = () => shiftDialog(incoming[0]);
  $('#clock-form').prepend(singleButton);
  updateChoices();
}
function periodDialog() {
  const state = derive(current());
  openModal('Start the next period?', `<p class="modal-copy">This closes all active shifts at Period ${state.period} <strong>00:00</strong>, then starts Period ${state.period + 1} at <strong>15:00</strong>. Tap jerseys to set the new lineup.</p><p class="hint">Strength stays at ${state.strength} until you change it. You can undo this action.</p><div class="modal-actions"><button class="button secondary" id="cancel-period">Cancel</button><button class="button primary" id="confirm-period">Start period ${state.period + 1}</button></div><p id="period-error" class="form-error" role="alert"></p>`);
  $('#cancel-period').onclick = () => modal.close();
  $('#confirm-period').onclick = () => { try { commit({ type: 'period' }, null); modal.close(); showToast(`Period ${state.period + 1} started.`); } catch (error) { $('#period-error').textContent = error.message; } };
}
function download(content, filename, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a'); link.href = url; link.download = filename; document.body.append(link); link.click(); link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
function exportTotals() {
  const game = current();
  const filename = `${game.date}-${game.name.replace(/[^\p{L}\p{N}]+/gu, '-').slice(0, 55)}-totals.csv`;
  download(csv(exportRows(game)), filename, 'text/csv;charset=utf-8');
  showToast('Game totals CSV downloaded. Strength ice times are in seconds.');
}
function gamesDialog() {
  openModal('Your games', `<p class="modal-copy">Saved in this browser on this phone.</p>${data.games.length ? data.games.slice().reverse().map(game => `<button class="game-option ${game.id === data.current ? 'current' : ''}" data-game="${game.id}"><strong>${esc(game.name)}</strong><small>${esc(game.date)} · ${derive(game).ended ? 'Complete' : 'In progress'} · ${game.events.length - 1} actions</small></button>`).join('') : '<p class="empty-state">Your first game starts here.</p>'}<button class="button primary" id="new-game" style="width:100%;margin-top:18px">Set up a new game</button>`);
  modal.querySelectorAll('[data-game]').forEach(button => button.onclick = () => {
    try { persist({ ...data, current: button.dataset.game }); selected = Object.keys(derive(current()).active)[0] ?? null; render(); modal.close(); } catch (error) { showToast(error.message); }
  });
  $('#new-game').onclick = () => { try { persist({ ...data, current: null }); selected = null; modal.close(); renderSetup(); } catch (error) { showToast(error.message); } };
}
function helpDialog() {
  openModal('A little less looking down', `<ol class="help-list"><li><strong>Put a player on.</strong> Keep two players on the ice. Tap a bench jersey to change the pair, choose the second incoming player, and enter the rink clock time once. Choose Change one player instead for a single substitution. Open spots can be filled individually.</li><li><strong>Record tallies.</strong> Each goal, shot, or zone button adds one to every player currently on the ice. Game totals show +/- as goals for minus goals against. Undo reverses the entire tap.</li><li><strong>Change strength.</strong> Tap PP, PK, or another scenario and enter the clock time. It stays selected until changed.</li><li><strong>Keep time your way.</strong> The clock is manual. Update it at changes or stoppages. Durations only advance when you enter a new time. Tallies use the last entered clock as a reference.</li><li><strong>Undo mistakes.</strong> Undo last reverses tallies, shifts, strength changes, period changes, and finishing a game. Repeat to step back further.</li><li><strong>Export and keep.</strong> Download game totals before clearing browser data. The CSV has one row per player across all shifts, including ice time in seconds at each recorded strength. All games stay on this phone in this browser.</li></ol><div class="install-hint"><p class="hint"><strong>On your Pixel:</strong> open this site in Chrome, then use its menu and choose <strong>Add to Home screen</strong>. Load it once online and wait for “Ready offline” before going to the rink.</p><p class="connection-note" id="offline-status">${offlineReady ? 'Ready offline on this device.' : 'Preparing offline access…'}</p></div>${storageProblem ? '<button class="button outline" id="raw-backup" style="margin-top:18px">Download saved-data backup</button>' : ''}`);
  if ($('#raw-backup')) $('#raw-backup').onclick = () => download(localStorage.getItem(KEY) ?? '', 'rinkside-recovery.json', 'application/json');
}
$('#games-button').onclick = gamesDialog;
$('#help-button').onclick = helpDialog;
let offlineReady = false;
if (current()) selected = Object.keys(derive(current()).active)[0] ?? null;
render();
window.addEventListener('storage', event => {
  if (event.key === KEY) { location.reload(); }
});
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(async () => {
    offlineReady = true;
    if ($('#offline-status')) $('#offline-status').textContent = 'Ready offline on this device.';
    $('#save-status').title = 'Saved on this phone · ready offline';
  }).catch(() => {
    if ($('#offline-status')) $('#offline-status').textContent = 'Offline setup was unavailable. Keep this page open, and reconnect before reloading.';
  });
}
