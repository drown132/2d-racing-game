# Contract: User Interface, Screens and Navigation

**Feature**: `specs/001-top-down-racing-game` | **Version**: 1.0.0 | **Date**: 2026-12-16

This contract defines all eleven screens, their required content and controls, the
`data-testid` hooks used by browser tests, overlay and confirmation behaviour, and the
navigation flows. Game rules and balance values come from
[config-contract.md](./config-contract.md) and [data-model.md](../data-model.md); this file
governs presentation and navigation only.

## 1. Screen Inventory (11 Screens)

| # | Spec screen | Module | Presentation | Base `GameState` |
|---|-------------|--------|--------------|------------------|
| 1 | Main Menu | `ui/MainMenu.js` | Full DOM screen | `MAIN_MENU` |
| 2 | Mode Selection | `ui/ModeSelection.js` | Full DOM screen | `MODE_SELECTION` |
| 3 | Track Selection | `ui/TrackSelection.js` | Full DOM screen | `TRACK_SELECTION` |
| 4 | Vehicle Selection | `ui/VehicleSelection.js` | Full DOM screen | `CAR_SELECTION` |
| 5 | Garage | `ui/GarageUI.js` | Full DOM screen | `GARAGE` |
| 6 | Racing Screen (Canvas + HUD) | `core/Renderer.js`, `ui/RaceHUD.js` | Canvas `#game-canvas` in `#game-view` + Canvas HUD layer 9 | `COUNTDOWN`, `RACING` |
| 7 | Pause Menu | `ui/PauseMenu.js` | DOM overlay over dimmed Canvas | overlay shown in `PAUSED` |
| 8 | Race Results | `ui/ResultsScreen.js` | Full DOM screen over dimmed Canvas | `RESULTS` |
| 9 | Championship Standings | `ui/ChampionshipStandings.js` | Overlay view from menus/pause/results, and full-screen screen | overlay view, or `CHAMPIONSHIP_RESULTS` |
| 10 | Player Profile | `ui/PlayerProfile.js` | Overlay view | overlay view |
| 11 | Settings | `ui/SettingsMenu.js` | Overlay view | overlay view |

- The base states are exactly the eleven values in `GameState` (`LOADING` has no screen; it
  shows a minimal loading indicator). `GameEngine.changeState` enforces transitions from
  module-contracts §3; only one base state is active at a time.
- **Overlay views** (`PLAYER_PROFILE`, `SETTINGS`, `CHAMPIONSHIP_STANDINGS`) sit above the
  active base state and never replace it. At most one overlay is open at a time. Opening an
  overlay does not change the base state; while an overlay is open over `PAUSED` the race stays
  paused. The base screen remains mounted but is `inert`/`aria-hidden="true"` beneath the
  overlay scrim and cannot be clicked.
- `CHAMPIONSHIP_RESULTS` is the base state for the final Championship Standings screen after a
  championship concludes; the same module renders overlay-mode and final-mode content.
- A reusable **Confirm Dialog** (`confirm-dialog`) and **Toast** layer (`toasts`) are owned by
  `UIManager` and render above every screen/overlay.

## 2. Global UI Rules

1. **Every visible control is functional.** Buttons are native `<button>` elements with
   accessible names; there are no decorative buttons, dead links, or placeholder actions.
2. **Test hooks.** Every interactive control and key display listed in §5–§15 carries the
   specified `data-testid`. Numeric display elements carry the raw value in `data-value`
   (coins, amounts, levels, percentages) or `data-ms` (times in milliseconds); visible text may
   be formatted for readability.
