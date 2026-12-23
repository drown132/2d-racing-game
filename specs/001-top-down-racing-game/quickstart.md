# Quickstart: 2D Top-Down Racing Game

**Feature**: `specs/001-top-down-racing-game` | **Date**: 2026-12-16 | **Plan**: [plan.md](./plan.md)

This quickstart describes how to run, test and manually validate the implemented game. It is a
verification guide for the implementation phase; no application code exists during planning.
All balance values, IDs and `data-testid` names referenced below are normative in
[contracts/config-contract.md](./contracts/config-contract.md) and
[contracts/ui-contract.md](./contracts/ui-contract.md).

## 1. Prerequisites

| Tool | Requirement | Notes |
|------|-------------|-------|
| Node.js | 22 LTS (`22.x`) | Verified planning environment: `v22.23.3`. Used only for tooling. |
| npm | 10.x | Verified planning environment: `10.9.9`. |
| Desktop browser | Current Chromium (Playwright-managed), plus a modern desktop browser for manual checks | Canvas 2D, Web Audio API, ES2022 modules and LocalStorage required. |
| OS | Windows, macOS or Linux | Commands below use npm scripts and work on all three. |

The shipped game has **zero runtime dependencies** and makes no network requests during play.
`vite`, `vitest` and `@playwright/test` are dev dependencies only. Playwright's Chromium binary
is not installed by `npm install`; install it once with the command in §2.

## 2. Setup and Run

From the repository root:

```bash
npm install
npx playwright install chromium
npm run dev
```

Open the URL printed by Vite (default `http://localhost:5173`) in a desktop browser.

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start the Vite dev server with hot reload. |
| `npm run build` | Produce the static production bundle in `dist/` (Vite `base: './'`, no runtime network assets). |
| `npm run preview` | Serve the built `dist/` bundle locally for production verification. |
| `npm test` | Run all Vitest unit/integration tests once in Node. |
| `npm run test:e2e` | Run the Playwright browser suite against the app (Playwright manages the web server via `playwright.config.js`). |

`package.json` uses `"type": "module"` and must expose exactly these scripts: `dev`, `build`,
`preview`, `test`, `test:e2e`.

## 3. Test-Only Browser Hooks (`?e2e=1`)

Browser tests run against `?e2e=1`. This flag enables two deterministic test seams without
changing normal gameplay:

1. **Config overrides** — Playwright injects a whitelisted deep-merge before page scripts run:

   ```js
   await page.addInitScript(() => {
     window.__RACE_TEST_OVERRIDES__ = {
       gameplay: {
         race: { laps: 1, aiCount: 2 },
         timeTrial: { laps: 1 },
         countdown: { stepSeconds: 0.1, goDisplaySeconds: 0.1 },
       },
       economy: { championship: { events: ['industrial-circuit'], laps: 1 } },
     };
   });
   await page.goto('http://localhost:5173/?e2e=1');
   ```

   Allowed paths and ranges (from config contract §2, relative to the config aggregate):
   `gameplay.race.laps` 1–5, `gameplay.race.aiCount` 0–5, `gameplay.timeTrial.laps` 1–3,
   `gameplay.countdown.stepSeconds` 0.05–1.0, `gameplay.countdown.goDisplaySeconds` 0.05–0.8,
   `economy.championship.events` 1–3 valid track IDs, `economy.championship.laps` 1–5. Without
   `?e2e=1` the hook is ignored. Overrides never bypass checkpoint/lap validation, reward
   idempotency or save validation.

2. **Debug API** — only present on `window.__racingGame` when `?e2e=1`:

   | Method | Returns / effect |
   |--------|------------------|
   | `getState()` | Current base `GameState` string. |
   | `getSnapshot()` | Serializable snapshot: state, overlay stack, race status/countdown/timer/vehicles/player telemetry, save snapshot, `lastResult`, `nextRace`. |
   | `test.setPlayerAutopilot(enabled)` | Toggles AI-driven autopilot for the player's car using the Normal difficulty preset; real physics, AI, collisions, checkpoints and settlement still run. For long deterministic laps only. |
   | `test.getPerfSample(frameCount = 120)` | Promise resolving `{ frames, averageMs, p95Ms, fps }` sampled from `requestAnimationFrame`. |

