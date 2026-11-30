# Rinkside

A phone-friendly hockey tracker for six players. Record shifts, tally shots and zone events, time special teams, undo recording actions, and export CSVs for Google Sheets.

## Use

Enter six jersey numbers to start a game. Tap a bench player, choose who they replace (or Nobody), and enter the countdown clock time. Tap an on-ice player to select them for tallies.

Periods last 15 minutes. The game clock is entered manually. Shift and strength durations advance through the most recently entered game time. A strength selection persists until changed. Tallies use the last entered game clock as a reference and have a separate recording timestamp in the event export.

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

## CSV exports

- **Player totals:** all six players, tallies, number of shifts, and recorded ice time.
- **Shift details:** start/end clocks, duration in seconds, and tallies per shift.
- **Strength intervals:** strength, period, start/end clocks, and duration in seconds.
- **Full event log:** each recording action, game clock reference, and recording timestamp.

Exporting never ends or erases a game. Open shifts and strength intervals are marked as in progress and measured through the most recently entered clock. Undo reverses the most recent recording action, including substitutions, strength changes, period changes, and finishing a game.