3. **Disabled vs. refusal.**
   - *Structural impossibility* disables the button and a visible reason is rendered next to
     it: locked track start, upgrading/repairing an unowned vehicle, max-level upgrade,
     zero-damage repair, unavailable "Next Race".
   - *Economic validation* (insufficient coins for a vehicle purchase, upgrade or repair) keeps
     the structurally possible button enabled so clicking it runs `GarageManager` /
     `UpgradeManager` validation and displays a refusal message inline (`garage-message` /
     `vehicle-message`) plus a non-blocking toast. The refusal states the shortfall
     ("Not enough coins — need {N} more.") and never changes coins or ownership. Costs and the
     current coin balance are always visible next to the action; while the balance is below
     the displayed cost, the screen also shows a visible shortfall hint ("Need {N} more
     coins") next to the button so the reason is clear even before clicking.
4. **Coins display.** The current coin balance is visible on every screen where coins can be
   earned or spent: Main Menu (`main-coins`), Mode Selection (`mode-coins`), Track Selection
   (`track-coins`), Vehicle Selection (`vehicle-coins`), Garage (`garage-coins`), Results
   (`results-coins-total` and `results-coins-balance`), Championship Results
   (`standings-coins`), and the HUD (`COINS {coins}` secondary line at top-right). Profile
     shows total coins as `profile-coins`.
5. **Refresh.** Screens refresh from saved state on every `onShow` and subscribe to
   `coins:changed`, `xp:changed`, `levelup`, `vehicle:selected`, `vehicle:purchased`,
   `vehicle:repaired`, `upgrade:purchased`, and `championship:updated` while visible.
6. **Confirm dialog** (`confirm-dialog`, `role="alertdialog"`, `aria-modal="true"`):
   `confirm-title`, `confirm-message`, `confirm-ok` (primary action label supplied by caller),
   `confirm-cancel`. It traps focus, defaults focus to Cancel, and Escape cancels. Confirmations
   are used only for destructive actions: Reset Progress, starting a new championship while
   one is active, and abandoning an unfinished race from Pause.
7. **Escape precedence** (`GameEngine.handleEscape`): open confirm → cancel it; else open
   overlay → close it; else base state `COUNTDOWN`/`RACING` → pause; else base state `PAUSED`
   → resume (only when no overlay/confirm is open); otherwise no-op. Escape never closes a
   non-race menu or leaves Results.
8. **Focus and keyboard.** Entering `COUNTDOWN`/`RACING` blurs any focused DOM control so
   Space/Arrows drive the car instead of re-triggering a button. Opening an overlay/confirm
   moves focus to its first meaningful control; closing restores focus to the opener when it
   still exists. Menus and overlays are operable by Tab/Shift+Tab/Enter/Space.
9. **Toasts** (`toasts`, `role="status"`, `aria-live="polite"`): each toast is
   `[data-testid="toast"]` with `data-kind` (`info` | `success` | `error` | `levelup`), text, and
   auto-dismisses after about 4 seconds without blocking clicks. Toasts accompany purchase,
   upgrade, repair, level-up, unlock, refusal, reset and save-failure messages.
10. **Formatting.** Lap/total/best times in DOM screens use `M:SS.mmm` (e.g., `1:02.480`);
    HUD timers use `MM:SS.cs`. Ordinals are `1st`, `2nd`, `3rd`, `4th`, ...; Time Trial position
    displays `Solo`. Statistic values use `UpgradeManager.getDisplayStats` (config §4.2).
11. **Stable layout.** All screens work at desktop window sizes from 1280×720 to 2560×1440
    without horizontal scrolling or clipped primary controls. No runtime network requests are
    made for fonts, images, styles or scripts; fonts use local/system stacks with tabular
    numerals for timers. Styling uses the dark industrial theme (charcoal panels, off-white
    text, racing red/amber accents) with clear focus outlines and readable contrast.

## 3. Overlay Access Matrix

| Base state | Allowed overlays | Opened by | Close returns to |
|------------|------------------|-----------|------------------|
| `MAIN_MENU` | `PLAYER_PROFILE`, `SETTINGS`, `CHAMPIONSHIP_STANDINGS` (only if a championship is active or completed) | `main-profile`, `main-settings`, `main-standings` | `MAIN_MENU` |
| `MODE_SELECTION` | `CHAMPIONSHIP_STANDINGS` (only if active/completed run exists) | `mode-championship-standings` | `MODE_SELECTION` |
| `TRACK_SELECTION`, `CAR_SELECTION`, `GARAGE` | none | — | — |
| `COUNTDOWN`, `RACING` | none (Escape pauses) | — | — |
| `PAUSED` | `SETTINGS`, `CHAMPIONSHIP_STANDINGS` (Standings only when the paused race mode is `championship`) | `pause-settings`, `pause-standings` | `PAUSED` |
| `RESULTS` | `CHAMPIONSHIP_STANDINGS` (only when `result.mode === 'championship'`) | `results-standings` | `RESULTS` |
| `CHAMPIONSHIP_RESULTS` | none | — | — |

Overlay roots use the same `screen-*` testid as listed in the screen sections (for example
`screen-profile`, `screen-settings`, `screen-standings`). `standings-back` appears in overlay
mode only.

## 4. Navigation Flows (Summary)

- **Circuit Racing**: Main Menu `main-play`/`main-track-selection` → Mode Selection (difficulty)
  → Track Selection (`mode=circuit`) → `track-start` → `COUNTDOWN` → `RACING` → `RESULTS` →
  Retry / Next Race / Return to Menu.
- **Time Trial**: Main Menu `main-time-trial` (direct to Track Selection, `mode=time-trial`) or
  Play → Mode Selection → `mode-time-trial-select` → Track Selection → `track-start` →
  `COUNTDOWN` → `RACING` → `RESULTS` → Retry / Next Race / Return to Menu.
- **Championship**: Main Menu `main-championship` or Play → Mode Selection (difficulty) →
  `mode-championship-start` (confirm if active run exists) or `mode-championship-resume` →
  `COUNTDOWN`/`RACING`/`RESULTS` per event → `results-next-race` ("Next Race", or "Final
  Standings" on the final event) → after final event `CHAMPIONSHIP_RESULTS` (Standings final
  mode) → `standings-new-championship` or `standings-menu`.
- **Pause**: Escape in `COUNTDOWN`/`RACING` → `PAUSED` (Pause Menu) → Resume / Restart /
  Settings / Standings (championship only) / Return to Menu (confirm abandon).
- **Overlays**: opened from the access matrix; closed by `*-back`, Escape, or completing a
  confirmed reset (which returns to Main Menu).

## 5. Main Menu (`screen-main-menu`)

**Shown in** `MAIN_MENU`. **Data**: `save.player`, `save.championship`, records summary.

| Test ID | Element / action |
|---------|------------------|
| `main-title` | Game logo/title: "TOP-DOWN RACING" with subtitle "Circuit Championship". |
| `main-play` | Button "Play" → `openModeSelection({ focus: null })` → `MODE_SELECTION`. |
| `main-garage` | Button "Garage" → `GARAGE`. |
| `main-car-selection` | Button "Car Selection" → `CAR_SELECTION`. |
| `main-championship` | Button "Championship" → `openModeSelection({ focus: 'championship' })` (`MODE_SELECTION` with the championship card highlighted/focused). |
| `main-time-trial` | Button "Time Trial" → `TRACK_SELECTION` with `mode: 'time-trial'`, `backState: 'MAIN_MENU'`. |
| `main-track-selection` | Button "Track Selection" → `TRACK_SELECTION` with `mode: 'circuit'`, `backState: 'MAIN_MENU'`, difficulty = `save.settings.difficulty`. |
| `main-profile` | Profile summary button showing Level, XP and coins; opens `PLAYER_PROFILE` overlay. Contains the three readouts below. |
| `main-level` | Text "Level {level}" (`data-value` = level). |
| `main-xp` | Text "{xp} XP · next level at {nextLevelXp} XP" (`data-value` = xp, `data-next` = nextLevelXp). |
| `main-coins` | Coin balance "Coins: {coins}" (`data-value` = coins). |
| `main-standings` | Button "Championship Standings" visible only when `championship.active` or `championship.lastCompleted` exists; opens `CHAMPIONSHIP_STANDINGS` overlay. |
| `main-settings` | Button "Settings" → `SETTINGS` overlay. |

No inert or unlabeled controls; the logo is not a button.

## 6. Mode Selection (`screen-mode-selection`)

**Shown in** `MODE_SELECTION`. **Title**: "Select Mode". **Coins**: `mode-coins`.

| Test ID | Element / action |
|---------|------------------|
| `mode-difficulty-easy`, `mode-difficulty-normal`, `mode-difficulty-hard` | Difficulty toggle buttons in an "AI Difficulty" group; the active one has `aria-pressed="true"` and text "Easy"/"Normal"/"Hard". Initial value = `save.settings.difficulty`. Clicking updates `settings.difficulty`, saves, and refreshes. Applies to Circuit Racing and Championship; helper text notes Time Trial is solo and unaffected by difficulty. |
| `mode-circuit-card` | Circuit Racing card: "Circuit Racing — {gameplay.race.laps} laps against {gameplay.race.aiCount} AI rivals on an unlocked track" (defaults: 5 laps, 5 AI rivals). |
| `mode-circuit-select` | Button "Select Track" → `openTrackSelection({ mode: 'circuit', backState: 'MODE_SELECTION' })`. |
| `mode-time-trial-card` | Time Trial card: "Time Trial — {gameplay.timeTrial.laps} solo timed laps; set track records and earn rewards" (default: 3 laps). |
| `mode-time-trial-select` | Button "Select Track" → `openTrackSelection({ mode: 'time-trial', backState: 'MODE_SELECTION' })`. |
| `mode-championship-card` | Championship card: "Championship — {economy.championship.name}: {economy.championship.events.length} events, points standings, championship rewards" (defaults: Nova Championship, 3 events). |
| `mode-championship-summary` | Status line: no run → "No active championship"; active → "Round {currentEventIndex + 1} of {n} — next: {trackName}"; completed only → "Completed — Final position: {ordinal}". |
| `mode-championship-resume` | Visible only when an active run exists; label "Resume Championship — Round {currentEventIndex + 1}/{n}: {trackName}" → `engine.resumeChampionship()` starts that event (→ `COUNTDOWN`). |
| `mode-championship-start` | Label "Start Championship" when no active run, "New Championship" when an active run exists. No active → `engine.startChampionship({ difficulty: settings.difficulty })` (→ `COUNTDOWN` event 1). Active → opens confirm dialog "Restart Championship?" / "Starting a new championship will forfeit your current progress (Round X of Y). This cannot be undone." with `confirm-ok` "Start New" and `confirm-cancel` "Cancel"; confirming calls `engine.startChampionship({ difficulty, confirmForfeit: true })`, cancelling changes nothing. Starting when only a completed run exists requires no confirmation and clears the completed record. |
| `mode-championship-standings` | Visible when active or completed run exists; button "View Standings" → `CHAMPIONSHIP_STANDINGS` overlay. |
| `mode-back` | Button "Back" → `MAIN_MENU`. |
| `mode-coins` | Current coin balance (`data-value`). |

## 7. Track Selection (`screen-track-selection`)

**Shown in** `TRACK_SELECTION`. **Title**: "Select Track — Circuit Racing" or "Select Track —
Time Trial". **Coins**: `track-coins`. Shows all five tracks in fixed order: Industrial
Circuit, City Circuit, Desert Speedway, Night Circuit, Technical Raceway.

| Test ID | Element / action |
|---------|------------------|
| `track-difficulty-easy/normal/hard` | Present only when `mode === 'circuit'`; difficulty toggles synced with and persisting to `settings.difficulty`. Absent in Time Trial, where `track-mode-note` states "Solo timed run — difficulty does not apply". |
| `track-card-<trackId>` | Selectable card (button-like, single selection, `aria-pressed`); clicking selects it even when locked so its details/requirement are shown. Default selection on open: previously highlighted track if still valid, otherwise Industrial Circuit. |
| `track-preview-<trackId>` | Preview image/canvas rendered from that track's built geometry (non-empty, accessible name "{Track name} preview"). |
| `track-name-<trackId>` | Track name. |
| `track-difficulty-<trackId>` | "Difficulty {1–5}/5" (`data-value` = difficulty). |
| `track-best-<trackId>` | Best lap time formatted `M:SS.mmm` with `data-ms`, or "No record yet" when absent. |
| `track-lock-<trackId>` | Present when the track is locked: "Locked — reach Level {unlockLevel}". Unlocked tracks instead show `track-unlocked-<trackId>` "Unlocked". |
| `track-start` | Primary button, label "Start Race" (circuit) or "Start Time Trial" (time-trial). Enabled only when the selected track is unlocked; clicking calls `engine.startCircuitRace({ trackId, difficulty })` or `engine.startTimeTrial({ trackId })` → `COUNTDOWN`. |
| `track-start-reason` | Visible when `track-start` is disabled: "Locked — reach Level {unlockLevel} to unlock {Track name}". |
| `track-back` | Button "Back" → returns to `trackSelectionBackState` (`MODE_SELECTION` or `MAIN_MENU`); no selection is saved. |

Locked tracks can never start a Circuit or Time Trial session. All five tracks are always
listed (no hidden/locked-away cards).

## 8. Vehicle Selection (`screen-vehicle-selection`)

**Shown in** `CAR_SELECTION`. **Title**: "Vehicle Selection". **Coins**: `vehicle-coins`.
Lists all five vehicles (`starter-gt`, `drifter`, `vortex`, `titan`, `phantom`) with preview
and display statistics for each vehicle's current upgrades/damage (unowned vehicles use stock
stats). `vehicle-current-selected` shows the selected vehicle's name.