Normal (non-E2E) sessions expose no debug API and ignore the override object.

## 4. Manual Validation Scenarios

Use a fresh profile (in DevTools run `localStorage.removeItem('top-down-racing.save')` and reload)
unless a scenario says otherwise. Run these checks against `npm run dev` **without** `?e2e=1`
and with default settings unless stated. Screens and controls are identified by the
`data-testid` values in `contracts/ui-contract.md`.

### 4.1 Core smoke and screens (Stories 1, 8, 10; SC-001, SC-002, SC-012)

1. With no saved key, load the app. Main Menu opens, no console errors, canvas background is
   visible; no audio plays before any user gesture. Main Menu shows level 1, 0 XP, 0 coins,
   and every entry listed in UI contract §5. `main-standings` is absent.
2. Walk every route: Play (`main-play`) → Mode Selection; Garage (`main-garage`); Car Selection
   (`main-car-selection`); Championship (`main-championship`, opens Mode Selection focused on
   Championship); Time Trial (`main-time-trial`, opens Track Selection in Time Trial context);
   Track Selection (`main-track-selection`); Profile (`main-profile` overlay); Settings
   (`main-settings` overlay). Use every Back/close control and Escape; every visible control
   performs its labelled action, and each non-race screen returns to Main Menu.
3. Open Track Selection. All five tracks appear in order with a non-blank preview, name,
   difficulty rating 1–5, unlock text and best-time field ("No record yet"). Industrial
   Circuit is unlocked; the other four show their required levels (2, 4, 6, 8). Select a locked
   track: `track-start` is disabled and `track-start-reason` states the requirement. Pressing
   Back returns to the opener.
4. Resize the window from 1280×720 through 2560×1440 on the menu and during a race. No
   horizontal scrollbars or clipped primary controls; the whole circuit, finish line, grid and
   HUD remain visible without camera rotation.
5. SC-001 launch-to-first-movement timing: with the server already running, clear the save,
   load the app fresh, start timing when navigation begins, click through Main Menu → Circuit
   Racing (`main-play` → `mode-circuit-select`) → Industrial Circuit → `track-start`, hold W and
   stop timing at the first visible vehicle movement. The elapsed time MUST be under 30 seconds.
   The same timed assertion is automated in `tests/browser/driving-and-circuit.spec.js`.

### 4.2 Driving, physics and Industrial Circuit (Story 1; FR-002–FR-008)

1. Start Circuit Racing on Industrial Circuit: `main-play` → `mode-circuit-select` →
   `track-start`. Confirm the 3–2–1 countdown holds the player and all five AI cars on the grid
   (`TIME 00:00.00`, full nitro) and that vehicles move only after GO while the timer starts.
2. Hold W then Up Arrow: the car accelerates smoothly to top speed; while steering, momentum is
   visible (the car drifts/slides rather than snapping to a new heading). Hold S/Down: the car
   brakes, then reverses at a lower maximum speed once stopped. Hold A/Left and D/Right:
   steering is progressive, tighter at low speed and wider at high speed. Press combinations
   (throttle + steer + nitro) simultaneously.
3. Drive into a barrier, then an obstacle, then another car: the car is pushed back or
   deflected, cannot leave the drivable circuit or pass through, and does not tunnel at speed.
4. Alt-Tab or click outside the browser while holding W and D: held keys release (`blur`), so
   the car coasts to a stop instead of continuing to drive on return.
5. Press Escape during countdown, then during racing: `PAUSED` opens Pause Menu and every
   vehicle, timer, nitro level and damage value freezes. Resume returns to the exact prior state.
   Restart begins a new attempt with a fresh countdown and no rewards from the abandoned
   attempt. Escape again resumes.

### 4.3 Circuit Racing, AI, HUD and Results (Story 2; SC-003–SC-006, SC-014)

1. Complete a default Normal Circuit race on Industrial Circuit (5 laps, 6 cars). Verify:
   six cars start on staggered grid slots; AI cars follow the circuit, slow for corners, avoid
   cars where possible, recover after hits and complete all laps without getting stuck; all
   cars obey the same checkpoint and boundary rules.
