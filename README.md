# Rinkside

A phone-friendly hockey tracker for six players. Record shifts, tally goals, shots, and zone events, time special teams, undo recording actions, and export CSVs for Google Sheets.

## Use

Enter six jersey numbers to start a game. Track up to two players on the ice at a time. The lineup warns whenever fewer than two are on the ice during a game. Tap a bench player to fill an open spot. When both spots are full, tapping a bench jersey opens a pair change with that incoming player already selected; choose the second player and enter the countdown clock time once. Tap an on-ice player to manage their individual shift.

Every goal, shot, or zone tally tap adds one to both players currently on the ice. Each button displays the current-shift count for each player. If only one player is on the ice, only that player receives the tally and the lineup warning stays visible. A single Undo reverses the tap for every recipient. **Goals for** and **Goals against** also produce **+/-** in Game totals: goals for minus goals against, across all recorded strengths. Goals and shots have separate tally buttons.

Use **Change pair** to select two bench players and enter one clock time. This ends both outgoing shifts and starts both incoming shifts together. Pair changes are the default. Select **Change one player instead** in the pair dialog when only one player is coming off. You can switch back with **Change both players instead**. One Undo reverses the entire pair change, restoring both outgoing players and their shift counts. Canceling the dialog records nothing.

Periods last 15 minutes. The game clock is entered manually. Shift and strength durations advance through the most recently entered game time. A strength selection persists until changed. Player ice time is split at strength changes and totaled across all shifts. Tallies use the last entered game clock as a reference; saved tally events also retain a separate recording timestamp.

Games stay in the current browser on the current device. No account, backend, analytics, or external runtime services are required. Export your CSVs before clearing browser data. Open the app online once, then open Help and wait for the offline-ready status before using it offline. On Android, Chrome's Add to Home screen option makes it easy to reopen at the rink.

## GitHub Pages

The website files are in `docs/`. To publish this repository:

1. Open repository **Settings > Pages**.
2. Select **Deploy from a branch**.
3. Choose **main**, select **/docs**, and save.

For a repository named `cotedm/rinkside`, the expected address after deployment is `https://cotedm.github.io/rinkside/`.

All asset URLs, service worker scope, installed app identity, and local storage keys support a project subdirectory. The `.nojekyll` file publishes the static assets directly.

## Local development

Requires Node.js for the model tests and Python 3 for the optional local server. The app itself has no package dependencies or build step.

```sh
node --test model.test.mjs
python3 -m http.server 43188
```

Open `http://localhost:43188/docs/`. HTTPS or localhost is required for service worker support.

When shipping changes to app shell files, increment the service worker cache version in `docs/sw.js`.

## CSV export

**Export CSV** downloads one file immediately, with one row per player for all shifts combined. It contains goal/shot/zone tallies, `plus_minus` (goals for minus goals against), number of shifts, total ice time, and a column such as `ice_seconds_PP` for each strength recorded in that game. Strength columns use numeric seconds for analysis in Google Sheets. Strengths that have never been recorded are omitted. The default 5on5 is recorded when the game starts; other strengths appear as soon as selected, even before time advances.

The on-screen Game totals table shows the same per-player strength times as `MM:SS`. Swipe the table horizontally to see additional strength columns.

Exporting never ends or erases a game. In-progress totals are measured through the most recently entered clock, which is included in the CSV. Undo reverses the most recent recording action, including substitutions, strength changes, period changes, and finishing a game. It also recalculates strength totals and removes a strength column if its only recorded appearance is undone. Existing saved games remain readable; older tallies keep their original per-player counts, and new taps credit everyone currently on the ice.