| Test ID | Element / action |
|---------|------------------|
| `vehicle-card-<vehicleId>` | Vehicle card/container; `data-selected="true"` on the selected vehicle. |
| `vehicle-preview-<vehicleId>` | Vehicle preview (top-down sprite). |
| `vehicle-name-<vehicleId>` | Vehicle name. |
| `vehicle-stat-speed-<vehicleId>`, `vehicle-stat-accel-<vehicleId>`, `vehicle-stat-handling-<vehicleId>`, `vehicle-stat-braking-<vehicleId>`, `vehicle-stat-nitro-<vehicleId>` | Display statistic values (`data-value`), labels Top Speed, Acceleration, Handling, Braking, Nitro (seconds of boost). |
| Owned, not selected | Button `vehicle-select-<vehicleId>` "Select" → `GarageManager.selectVehicle(id)` (saves, emits, UI refreshes; card becomes selected). |
| Selected | Badge `vehicle-selected-<vehicleId>` "Selected" (not a button). |
| Locked coin vehicle | Button `vehicle-buy-<vehicleId>` "Buy — {cost} coins" and text `vehicle-lock-<vehicleId>` "Locked — {cost} coins". Clicking validates funds: success purchases (cost deducted once, becomes owned, "Select" appears, not auto-selected) with toast; insufficient funds shows `vehicle-message` + toast and changes nothing. |
| Locked level vehicle | No buy button; text `vehicle-lock-<vehicleId>` "Unlocks at Level {n}". It becomes owned automatically once the level is reached (level-up or load normalization). |
| `vehicle-message` | Inline feedback region (purchase refusals/success messages; may be empty). |
| `vehicle-back` | Button "Back" → `MAIN_MENU`. |
| `vehicle-coins` | Current coin balance (`data-value`). |