2. HUD positions and content: position top-left (`POS n/6`), timer top-center, lap counter
   top-right with `COINS`/`LV` beneath, nitro meter bottom-left, speed and damage bottom-right,
   transient coin notifications below the lap counter. HUD does not hide the grid/finish line.
3. Position ordering matches validated lap/checkpoint progress and finish order. Crossing the
   finish line after cutting the infield or missing a checkpoint never increments the lap
   counter; reverse crossing never counts. (Unit tests cover every skip/reverse case; manually
   cut across the infield where the layout allows and confirm no lap is credited.)
4. On finishing, Results opens: `results-position`, `results-total-time`, `results-best-lap`,
   one `results-lap-<n>` per lap with the best marked, coin breakdown (completion/laps/win/level-up
   if any), XP breakdown, coin balance, achievements, and working Retry, Next Race and Return to
   Menu. A Normal 5-lap win from a position-1 finish awards at least the race components
   `30 + 8×5 + 60 = 130` coins and 100 race XP (plus any level-up rewards), matching Results,
   HUD/header balance and profile totals.
5. Duplication check: note coins/XP, choose Retry and complete or abandon a second race;
   rewards are only credited for the newly completed race under its new `raceId`, and no
   previous reward is paid again. Reloading on Results returns to Main Menu with the earlier
   settlement already persisted.
6. Repeat at least one race each on Easy and Hard: Easy opponents are visibly slower/less
   precise than Normal; Hard opponents are faster, corner harder and make no steering mistakes.
   All five AI cars still finish.
7. Next Race: from Industrial Circuit it starts the next unlocked track in track order for the
   same mode and difficulty; on Technical Raceway (or when no later track is unlocked) it is
   disabled with `results-next-reason` explaining why.
8. Performance: during a full Normal 5-lap, 6-car race observe smooth 60 FPS-class motion and
   responsiveness at 1280×720 and a larger window. On the `?e2e=1` build,
   `await window.__racingGame.test.getPerfSample(300)` should report roughly 60 FPS average on
   suitable desktop hardware (no long frame spikes; exact numbers are hardware-dependent).

### 4.4 Nitro and damage (Story 6; SC-009, SC-010)

1. During a race press and hold Space: acceleration and top speed increase, the nitro bar
   drains, boost visuals appear behind the car, and the boost audio plays. Release: boost stops.
   Hold until empty: boosting stops, Space has no effect while empty, and after the recharge
   delay the meter refills to capacity. Space does nothing during countdown or Pause.
2. Upgrade Nitro and Boost Capacity separately in the garage (after earning coins) and compare
   subsequent races: Nitro increases the meter's energy capacity and therefore boost duration
   (+15% per level), while Boost Capacity increases boost power/strength (+5% per level applied
   to the excess over 1.0 of both boost multipliers). Each upgrade affects only its own
   statistic per config formulas.
3. Collide at speed with a barrier, obstacle and car: every impact increases the `DMG`
   percentage (a bump at or below 60 u/s deals the minimum 1%; faster impacts scale upward, up
   to 25% per event), the HUD state color changes at 25/50/75 using the rounded percentage, and
   the car shows minor/heavy/critical damage visuals. Collisions during the 0.35 s cooldown do
   not repeatedly damage; damage never exceeds 100% and the car remains drivable at 100%.
4. At 100% damage, confirm speed/acceleration/handling penalties are noticeable but the car
   can still finish. Finish a scored race: persisted damage appears in Garage and survives
   reload. Repair it (see §4.6) and confirm the cost is deducted and visuals/HUD return clean.

### 4.5 Time Trial and records (Story 3; FR-025, SC-004, SC-006)

1. Start Time Trial on Industrial Circuit (`main-time-trial` → `track-start`). Verify solo car
   (no AI), 3 laps, HUD timer with current-lap, best-so-far and last-lap lines, and no
   difficulty controls.
2. Complete all 3 laps. Results list each lap, best lap, and a new track record notice on the
   first valid run. Rewards on a fresh profile: 50 coins + 35 XP for first completion on the
   track, 15 XP for run completion, and 25 coins + 10 XP for each qualifying personal-best lap
   (with no stored record on that track, the first lap qualifies and each later lap faster than
   the best qualifying lap so far qualifies again). Total matches the Results breakdown.