## 9. Garage (`screen-garage`)

**Shown in** `GARAGE`. **Title**: "Garage". **Coins**: `garage-coins`. Two regions: a roster of
all five vehicles and a detail panel for the **focused** vehicle (initially the selected
vehicle). Focusing a card with `garage-car-<vehicleId>` does not change the selected car or
spend coins; it updates the detail panel. Owned vehicles can be focused, selected, upgraded and
repaired; locked vehicles can be focused, viewed and (for coin unlocks) purchased.

| Test ID | Element / action |
|---------|------------------|
| `garage-car-<vehicleId>` | Roster button for each vehicle (shows preview, name, `garage-owner-<vehicleId>` badge, and upgrade summary); clicking sets focus (`data-focused="true"` on the focused card). |
| `garage-owner-<vehicleId>` | Badge text: "Selected", "Owned", "Locked — {cost} coins", or "Unlocks at Level {n}". |
| `garage-preview` | Large preview of the focused vehicle; visually reflects damage state (scorch/overlay at minor/heavy/critical) and restores clean look at 0. |
| `garage-vehicle-name`, `garage-vehicle-desc` | Focused vehicle name and description. |
| `garage-selected-badge` | Present when the focused vehicle is the selected car: "Selected Vehicle". |
| `garage-select-<vehicleId>` | Present when the focused vehicle is owned and not selected: button "Select Vehicle" → `selectVehicle` (saves, selected badge/owner badges refresh). |
| `garage-buy-<vehicleId>` | Present when the focused vehicle is a locked coin vehicle: button "Buy — {cost} coins" with the same validation/refusal rules as Vehicle Selection; on success it becomes owned, stays focused, and `garage-select-<vehicleId>` appears. |
| `garage-lock-<vehicleId>` | Present for a locked level vehicle: "Unlocks at Level {n} — current Level {m}". |
| `garage-stat-speed`, `garage-stat-accel`, `garage-stat-handling`, `garage-stat-braking`, `garage-stat-nitro` | Current display statistics for the focused vehicle (`data-value`); `garage-bar-speed/accel/handling/braking/nitro` bars reflect the 0–1 fill values from config §4.2. |
| `garage-damage-value` | "{rounded damage}% — {state}" (e.g., "34% — Minor"; `data-value` = rounded damage, `data-state` = clean/minor/heavy/critical). |
| `garage-repair-cost` | "Repair cost: {cost} coins" (`data-value` = cost) when repairable; "No repairs needed" at 0 damage; "Own this vehicle to repair" when unowned. |
| `garage-repair` | Button "Repair". Disabled with visible `garage-repair-reason` when unowned ("Own this vehicle to repair") or damage is 0 ("No repairs needed"). Enabled for an owned damaged vehicle; clicking with insufficient coins shows `garage-message` + toast; success deducts the displayed cost, sets damage to 0, restores clean appearance, saves, refreshes. |
| `upgrade-row-<category>` | One row per upgrade category in order: `engine` (Engine), `tires` (Tires), `handling` (Handling), `brakes` (Brakes), `nitro` (Nitro), `boost` (Boost Capacity). |
| `upgrade-level-<category>` | "Level {level} / 4" (`data-level` = level). |
| `upgrade-effect-<category>` | Per-level effect description: Engine "+4% top speed, +7% acceleration"; Tires "+6% lateral grip"; Handling "+6% steering rate"; Brakes "+8% braking"; Nitro "+15% nitro capacity"; Boost Capacity "+5% boost power". |
| `upgrade-current-<category>` | Current affected display stat(s), e.g. Engine "Top Speed 340 km/h · Accel 240"; Tires "Handling 100"; Handling "Handling 100"; Brakes "Braking 560"; Nitro "Nitro 3.6 s boost"; Boost Capacity "Boost power 100%". |
| `upgrade-next-<category>` | Next-level value(s) with the same format, or "MAX" at level 4. |
| `upgrade-cost-<category>` | Next-level cost "{cost} coins" (`data-value` = cost) or "MAX" at level 4. |
| `upgrade-buy-<category>` | Button "Upgrade". Disabled with visible `upgrade-reason-<category>` when the focused vehicle is unowned ("Own this vehicle to upgrade") or the category is at level 4 ("Max level reached"). Enabled for owned, non-maxed upgrades; clicking validates funds: success deducts the cost once, increments the level by 1, saves, refreshes statistics/preview/rows and shows a toast; insufficient funds shows `garage-message` + toast and changes nothing. |
| `garage-message` | Inline feedback region for the latest garage action/refusal (may be empty). |
| `garage-coins` | Current coin balance (`data-value`). |
| `garage-back` | Button "Back" → `MAIN_MENU`. |

Upgrade and repair buttons always refer to the currently focused vehicle. Statistics shown
everywhere use the vehicle's own upgrade levels and damage; previews for the next upgrade level
are computed without mutating saved state.

## 10. Racing Screen (`#game-view`, `game-canvas`)

**Shown in** `COUNTDOWN` and `RACING`. The Canvas renders layers 1–9; `RaceHUD` renders layer 9
in screen space. HUD values update from the race snapshot every frame without DOM writes.

| HUD element | Position & content |
|-------------|--------------------|
| Position | Top-left: `POS {position}/{totalVehicles}` (Circuit/Championship) or `SOLO` (Time Trial). Updated from validated progress/finish order. |
| Race timer | Top-center: `TIME MM:SS.cs` (0 until GO; advances only in `RACING`). In Time Trial two smaller lines below show `LAP {M:SS.mmm}` for the current lap and `BEST {M:SS.mmm}` / `LAST {M:SS.mmm}` for the best validated and most recently completed lap so far (`—` before any lap is complete). |
| Lap counter | Top-right: `LAP {min(lapsCompleted + 1, totalLaps)}/{totalLaps}`; secondary line below shows `COINS {coins}` and `LV {level}`. |
| Nitro meter | Bottom-left: `NITRO` label, bar filled by `energy / capacity`, amber highlight while boosting, dim/empty treatment at 0. |
| Speed | Bottom-right: `{round(speed)} KM/H`. |
| Damage | Bottom-right under speed: `DMG {round(damage)}%` with a bar and state color derived from the rounded percentage (clean green, minor yellow, heavy orange, critical red). |
| Countdown | Center: large `3`, then `2`, then `1` during `COUNTDOWN`; `GO!` for `goDisplaySeconds` (0.8 s) after release while racing has begun. |
| Coin notifications | Transient stacked notifications below the lap counter for reward events computed from config: on each validated player lap in Circuit/Championship `LAP BONUS +{preview}` where `preview = round(8 × difficulty coin multiplier)` (normal 1.0 → +8), and on a Time Trial qualifying new-best lap `NEW BEST LAP +25`. Level-up notifications appear during settlement only on Results. Notifications are indicative previews of reward components credited at settlement and never mutate coins mid-race; because the laps component is multiplied and rounded on the total validated laps at settlement, fractional multipliers (Easy/Hard) may make the sum of previews differ from the credited laps amount by rounding — Results always shows the exact credited amounts. |