3. Confirm on Track Selection that Industrial Circuit now shows the record; reload and confirm
   it persists and Profile shows the same best lap.
4. Repeat Time Trial on Industrial Circuit without beating the stored record: no first-
   completion or best-lap rewards (`results-coins-total` = 0), 15 XP run-completion XP only.
   Then beat the stored record on lap 1 (and again with a faster lap 2 if possible): only laps
   faster than the effective record pay 25 coins + 10 XP each.
5. A run abandoned via Pause → Return to Menu or unfinished on refresh grants no first/best/
   completion reward.

### 4.6 Garage, vehicles, upgrades and repair (Stories 5, 7; SC-006–SC-008, SC-010)

1. Open Garage from a fresh profile. Rookie GT (`starter-gt`) is owned and selected with clean
   damage and stock stats. Other vehicles show `800 coins` (Drift Fox), `1500 coins` (Vortex X),
   `Unlocks at Level 3` (Titan GT), `3200 coins` (Phantom RS). Focus a locked coin vehicle and
   click Buy with 0 coins: a clear refusal appears in `garage-message` plus toast; coins stay 0
   and the vehicle stays locked. Zero-damage repair is disabled with a visible reason.
2. Earn at least 800 coins through races and Time Trial rewards (for example, a Normal 5-lap
   win pays 130 coins plus any level-up rewards), then purchase Drift Fox (800) in Garage or
   Vehicle Selection: exact cost deducted once, transaction recorded,
   it becomes owned but is not auto-selected. Use `garage-select-drifter` /
   `vehicle-select-drifter` to select it; verify selected badges update and the next race uses
   Drift Fox. Reload: ownership and selection persist.
3. Upgrade Rookie GT or Drift Fox through each of the six categories (`engine`, `tires`,
   `handling`, `brakes`, `nitro`, `boost` — labels Engine, Tires, Handling, Brakes, Nitro and
   Boost Capacity). Before each purchase verify current and next-level stats and cost; after
   purchase coins drop by exactly the cost, the level increments 0→1→…→4, and the affected
   display stat increases per config formulas. At level 4 the buy button is disabled with
   "Max level reached". With insufficient coins the enabled button refuses and changes nothing.
4. Verify upgrades measurably change driving: Engine raises top speed/acceleration, Tires
   increases grip (less lateral slide), Handling turns faster, Brakes stops shorter, Nitro
   increases nitro capacity/boost duration, and Boost Capacity increases boost power/strength.
   Upgrades are stored per vehicle.
5. Damage a car by racing (e.g., finish with 30% damage). It remains damaged after reload; the
   garage preview shows damage overlay and `garage-damage-value` shows state and rounded
   percentage; `garage-repair-cost` shows `ceil(damage)×2` coins. Repair with sufficient
   coins: exact cost deducted once, damage becomes 0, preview becomes clean, saved. Attempt a
   repair with insufficient coins: refused, balance and damage unchanged.
6. Profile (`main-profile`) shows level, current XP, XP to next level, total races, total wins,
   total coins and best laps matching saved data. Level thresholds are cumulative 100, 250,
   450, 700, 1000, 1350, 1750, 2200 for levels 2–9; each level-up shows a notification/toast
   and pays 50 coins once (`level:<n>`). Reaching Level 2 unlocks City Circuit; Level 3 grants
   Titan GT; Level 4 unlocks Desert Speedway; Level 6 Night Circuit; Level 8 Technical Raceway.
   The level-up toast/Results row and newly unlocked track/vehicle are visible.
7. Starting balance always equals total awards minus total spends; reopening Results or
   retrying never duplicates an award; purchase/upgrade/repair refIds never appear in
   `claimedRewards`.

### 4.7 Championship and Standings (Story 4; FR-026, FR-027, FR-050)

1. From Main Menu or Mode Selection start Nova Championship on Normal. Championship runs 3
   events × 5 laps: Industrial Circuit, City Circuit, Desert Speedway. Confirm City Circuit and
   Desert Speedway are playable for their events even when locked for free play (fresh profile).