All vehicles, including AI cars, stay frozen on the grid with `TIME 00:00.00` and full nitro
through `3`, `2`, `1`; `GO!` and the timer start together. The HUD never covers the finish line
or starting grid so the circuit remains usable. Debug snapshots (`window.__racingGame`) expose
the same values for assertions.

## 11. Pause Menu (`screen-pause`)

**Shown in** `PAUSED` as a modal panel over the dimmed racing Canvas. **Title**: "Paused";
subtitle shows mode and track (and championship round when applicable).

| Test ID | Element / action |
|---------|------------------|
| `pause-resume` | Button "Resume" → `engine.resumeRace()` returns to the exact prior state (`COUNTDOWN` or `RACING`); timers, nitro, damage and positions are unchanged from the pause instant. |
| `pause-restart` | Button "Restart Race" → `engine.restartRace()` starts a fresh attempt of the same race with a new `raceId` (→ `COUNTDOWN`). Abandoned attempt awards nothing. For an official championship event the fresh attempt is scored; for an unscored retry the restarted attempt stays unscored. No confirmation. |
| `pause-settings` | Button "Settings" → opens `SETTINGS` overlay above `PAUSED` (race stays frozen). |
| `pause-standings` | Button "Standings" present only when the paused race mode is `championship` → opens `CHAMPIONSHIP_STANDINGS` overlay above `PAUSED`. |
| `pause-return-menu` | Button "Return to Menu" → confirm dialog "Abandon Race?" / "Return to the menu? This unfinished race will not award coins, XP or championship progress." with `confirm-ok` "Abandon" and `confirm-cancel` "Stay". Confirm → `engine.abandonRaceToMenu()` → `MAIN_MENU` with no save changes from the race (an active championship keeps the same event pending). Cancel → stays `PAUSED`. |

Escape with no overlay/confirm open resumes the race from pause. No other DOM controls are
present during a race.

## 12. Race Results (`screen-results`)

**Shown in** `RESULTS`. **Title**: `results-title` — "Race Complete" (circuit), "Time Trial
Complete", or "Championship Event Complete". **Subtitle** `results-subtitle`: track name, mode,
laps, and difficulty for Circuit/Championship. Data comes from `GameEngine.lastResult`.

| Test ID | Content |
|---------|---------|
| `results-unscored-notice` | Visible only for unscored championship retries: "Unscored retry — official championship result and rewards are unchanged." |
| `results-position` | "1st / 6" (ordinal + total; `data-value` = position) or "Solo" for Time Trial. |
| `results-total-time` | Total time `M:SS.mmm` (`data-ms`). |
| `results-best-lap` | Best lap `M:SS.mmm` (`data-ms`). |
| `results-laps` + `results-lap-<n>` (1-based) | One row per completed lap with its time (`data-ms`); the best lap row has `data-best="true"`. |
| `results-coins-total` | Coins earned by this settlement (`data-value`); `0` for unscored retries. |
| `results-coins-breakdown` + `results-coin-row-<i>` | Awarded coin entries (`data-category`, `data-amount`): race completion/laps/win, Time Trial first/best-lap, championship final, level-up rewards. Rows are omitted when empty ("None" shown for unscored). |
| `results-coins-balance` | Coin balance after settlement (`data-value`). |
| `results-xp-total` | XP earned by this settlement (`data-value`). |
| `results-xp-breakdown` + `results-xp-row-<i>` | Awarded XP entries (`data-category`, `data-amount`): race XP, Time Trial first/completion/best-lap, championship XP. |
| `results-level-up` (optional) + `results-levelup-<n>` rows | Visible when level-ups occurred: "Level {n} reached! +50 coins"; lists newly unlocked tracks/vehicles in `results-unlocks` or inline. |
| `results-new-record` | Visible when this scored run set a new track best lap: "New track record — {time}". For unscored retries or no record, omitted. |
| `results-achievements` | List of achievement labels earned (`data-achievement` tokens): `win` → "Race Winner"; `podium` → "Podium Finish"; `clean-race` → "Clean Race"; `new-track-record` → "New Track Record"; `new-lap-record` → "New Personal Best Lap"; `championship-complete` → "Championship Complete". Renders "No achievements" when empty. |
| `results-retry` | Button "Retry". Circuit/Time Trial: starts a new scored attempt of the same mode/track/difficulty with a new `raceId` (→ `COUNTDOWN`). Championship (after a scored event or on an unscored retry result): starts an unscored practice retry of the same event (→ `COUNTDOWN`); helper text `results-retry-note` explains "Championship retry is unscored — official points and rewards are unchanged." |
| `results-next-race` | Button "Next Race" (or "Final Standings" on the final championship event's result, including an unscored retry result of the final event). Enabled per `result.nextRace.available`. Starts the next official championship event or the next unlocked track in track order for the same mode/difficulty; on the final event it opens `CHAMPIONSHIP_RESULTS`. If unavailable (no later unlocked track), the button is disabled and `results-next-reason` shows the explanation (e.g., "No next unlocked track — unlock another track or return to the menu."). |
| `results-standings` | Present only for championship results: button "View Standings" → `CHAMPIONSHIP_STANDINGS` overlay. |
| `results-menu` | Button "Return to Menu" → `MAIN_MENU`. |

Achievement rules (computed only for scored results): `win` = position 1 in Circuit or
Championship; `podium` = position 1–3 in Circuit or Championship; `clean-race` = scored race
completed with zero damage added during the race; `new-track-record` = the run set at least one
new track best lap; `new-lap-record` = at least one Time Trial lap qualified as a new personal
best; `championship-complete` = final championship event concluded by this settlement.

Reopening/refreshing cannot re-award anything: the screen is a pure view of `lastResult` and
saved state. On a page reload during `RESULTS`, the app starts at `MAIN_MENU` with all settled
rewards already saved.

## 13. Championship Standings (`screen-standings`)

**Overlay mode** (`data-mode="overlay"`): available whenever a championship is active or a
completed run exists (see access matrix); shows the active run, else `lastCompleted`. **Final
mode** (`data-mode="final"`): shown as the full-screen `CHAMPIONSHIP_RESULTS` state after the
final event. If somehow opened with no run, show "No championship yet" and a working
`standings-back`/`standings-menu`; entry buttons are hidden when no run exists.

| Test ID | Content |
|---------|---------|
| `standings-title` | "Championship Standings" (overlay) or "Championship Complete — Final Standings" (final). |
| `standings-status` | Overlay: "In Progress — Round {currentEventIndex + 1} of {n}" for active, "Completed — Final Position: {ordinal}" for lastCompleted. Final mode: "Champion: {name}" / "Final Position: {ordinal} of {n}". |
| `standings-run-info` | Championship name "Nova Championship", difficulty, events count. |
| `standings-row-<competitorId>` | One row per standings competitor in sorted order: rank `standings-rank-<competitorId>`, display name `standings-name-<competitorId>` ("You" for `player`, rival name otherwise), points `standings-points-<competitorId>` (`data-value`), wins count `standings-wins-<competitorId>` (`data-value`), and per-event positions `standings-position-<competitorId>-<eventIndex>` ("1st" or "—" if not an event participant). |
| `standings-events` + `standings-event-<index>` | One row per event: "{index + 1}. {Track name} — {laps} laps — Completed" / "Next" (when active and `index === currentEventIndex`) / "Upcoming". |
| `standings-rewards` | For a completed run (or final mode): "Championship rewards: {coins} coins, {xp} XP — claimed" with `data-coins` and `data-xp`. For an active run: preview "Final rewards: 1st 500 coins + 150 XP · 2nd 300 + 100 · 3rd 200 + 75 ..." from config. |
| `standings-unlocks` | Final mode or completed run: names of tracks/vehicles unlocked by the final event settlement (omitted or "No new unlocks" when none). |
| `standings-coins` | Current coin balance (`data-value`). |
| `standings-back` | Overlay mode only: button "Back" closes the overlay and returns to the opener (Main Menu, Mode Selection, Paused, Results). |
| `standings-new-championship` | Final mode only: button "Start New Championship" → `engine.startNewChampionshipFromResults()` starts a new run with `settings.difficulty` and event 1 (→ `COUNTDOWN`); the completed record is cleared. |
| `standings-menu` | Final mode only: button "Return to Menu" → `MAIN_MENU`. |

## 14. Player Profile (`screen-profile`)

Overlay opened from Main Menu (`main-profile`); **title** "Player Profile".

| Test ID | Content |
|---------|---------|
| `profile-level` | "Level {level}" (`data-value`). |
| `profile-xp` | "Current XP: {xp}" (`data-value`). |
| `profile-xp-next` | "XP for next level: {nextLevelXp − xp} (Level {level + 1} at {nextLevelXp} XP)" (`data-value` = remaining XP, `data-next` = nextLevelXp). |
| `profile-xp-bar` | Progress bar fill = XP earned within current level / XP needed for next level. |
| `profile-races` | "Total races: {totalRaces}" (`data-value`). |
| `profile-wins` | "Total wins: {totalWins}" (`data-value`). |
| `profile-coins` | "Total coins: {coins}" (`data-value`). |
| `profile-best-list` + `profile-best-<trackId>` | Best lap per track for all five tracks: formatted `M:SS.mmm` (`data-ms`) or "No record yet". |
| `profile-back` | Button "Back" closes the overlay → returns to Main Menu. |

## 15. Settings (`screen-settings`)

Overlay opened from Main Menu (`main-settings`) or Pause (`pause-settings`); **title**
"Settings". Values come from `save.settings` defaults (master 80%, music 70%, SFX 80%, music
on, SFX on).

| Test ID | Content / action |
|---------|------------------|
| `settings-master-volume` + `settings-master-value` | Range slider 0–100 step 1 (saved as 0–1, i.e. value/100) and percentage readout. On `input`/`change`: update displayed value, call `AudioManager.applySettings` immediately, persist `settings.masterVolume` and save. |
| `settings-music-volume` + `settings-music-value` | Range slider 0–100 for music volume; affects only the music category; same update/persist rule. |
| `settings-sfx-volume` + `settings-sfx-value` | Range slider 0–100 for sound-effects volume; affects only the SFX category; same update/persist rule. |
| `settings-music-enabled` | Checkbox/switch "Music" (checked by default). Toggling mutes/unmutes only the music bus, persists and saves; the music path keeps running silently so re-enabling restores it. |
| `settings-sfx-enabled` | Checkbox/switch "Sound Effects" (checked by default). Toggling mutes/unmutes only the SFX bus, persists and saves. |
| `settings-reset` | Button "Reset Progress" → confirm dialog "Reset Progress?" / "This will permanently erase all coins, XP, levels, vehicles, upgrades, records, championship progress and settings, returning to a fresh profile. This cannot be undone." with `confirm-ok` "Reset Progress" and `confirm-cancel` "Cancel". Cancel leaves all data and the overlay unchanged. Confirm calls `engine.resetProgress()`: fresh default save, active race/championship discarded, overlays closed, Main Menu refreshed with fresh data, toast "Progress reset to a fresh profile." |
| `settings-back` | Button "Back" closes the overlay: returns to Main Menu or to `PAUSED` (race still frozen) depending on where it was opened. |

Settings changes are saved immediately even if audio is locked/unlocked; audio never starts
before the first user gesture. No difficulty control is shown here (difficulty is selected in
Mode Selection or Circuit Track Selection).

## 16. Test ID Quick Reference (Browser Tests)

- **Screens/overlays**: `screen-main-menu`, `screen-mode-selection`, `screen-track-selection`,
  `screen-vehicle-selection`, `screen-garage`, `game-view` / `game-canvas`, `screen-pause`,
  `screen-results`, `screen-standings`, `screen-profile`, `screen-settings`.
- **Dialogs/toasts**: `confirm-dialog`, `confirm-title`, `confirm-message`, `confirm-ok`,
  `confirm-cancel`, `toasts`, `toast`.
- **Every interactive element listed in §5–§15** uses the exact `data-testid` shown there.
- **Numeric values**: `data-value`, `data-ms`, `data-level`, `data-selected`, `data-focused`,
  `data-mode`, `data-best`, `data-category`, `data-amount` attributes as specified above must be
  present so browser tests can assert exact numbers without parsing formatted text.