2. After event 1, Results shows the event classification and `View Standings`; Next Race starts
   event 2. Standings (overlay from Results, Pause, Main Menu, Mode Selection) shows six
   competitors sorted by points desc, wins desc, best finish asc, config order; points are
   10/8/6/5/4/3 by position; event rows show Completed / Next / Upcoming. Standings are
   available from Main Menu only when a run is active or completed.
3. Pause during a championship race: Pause Menu includes Standings; opening Settings/Standings
   keeps the race frozen; Escape closes overlay, then resumes/stays paused appropriately.
4. Reload mid-championship: Main Menu shows Standings entry; Mode Selection shows
   "Resume Championship — Round X/3: {track}" and `Resume Championship` starts the next event
   with the same points and difficulty. Active run has no final rewards yet.
5. Retry on a scored championship event's Results starts an **unscored** practice retry: notice
   `results-unscored-notice` appears, coins/XP are 0, standings and `currentEventIndex` do not
   change, and after that retry Retry remains unscored. Restart from Pause during the official
   attempt keeps it scored; during an unscored retry it stays unscored.
6. Start New Championship while one is active: confirmation appears with exact forfeit
   wording; Cancel changes nothing; Confirm discards the old run without final rewards and
   starts event 1 with a new `runId`. Starting when only a completed run exists needs no
   confirmation and clears `lastCompleted`.
7. Complete all 3 events. On the final event, Next Race is labelled `Final Standings` and opens
   `CHAMPIONSHIP_RESULTS` final mode: champion, player's final position, per-event positions,
   total points, championship rewards (500/300/200/120/80/60 coins and 150/100/75/50/40/30 XP
   by final position) marked claimed, and unlocks. Final rewards appear in the final event's
   Results coin/XP breakdown and are granted once. `Start New Championship` and
   `Return to Menu` both work. Reopening Standings later shows the completed run.

### 4.8 Audio, Settings and Reset (Stories 9, 10; SC-011, SC-013)

1. Load a fresh page and do not click or press anything: silence. Click or press any key:
   audio unlocks and menu music starts (if not muted in saved settings). Web Audio graph:
   music/SFX category gain → master gain → destination; no AudioContext is created before
   unlock.
2. Open Settings from Main Menu. Adjust master, music and SFX sliders and record percentages:
   music-only changes affect music only, SFX-only changes affect SFX only, master scales both.
   Toggle Music off: music is silent while SFX (collision, nitro, countdown) still plays;
   toggle SFX off: effects silent while music continues. Toggling back restores each without
   resetting the other. Values persist after reload; defaults are 80% / 70% / 80% and both on.
3. Enter Circuit, Time Trial and Championship races and verify distinct music contexts (`menu`,
   `racing`, `championship`), countdown ticks/GO, engine/acceleration/braking sounds, collision,
   nitro, and race completion sounds (completion jingle only on Results, not on abandonment).
   Pause holds/freezes race audio appropriately; opening Settings from Pause leaves race frozen.
4. Reload persistence audit: before reload have coins, XP/level, owned/selected vehicles,
   upgrades, vehicle damage, unlocked tracks, championship progress, best laps, total races/wins,
   transactions, claimed rewards and changed audio settings. After reload confirm every value
   matches exactly on Main Menu, Profile, Garage, Track Selection (including best-lap records),
   Standings and Settings.
5. Recovery: in DevTools set `localStorage['top-down-racing.save'] = '{bad'` (and separately
   `'[]'`, `'{"version":99}'`, or partially invalid fields such as negative coins, invalid
   IDs, level mismatch, both championship runs non-null). Reload: no crash, safe defaults or
   recovered valid values, console warnings only. Simulate unwritable storage (override
   `Storage.prototype.setItem` to throw): purchases/saves report a non-blocking warning and the
   session stays playable.
6. Reset Progress: Settings → Reset Progress opens confirmation. Cancel twice (button and
   Escape): every value and overlay unchanged. Confirm: fresh profile (0 coins, 0 XP, level 1,
   starter car, Industrial Circuit unlocked, default settings, no records/championship/
   transactions/claimedRewards), Main Menu opens, toast confirms reset; reload confirms reset
   persisted.

## 5. Automated Test Map

Run `npm test` before every browser run; both suites must pass for Definition of Done.

### 5.1 Vitest (Node, no DOM/Canvas/AudioContext globals)

| Path | Coverage |
|------|----------|
| `tests/core/core.test.js` | Frozen 11-state enum, allowed/forbidden transition table, `EventBus` subscribe/unsubscribe/emit, `GameLoop` fixed step/clamp/step cap and deterministic `frame(nowMs)`. |
| `tests/systems/configIntegrity.test.js` | Unique IDs, valid cross-references, deep-frozen config, all tracks build valid geometry with gates/grid/waypoints/barriers, schema-shaped fresh save. |
| `tests/systems/saveManager.test.js` | Default save, normalization for every invalid/missing field, unknown IDs, derived level/unlocks, championship invariants, transaction cap 200, claimedRewards, load pipeline, reset, save failure, migrations. |
| `tests/systems/economyManager.test.js` | All reward calculators (difficulty rounding, laps, wins, Time Trial first/best/completion, championship, repair), refId idempotency, spend validation, transaction ledger, balance never negative. |
| `tests/systems/progressionManager.test.js` | XP threshold formula and cumulative values, multi-level awards, `level:<n>` coin rewards, unlock grants, stats counters, idempotency, no wins for Time Trial. |
| `tests/systems/garageManager.test.js` | Ownership, purchase validation, selection, repair cost/refusal, level unlock, damage persistence. |
| `tests/systems/upgradeManager.test.js` | Effective/display stat formulas for all six categories (`engine`, `tires`, `handling`, `brakes`, `nitro`, `boost`) and damage, distinct Nitro capacity vs Boost Capacity power effects, previews, purchase validation at max/insufficient, per-vehicle storage, measurable stat improvements. |
| `tests/physics/vehiclePhysics.test.js`, `physicsEngine.test.js` | Acceleration, taper, braking, reverse, rolling resistance, steering smoothing, speed-dependent turning, drift/grip, nitro multipliers, determinism. |
| `tests/physics/collisionSystem.test.js` | Wall/obstacle push-out, restitution/friction, car-car impulse/separation, no tunneling at 1/120 s, collision event impact speed. |
| `tests/systems/nitroSystem.test.js`, `damageSystem.test.js` | Drain/recharge/delay/freeze/empty rules, upgrade capacity/power; damage thresholds/cooldown/caps/penalties/never immobilizes, state thresholds. |
| `tests/racing/checkpointManager.test.js`, `lapManager.test.js`, `positionManager.test.js`, `countdownManager.test.js` | In-order forward gates only, skipped/backward/out-of-order/reverse crossings rejected, lap timing/finish freeze, progress ranking formula, countdown/freeze/timer-at-GO. |
| `tests/racing/ai.test.js` | Waypoint route, look-ahead, corner speed, avoidance, recovery/reset behavior, difficulty parameter ordering, no nitro, autopilot controls. |
| `tests/racing/raceManager.test.js` | Full pipeline order, 6-car 5-lap completion, atomic settlement once, unscored retry no-op, freezes in countdown/pause, Next Race computation, finish order/ties. |
| `tests/racing/timeTrialManager.test.js`, `championshipManager.test.js` | Run-start baseline qualification, lap-by-lap PB flags, first completion; championship start/forfeit/resume, points, classification, derived standings sort, conclusion/final rewards once, replay/idempotency. |
| `tests/systems/audioManager.test.js` | Mock AudioContext: no creation before unlock; graph routing; per-bus volume/toggles; music context/pending start; SFX triggers; no per-frame node churn. |

Pure helpers are exported for direct testing; `SaveManager`, `AudioManager`, `AIController`
and `RaceManager` accept injected storage/clock/id/RNG/AudioContext/clock dependencies.

### 5.2 Playwright (Chromium, real Vite server, `?e2e=1` + overrides)

Use real keyboard/mouse interactions for menus, driving, garage and persistence. Use
`test.setPlayerAutopilot(true)` only when a scenario needs a long deterministic drive; never
mock game systems in browser tests. Expected spec groups:

| Spec | Scenarios |
|------|-----------|
| `navigation-and-screens.spec.js` | Fresh boot, all 11 screens/overlays reachable and functional, zero inert controls, locked track blocking, resize 1280×720–2560×1440, Escape precedence, focus/inert, confirm dialogs. |
| `driving-and-circuit.spec.js` | SC-001 timed launch-to-first-movement under 30 s from a fresh profile, default 6-car/5-lap grid & countdown freeze, real keyboard controls (accelerate/brake/reverse/steer/simultaneous/nitro/blur), collisions & boundaries, HUD positions, checkpoint-valid lap/finish, Results data, Retry/Next Race/Menu, Easy/Normal/Hard AI finishing, Pause/Restart/abandon. |
| `nitro-damage.spec.js` | Meter drain/recharge/freeze/empty, boost effect/audio, damage on collisions, HUD state/visual changes, max damage drivable, persisted damage, repair cost/refusal/restore. |
| `time-trial.spec.js` | Solo 3-lap run, lap timer/history/best, records, first-completion/PB/completion rewards once, persistence, abandoned run no rewards. |
| `championship.spec.js` | 3 events via shortened overrides + full-flow check, points/standings, resume after reload, active-run forfeit confirm/cancel, unscored retry, final standings/rewards/unlocks once, playable locked event tracks. |
| `garage-and-progression.spec.js` | Fresh garage, locked requirements, purchases & refusals, selection persistence, upgrades 0→4 each category, next-level previews, level-up rewards/unlocks, profile totals/best laps, Next Race unlocking. |
| `persistence-and-settings.spec.js` | Full progress & settings round-trip reload, corrupt/partial/unknown-version recovery, unwritable storage warning, reset cancel/confirm, audio locked-until-gesture, bus volume/toggles independence. |
| `performance.spec.js` | `getPerfSample` during 5-lap 6-car run, resize handling, no page errors, long-run memory/RAF responsiveness sanity. |

Playwright tests reload within a test to verify persistence and may seed corrupt or partial
saves directly into `localStorage['top-down-racing.save']` only in recovery tests. Application
code never reads or writes LocalStorage outside `SaveManager`.

## 6. Release / Definition-of-Done Checklist

- [ ] `npm test` passes all Vitest suites.
- [ ] `npm run test:e2e` passes all Playwright specs on Chromium.
- [ ] `npm run build` succeeds; `npm run preview` serves a fully playable game offline with no
      failed network requests for app assets and no runtime dependency on a backend.
- [ ] Manual scenarios in §4 pass from a fresh profile through the full loop (SC-015).
- [ ] Every Definition of Done item in `.specify/memory/constitution.md` is verified and all
      FR-001–FR-057 / SC-001–SC-015 are traceable to tests or manual validation.
- [ ] SC-001 launch-to-first-movement is verified under 30 seconds by the timed browser test and
      the manual stopwatch check in §4.1.
- [ ] All six upgrade categories (Engine, Tires, Handling, Brakes, Nitro, Boost Capacity) are
      verified with distinct Nitro capacity and Boost Capacity power effects.

## 7. Troubleshooting

| Symptom | Cause / fix |
|---------|-------------|
| `Executable doesn't exist ... chromium` from Playwright | Run `npx playwright install chromium`. |
| No music or sound at startup | Expected: audio unlocks only after the first click/keypress. Click the page; check Settings toggles/volumes. |
| Tests hang on a countdown or 5-lap race | Confirm URL has `?e2e=1` and `addInitScript` sets `__RACE_TEST_OVERRIDES__` before navigation; Playwright config must launch with `?e2e=1` or navigate with it. |
| Config overrides appear ignored | Missing `?e2e=1`, override key outside the whitelist, or value outside the allowed range. |
| Save does not persist | Browser privacy mode/unwritable LocalStorage; the game must keep running with an in-memory save and show a non-blocking save-failure toast. For manual fresh-profile tests remove `top-down-racing.save`. |
| Build works only at server root | Ensure `vite.config.js` sets `base: './'` and load via `npm run preview`/static server, not `file://` (ES modules require HTTP). |
| Port already in use | Vite picks the next port or run `npm run dev -- --port 5174`; Playwright uses its own configured port. |
| Headless FPS numbers look low | Headless software rendering is slower than desktop GPU; use headed Chromium or a real browser for performance acceptance and compare against the 60 FPS target on suitable hardware. |
