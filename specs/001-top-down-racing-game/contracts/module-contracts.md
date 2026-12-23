# Contract: Module Architecture and Interfaces

**Feature**: `specs/001-top-down-racing-game` | **Version**: 1.0.0 | **Date**: 2026-12-16

This contract defines module responsibilities, public interfaces, dependency direction, the
fixed-step simulation pipeline, and event names for the ES-module codebase. It complements
[config-contract.md](./config-contract.md), [save-data-contract.md](./save-data-contract.md),
[ui-contract.md](./ui-contract.md), and [data-model.md](../data-model.md).

## 1. Dependency Rules

- `src/config/*` and `src/tracks/TrackData.js` are pure data/constants and import no game
  modules. All tunable values/IDs come from here (see config contract).
- `core/*` is the composition/orchestration layer. `GameEngine` wires managers through
  constructor injection; managers receive what they need (config, `SaveManager`, `EventBus`,
  collaborators) rather than importing a global singleton.
- `physics/*` and `ai/*` operate on entities and plain parameters; they never touch UI, save,
  audio, or storage. `VehiclePhysics` is the only vehicle-integration implementation and is
  shared by the player and AI (no per-car physics copies).
- `tracks/*`: `TrackData` is data-only; `TrackManager` builds/caches geometry; `TrackRenderer`
  and `TrackCollision` both consume the same `BuiltTrack` (no per-track rendering or collision
  code); `CheckpointManager` validates gates.
- `systems/*` own game rules and persisted-state mutations, not rendering/UI. Economy and
  progression callers invoke `SaveManager.save()` once at the top-level action boundary, never
  inside per-frame loops.
- `racing/*` coordinates race state, simulation and settlement through the systems and physics
  modules; it does not touch DOM, Canvas, or Web Audio.
- `ui/*` reads snapshots and invokes `GameEngine` methods; UI modules contain no physics,
  reward, unlock, or save-validation rules. `Renderer`, `RaceHUD`, and `AssetLoader` only read
  race/save snapshots and never mutate game state.
- No circular runtime imports. Cross-module notification goes through `EventBus` or return
  values; shared mutable state is owned by a single manager (`SaveManager` for persisted data,
  `RaceManager` for a race).

## 2. Event Catalog (`core/EventBus.js`)

`EventBus` provides `on(event, handler)` (returns an unsubscribe function), `off(event,
handler)`, and `emit(event, payload)` with synchronous delivery. Payloads are plain data.

| Event | Payload | Emitted by | Consumed by (examples) |
|-------|---------|-----------|------------------------|
| `state:changed` | `{ previous, next, payload }` | GameEngine | UIManager, AudioManager, RaceHUD, tests/debug |
| `overlay:changed` | `{ stack }` | UIManager | UI screens, debug |
| `coins:changed` | `{ coins, delta, reason }` | EconomyManager | UI screens/header, debug |
| `transaction:recorded` | `{ transaction }` | EconomyManager | tests/debug |
| `xp:changed` | `{ xp, level, previousLevel }` | ProgressionManager | UI screens, debug |
| `levelup` | `{ previousLevel, level, coinReward, unlockedTracks, unlockedVehicles }` | ProgressionManager | UIManager toasts, AudioManager (optional), debug |
| `vehicle:selected` | `{ vehicleId }` | GarageManager | UI refresh |
| `vehicle:purchased` | `{ vehicleId, cost }` | GarageManager | UIManager toast, UI refresh |
| `vehicle:repaired` | `{ vehicleId, cost }` | GarageManager | UIManager toast, UI refresh |
| `upgrade:purchased` | `{ vehicleId, category, level, cost }` | UpgradeManager | UIManager toast, UI refresh |
| `championship:updated` | `{ active, lastCompleted }` | ChampionshipManager | UI screens, debug |
| `countdown:tick` | `{ tick: 3 \| 2 \| 1 }` | RaceManager / CountdownManager | AudioManager, RaceHUD |
| `race:started` | `{ raceId, mode, trackId, scored }` | RaceManager | AudioManager, debug |
| `race:go` | `{ raceId }` | RaceManager / CountdownManager | AudioManager, RaceHUD |
| `nitro:start` / `nitro:stop` / `nitro:empty` | `{ vehicleId }` | NitroSystem | AudioManager, effects, HUD |
| `collision` | `{ events: CollisionEvent[] }` | RaceManager (from CollisionSystem) | AudioManager, effects; DamageSystem handled by RaceManager |
| `damage:changed` | `{ vehicleId, damage, state, delta }` | DamageSystem | RaceHUD/effects, debug |
| `lap:completed` | `{ vehicleId, lapNumber, lapTimeMs, isPlayer }` | LapManager | TimeTrialManager, RaceHUD/effects, debug |
| `race:finished` | `{ result: RaceResult }` | RaceManager | GameEngine (→ RESULTS), AudioManager, UI |
| `save:failed` | `{ error }` | SaveManager | UIManager warning toast |
| `save:reset` | `{ save }` | SaveManager | GameEngine/UI refresh |

## 3. Core Modules

### `src/config/index.js` (+ domain files)

Exports frozen configuration objects: `gameplay`, `vehicles`, `upgrades`, `economy`,
`progression`, `ai`, `settings` (aggregated as named exports). When running in a browser with
`?e2e=1`, applies the whitelisted `window.__RACE_TEST_OVERRIDES__` deep-merge before freezing;
otherwise overrides are ignored. No game logic lives here.

### `src/main.js`

Bootstraps the application after DOM ready: resolves `#game-canvas` and `#ui-root`, constructs
`GameEngine`, calls `await engine.init()` and `engine.start()`; `GameEngine.init()` registers
the one-time gesture listeners that call `AudioManager.unlock()`. Registers global
`error`/`unhandledrejection` logging; save failures surface through `save:failed` →
`UIManager` warning toast. When the URL has `?e2e=1`, exposes the debug API:

- `window.__racingGame.getState()` → current base `GameState` value.
- `window.__racingGame.getSnapshot()` → serializable snapshot of state, overlays, current race
  (vehicles, player telemetry, countdown, timer, status), save snapshot, `lastResult`, and
  `nextRace`.
- `window.__racingGame.test.setPlayerAutopilot(enabled)` → toggles autopilot for the player's
  car (existing/future races); ignored without `?e2e=1`.
- `window.__racingGame.test.getPerfSample(frameCount = 120)` → Promise resolving
  `{ frames, averageMs, p95Ms, fps }` sampled from `requestAnimationFrame`.

Without `?e2e=1`, `window.__racingGame` is not created.

### `src/core/GameState.js`

Frozen `GameState` enum with exactly: `LOADING`, `MAIN_MENU`, `MODE_SELECTION`,
`TRACK_SELECTION`, `CAR_SELECTION`, `GARAGE`, `COUNTDOWN`, `RACING`, `PAUSED`, `RESULTS`,
`CHAMPIONSHIP_RESULTS`. Exports the allowed-transition table and `canTransition(from, to)`:

| From | Allowed next base states |
|------|--------------------------|
| `LOADING` | `MAIN_MENU` |
| `MAIN_MENU` | `MODE_SELECTION`, `TRACK_SELECTION`, `CAR_SELECTION`, `GARAGE` |
| `MODE_SELECTION` | `MAIN_MENU`, `TRACK_SELECTION`, `COUNTDOWN` |
| `TRACK_SELECTION` | `MODE_SELECTION`, `MAIN_MENU`, `COUNTDOWN` |
| `CAR_SELECTION` | `MAIN_MENU` |
| `GARAGE` | `MAIN_MENU` |
| `COUNTDOWN` | `RACING`, `PAUSED` |
| `RACING` | `PAUSED`, `RESULTS` |
| `PAUSED` | `COUNTDOWN`, `RACING`, `MAIN_MENU` |
| `RESULTS` | `COUNTDOWN`, `CHAMPIONSHIP_RESULTS`, `MAIN_MENU` |
| `CHAMPIONSHIP_RESULTS` | `COUNTDOWN`, `MAIN_MENU` |

Overlay screens are not base states (see UI contract). `GameEngine.changeState` rejects any
transition not in this table, logs an error, and returns `false`.

### `src/core/GameLoop.js`

`new GameLoop({ update, render, fixedStep, maxFrameDelta, maxStepsPerFrame })`. Uses
`requestAnimationFrame`; each frame clamps the raw delta to `maxFrameDelta` (0.05 s), adds it to
an accumulator, runs at most six fixed `fixedStep` (1/120 s) `update(fixedStep)` calls, drops
excess time, then calls `render()` once per animation frame. Exposes `start()`, `stop()`,
`isRunning()`, and `frame(nowMs)` for deterministic tests. GameEngine's `update` decides which
state-dependent work runs (see §6); `render` always redraws the canvas.

### `src/core/GameEngine.js`

Composition root and flow controller. Owns the active state, overlay navigation, managers,
`RaceManager`, `GameLoop`, `InputManager`, `Renderer`, `AssetLoader`, `UIManager`,
`AudioManager`. Key public methods (all UI actions call these; screens do not mutate state):

- Lifecycle: `init()` (loads save, builds/caches assets, mounts UI, registers one-time
  `pointerdown`/`keydown` audio unlock listeners), `start()`, `changeState(next, payload)`,
  `getState()`, `getSnapshot()`.
- Navigation: `goToMainMenu()`, `openModeSelection({ focus })`, `openTrackSelection({ mode, backState })`,
  `openGarage()`, `openCarSelection()`.
- Race flows: `startCircuitRace({ trackId, difficulty })`, `startTimeTrial({ trackId })`,
  `startChampionship({ difficulty, confirmForfeit = false })`,
  `resumeChampionship()`, `resumeChampionshipFromResults()`.
- In-race: `pauseRace()`, `resumeRace()`, `restartRace()`, `abandonRaceToMenu()` (called after
  confirmation), `retryFromResults()`, `nextRaceFromResults()`, `openFinalStandings()`,
  `startNewChampionshipFromResults()`.
- Overlays/dialogs: `openOverlay(view, props)`, `closeOverlay()`, `confirm(options)`,
  `handleEscape()` (priority: close confirm as cancel → close top overlay → pause if
  COUNTDOWN/RACING → resume if PAUSED, otherwise no-op).
- Reset: `resetProgress()` (called after Settings confirmation) calls
  `SaveManager.resetProgress()`, aborts any active race/championship, closes overlays, refreshes
  all managers/UI from the fresh save and returns to `MAIN_MENU` with a confirmation toast.
- Test hook: `setPlayerAutopilot(enabled)` (active only with `?e2e=1`).

`GameEngine` guards mode entry: Circuit/Time Trial require an unlocked track; Championship
starts/resumes a `ChampionshipManager` run; starting a new championship while one is active
requires `confirmForfeit` (UI confirmation first); after `RaceManager.update` reports the
player finished, it transitions to `RESULTS` using the returned `RaceResult`; final championship
event results offer `openFinalStandings()` → `CHAMPIONSHIP_RESULTS`.

`GameEngine.retryFromResults()` policy: Circuit Racing and Time Trial create a new scored
attempt of the same mode/track/difficulty with a new `raceId`. For a scored Championship event
result, Retry starts an unscored practice retry of the same event (`scored=false`,
`isUnscoredRetry=true`) preserving the official championship run and saves untouched.

`GameEngine.nextRaceFromResults()` follows `result.nextRace`: when available and not final,
starts the indicated next race (next official championship event or next unlocked track for the
same mode); when unavailable it does nothing and the button is disabled with the reason; on a
final championship event (official result or unscored retry result of the final event) it opens
`CHAMPIONSHIP_RESULTS`.

### `src/core/AssetLoader.js`

Builds and caches procedural assets during `LOADING`: for every built track, the static layer
and preview from `TrackRenderer`; for every vehicle definition, a detailed top-down sprite
(rotations rendered at draw time with `ctx.rotate`, not pre-rotated frames); shared patterns and
effect sprites. Public: `loadAll(trackManager)`, `getCarSprite(vehicleId)`,
`getTrackLayer(trackId)`, `getTrackPreview(trackId)`, `getPattern(name)`. No network requests
are required at runtime.

### `src/core/Renderer.js`

Owns the single `#game-canvas` 2D context. Public: `resize()`, `render(raceState, hudState,
effects)`, `getViewMetrics()`. Converts world units (1600×1000) to the viewport with a
fit-contain transform plus letterbox centering; caps backing-store scale at
`devicePixelRatio <= 2`; listens for container/window resizes; never rotates the camera.
Renders in the required order: (1) background, (2) track surface, (3) markings, (4) barriers,
(5) decorations, (6) checkpoints/finish line, (7) vehicles (sprites plus damage overlays),
(8) nitro/collision effects, (9) in-game HUD (screen space, delegated to `RaceHUD`).
Layers 1–6 are one cached static layer blit when a track is active; menus/results render a
dimmed background or last frame beneath DOM overlays.

## 4. Physics, Tracks, AI, and Entities

### `src/physics/VehiclePhysics.js`

`step(vehicle, dt, constants)` — the single arcade top-down model used by all cars. Mutates
vehicle transform and velocity from `controls`, `effectiveStats`, and `nitro` state:
decompose velocity into forward/lateral components; apply acceleration with a
`(1 - speed/maxSpeed)` taper, braking, reverse (lower speed/acceleration factors), rolling
resistance, lateral grip damping `exp(-grip*dt)`, smoothed steering, speed-dependent turn
factor (0 at standstill → full at `turnSpeedRef`, falling by `highSpeedTurnFalloff` at top
speed; inverted while reversing), recompose velocity and integrate position. `effectiveStats`
already includes upgrades and damage; active nitro multiplies acceleration/max speed via
`vehicle.nitro.accelMultiplier`/`maxSpeedMultiplier`. Also exports pure helpers such as
`computeTurnFactor(speed, stats, constants)` for unit tests. No car-specific physics copies.

### `src/physics/PhysicsEngine.js`

`step(vehicles, dt)` invokes `VehiclePhysics.step` for each vehicle with pre-allocated scratch
state; `reset()` clears scratch. No AI, collision, or race logic.

### `src/physics/CollisionSystem.js`

`resolve(vehicles, builtTrack, constants)` → array/reused list of `CollisionEvent`
`{ aId, bId \| null, impactSpeed, x, y, normalX, normalY, kind: 'wall' \| 'obstacle' \| 'car' }`.
Resolves each vehicle as a circle (radius 15) against nearby wall segments/obstacles from
`TrackCollision` (push-out, normal restitution 0.35, tangential friction), then car-car pairs
(circle-circle equal-mass impulse, restitution 0.40, positional separation), then clamps
vehicles inside world bounds. `impactSpeed` is closing speed along the contact normal before
resolution. Broad-phase bounds checks keep the step cheap. Pure helpers are exported for unit
tests. Collisions never allow leaving the drivable circuit.

### `src/entities/Vehicle.js`, `PlayerCar.js`, `AICar.js`, `TrackObject.js`

`Vehicle` holds the runtime fields in data-model §5.3, constructs from a vehicle definition +
upgrade levels + damage, and provides `recomputeStats(upgradeManager)`, `resetRaceProgress()`,
and `snapshot()`. `PlayerCar` extends `Vehicle` with `isPlayer = true` and player identity.
`AICar` extends `Vehicle` with rival identity and AI runtime fields (waypoint index, recovery
state, timers). `TrackObject.js` exports factory/helpers for obstacle and decoration draw-data
shapes consumed by `TrackRenderer`/`TrackCollision`. No subclass overrides physics.

### `src/tracks/TrackData.js`

Exports the five track definitions (`TRACKS` keyed by ID plus ordered list) with fields listed
in config contract §9 and data-model §4. Data only; no imports of renderer/physics/AI.

### `src/tracks/TrackManager.js`

`buildTrack(definition)` (pure, exported for tests), `getTrackIds()`, `getDefinition(id)`,
`getBuiltTrack(id)` (lazy/cached), `getGates(id)`, `getGridSlots(id)`, `getUnlockInfo(id)`.
Building: Catmull-Rom smooth closed centerline → uniform arc-length samples → road boundaries
and wall segments → ordered gates (gate 0 finish at arcLength 0, checkpoints at equal arc
intervals) → 6 grid slots behind the finish line → delegates waypoint preparation to
`WaypointSystem.buildWaypoints` → obstacle/decorative normalization. Validates finiteness and
bounds; invalid definitions throw in development/tests.

### `src/tracks/TrackRenderer.js`

`renderStaticLayer(builtTrack)` → offscreen canvas containing draw layers 1–6 from one theme-
driven routine (background theme/tiles, asphalt road polygon, white edge markings, red/white
barriers, decorations, checkpoints/finish line). `renderPreview(builtTrack)` → small preview
canvas/data URL using the same routine. Supports the five theme presets (industrial, city,
desert, night, technical) via definition data; no per-track drawing functions. Industrial
Circuit explicitly reproduces the reference palette and details.

### `src/tracks/TrackCollision.js`

`new TrackCollision(builtTrack)` exposes static geometry queries used by `CollisionSystem` and
AI: `getNearbyWallSegments(x, y, radius)`, `getNearbyObstacles(x, y, radius)`, `isOnRoad(x, y)`,
`nearestCenterlinePoint(x, y)` → `{ arcLength, distance, sampleIndex, x, y, tangentX, tangentY }`.
No rendering.

### `src/tracks/CheckpointManager.js`

`resetVehicle(vehicle)` sets `nextGateIndex = 1` and stores previous position.
`update(vehicles, builtTrack)` tests each vehicle's swept segment `(prevX, prevY) → (x, y)`
against only its expected gate using segment intersection plus forward-direction check;
updates `prevX/prevY`; returns and emits per-vehicle events:
`{ vehicleId, type: 'checkpoint', gateIndex }` for gates 1..N, and
`{ vehicleId, type: 'lap', gateIndex: 0 }` when gate 0 is crossed while expected (then resets
`nextGateIndex = 1`). Crossings in the wrong direction, skipped gates, or out-of-order gates
produce no event and no progress. A lap event is the only signal `LapManager` accepts.

### `src/ai/WaypointSystem.js`

`buildWaypoints(builtTrack)` returns ordered closed-loop waypoints
`{ index, x, y, tangentX, tangentY, arcLength, curvature, speedLimit, lateralOffset }` where
`speedLimit` derives from curvature and lateral grip/turn capability config; cached per track.
`getLookAheadWaypoint(waypoints, vehicle, lookAheadFactor)` and
`findNearestWaypoint(waypoints, x, y)` support controller targeting. Pure geometry.

### `src/ai/RacingBehavior.js`

Pure rule functions over waypoint(s), vehicle, nearby vehicles, difficulty preset, and an
injected `rng`: target selection, steering = clamped heading error × `steeringGain`, corner
speed planning (`speedLimit × corneringFactor × speedFactor` over the braking window),
throttle/brake decision to approach desired speed, nearby-car avoidance steering/throttle lift
scaled by `avoidanceSkill`, occasional steering jitter scaled by `mistakeRate` (zero at Hard),
and recovery state transitions (stuck/off-road → reverse/steer to route → reseat after
`recoveryDelay` without fabricating gate progress).

### `src/ai/AIController.js`

`update(aiVehicles, builtTrack, raceState, dt, rng = Math.random)` computes control intents for
all AI cars using WaypointSystem + RacingBehavior + the active difficulty preset from config;
never moves cars directly (physics does), never uses nitro, and keeps controls zero during
countdown/pause. Returns nothing; mutates each AI car's `controls` and AI state (used by the
next physics step). Exposes `computeAutopilotControls(vehicle, builtTrack, raceState, dt)`
used only for E2E player autopilot with the Normal preset.

## 5. Racing Modules

### `src/racing/CountdownManager.js`

`start(stepSeconds, goDisplaySeconds)`, `update(dt)`, `reset()`, `getSnapshot()`. Sequence:
`3` for stepSeconds → `2` → `1` → returns go event; starts GO display timer for
`goDisplaySeconds`. Emits via RaceManager/EventBus `countdown:tick` `{tick}` and `race:go`.
Vehicles are frozen and timers/nitro do not advance until `race:go`.

### `src/racing/LapManager.js`

`initVehicle(vehicle)`; `handleGateEvents(events, elapsedMs, totalLaps)` consumes only
`type: 'lap'` events from CheckpointManager: computes `lapTimeMs = round(elapsedMs) -
vehicle.currentLapStartMs`, appends to `lapTimesMs`, increments `lapsCompleted`, resets
`currentLapStartMs`, and when `lapsCompleted >= totalLaps` marks the vehicle finished with
`finishTimeMs`, `finishOrder`, and freezes its competitive progress. Emits
`lap:completed`; returns finished vehicles. Never counts a lap itself.

### `src/racing/PositionManager.js`

`rank(vehicles, builtTrack)` returns vehicles sorted by: finished cars first by `finishOrder`,
then unfinished cars by validated `raceProgress` (formula in data-model §5.4) descending, with
stable tie-break by grid order; updates `vehicle.position` and `raceProgress`. `getStandings`
returns snapshot rows for HUD/results/debug.

### `src/racing/TimeTrialManager.js`

Per-run Time Trial context: `beginRun({ raceId, trackId, laps, storedBestRecord })`;
`evaluateLap(lapNumber, lapTimeMs)` (lap-by-lap qualification against the effective record:
baseline stored best or none, updated to each qualifying lap time); `buildSettlement()` →
qualifying laps with `lapId`, first-
completion flag, run completion XP, and `newRecord` when the run beats the stored record.
No save mutations; RaceManager executes the returned reward instructions during settlement.

### `src/racing/ChampionshipManager.js`

Owns championship state transitions over `SaveManager` data: `getActiveRun()`,
`getLastCompletedRun()`, `getCurrentStandings(run)` (derived rows, data-model §3.5),
`startNewChampionship({ difficulty, confirmForfeit })` → `{ ok, run | null, reason? }` (returns
`CHAMPIONSHIP_ACTIVE` when an active run exists and `confirmForfeit` is false; generates a new
`runId` and saves when started), `getNextEvent(run)`, `recordEventResult({ runId,
eventIndex, raceResult })` → appends classification/points, advances `currentEventIndex`,
concludes the run on the final event (computes standings/finalPosition, awards championship
final coins/XP through EconomyManager/ProgressionManager using runId refIds, moves run from
`active` to `lastCompleted`) and returns `{ run, concluded, finalPosition, rewards, levelUps,
unlockedTracks, unlockedVehicles }`. Unscored retries never call this method. Emits
`championship:updated`; callers persist (`GameEngine` for start/forfeit, settlement save for
event results).

### `src/racing/RaceManager.js`

Coordinates a single race attempt (§2–§5.2 of data model) and owns the simulation pipeline in
§6. Constructor receives the shared EventBus, config, SaveManager, GarageManager,
UpgradeManager, EconomyManager, ProgressionManager, ChampionshipManager, NitroSystem,
DamageSystem, PhysicsEngine, CollisionSystem, TrackManager, AIController, TimeTrialManager,
and an injectable clock/rng for tests.

- `startRace(setup)` → `RaceState`. `setup = { mode, trackId, difficulty, laps?, aiCount?,
  championship?: { runId, eventIndex, isFinalEvent }, unscoredRetry?, playerAutopilot? }`.
  Builds player `PlayerCar` from selected vehicle + upgrades + saved damage, builds `AICar`
  rivals from config (slots 1–5; none in Time Trial), assigns grid slots (player slot 6 in
  Circuit/Championship, slot 1 in Time Trial), initializes nitro full, lap/gate/progress state,
  starts countdown, computes `scored = !unscoredRetry`, and emits `race:started`.
- `update(dt, playerControls)` → returns `{ status, tick?, go?, result? }`. In `countdown`,
  advances CountdownManager only. In `racing`, runs the fixed pipeline in §6 (does nothing to
  timers/nitro while not called, so PAUSED freezes everything). When the player finishes the
  final lap it calls `finishRace()` and returns the result; GameEngine then transitions to
  `RESULTS`.
- `finishRace()` implements scored settlement exactly as data-model §6.3 (or the unscored retry
  no-op path), builds `RaceResult`, `NextRaceInfo` and `RaceResult.achievements`, persists via
  `SaveManager.save()` once for scored races, sets `status='finished'`, and emits
  `race:finished`.
- `setPlayerAutopilot(enabled)` (E2E only), `getSnapshot()`, `getRaceState()`,
  `getPlayerTelemetry()`. No DOM/Canvas/audio calls; audio/effects listen to events.

## 6. Fixed-Step Simulation Pipeline (COUNTDOWN and RACING)

`GameEngine` calls `raceManager.update(fixedStep, playerControls)` once per fixed 1/120 s step
while the base state is `COUNTDOWN` or `RACING` (never in `PAUSED` or menu states). During
`COUNTDOWN` only `CountdownManager` advances: each step counts down the 3–2–1 ticks; when the
sequence ends it emits `race:go`, marks the race status `racing`, and returns `go: true` so
`GameEngine` calls `changeState(RACING)`. Physics, AI, collisions, race timer, nitro energy and
positions stay frozen through countdown (including the step that emits GO); the pipeline below
starts on the next fixed step with `TIME` at 0 and the GO display timer running during `RACING`.

Once in `RACING`, order inside `RaceManager.update`:

1. **Input processing** — player controls from `InputManager` (`throttle`, `brake`, `steer`,
   `nitro`) are applied to the player vehicle; in E2E autopilot mode controls come from
   `AIController.computeAutopilotControls` instead. (AI cars use intents computed in the
   previous step; the first racing step therefore starts from neutral AI intents.)
2. **Physics updates** — `NitroSystem.update(vehicles, 'racing', dt)` updates nitro energy,
   active state, recharge delay, multipliers, and emits nitro events; then
   `PhysicsEngine.step(vehicles, dt)` integrates every vehicle (using active nitro
   multipliers and effective stats).
3. **AI updates** — `AIController.update(aiVehicles, builtTrack, raceState, dt, rng)` computes
   control intents for the next step (skipped for already-finished AI, which coast).
4. **Collision detection and response** — `DamageSystem.tick(dt)` advances per-vehicle damage
   cooldowns; `CollisionSystem.resolve(vehicles, builtTrack)` resolves walls/obstacles/cars and
   returns collision events; `DamageSystem.handleCollisions(events, vehicles)` applies damage;
   `RaceManager` emits `collision` for audio/effects and `damage:changed` per damaged vehicle.
5. **Race state updates** — accumulate simulation time in a numeric milliseconds timer
   (`elapsedMsExact += dt * 1000`, recorded lap/finish times rounded to integer ms); run
   `CheckpointManager.update(vehicles, builtTrack)` → gate events; pass lap-validated events to
   `LapManager.handleGateEvents`; `TimeTrialManager.evaluateLap` for each player lap in Time
   Trial; `PositionManager.rank(vehicles, builtTrack)`; decrement the GO-display timer; if the
   player's finish was recorded, call `finishRace()` and stop further simulation for this step.

**Rendering (once per animation frame, after all fixed steps)** happens outside
`RaceManager.update`: GameEngine's render callback calls `Renderer.render(...)` to draw layers
1–9, and `RaceHUD` receives the race/snapshot data and countdown state.

In `PAUSED`, `update` is not called at all, so countdown, simulation, timers, nitro and damage
stay frozen. In `LOADING`, `MAIN_MENU`, `MODE_SELECTION`, `TRACK_SELECTION`, `CAR_SELECTION`,
`GARAGE`, `RESULTS`, and `CHAMPIONSHIP_RESULTS`, no race simulation runs.

## 7. Systems Modules

| Module | Public interface (summary) |
|--------|----------------------------|
| `systems/SaveManager.js` | `load()`, `save()` → `{ok, error?}`, `resetProgress()`, `getSave()` (live normalized data), `getSnapshot()` (deep copy); injected storage/clock; exports `createDefaultSave()`, `normalizeSaveData(raw, config)`. Sole LocalStorage owner; implements save-data contract. |
| `systems/EconomyManager.js` | `getCoins()`, `hasClaimed(refId)`, `awardCoins(refId, amount, category)` → `{awarded, coins}`, `spendCoins(amount, category, refId)` → `{ok, reason?, coins}`, `getTransactions()`, calculators `calculateRaceRewards({raceId,difficulty,position,lapsCompleted})`, `calculateTimeTrialFirstReward(trackId)`, `calculateTimeTrialCompletionXp(raceId)`, `calculateTimeTrialBestLapReward(trackId, lapId)`, `calculateChampionshipRewards(runId, finalPosition)`, `calculateRepairCost(damage)`. Reward calculators are pure and return `{ coins: RewardEntry[], xp: RewardEntry[] }` built from config (`RewardEntry = { category, amount, refId }`); `calculateRepairCost` returns integer coins or `null` at zero damage. No internal save calls. |
| `systems/ProgressionManager.js` | `levelForXp(xp)`, `cumulativeXpForLevel(level)`, `xpForLevel(level)`, `getLevelProgress()`, `addXp(refId, amount)` → `{awarded, alreadyClaimed?, xp, previousLevel, level, levelUps, unlockedTracks, unlockedVehicles, coinRewards}` (idempotent, multi-level, awards `level:<n>` coins and adds level unlocks), `recordRaceOutcome({mode, position})` (increments totals). Shared GameEngine instance. |
| `systems/GarageManager.js` | `owns(id)`, `getOwnedVehicleIds()`, `getSelectedVehicleId()`, `selectVehicle(id)` → `{ok, reason?}`, `purchaseVehicle(id)` → `{ok, reason?, cost?}` (coin vehicles only; level vehicles report `LOCKED_LEVEL`/`ALREADY_OWNED`), `grantVehicleForLevel(id)` (used by ProgressionManager/normalization), `getUpgrades(id)`, `getDamage(id)`, `getRepairCost(id)`, `repairVehicle(id)` → `{ok, reason?, cost?}`, `applyRaceDamage(id, damage)` (in-memory for settlement), `getRepairReason(id)`. Requires save at top-level action boundary. |
| `systems/UpgradeManager.js` | `getUpgradeDefinitions()`, `getUpgradeLevel(vehicleId, category)`, `computeEffectiveStats(vehicleDef, upgradeLevels, damage)` (pure, config §4.1), `getDisplayStats(vehicleDef, upgradeLevels, damage)` (config §4.2), `getUpgradePreview(vehicleId)` (all categories with level, max, next cost, isMaxed, current/next display stats), `purchaseUpgrade(vehicleId, category)` → `{ok, reason?, level?, cost?}` (validates owned/max/coins via GarageManager+EconomyManager, increments, saves, emits). |
| `systems/NitroSystem.js` | `resetVehicle(vehicle)`, `update(vehicles, raceStatus, dt)`, `canActivate(vehicle)`, `getMeterSnapshot(vehicle)`. Energy in `[0, effectiveCapacity]`; drains at 28/s while active, recharges at 10/s after 0.75 s delay; active requires raceStatus `'racing'`, player, Space held, energy > 0; AI never boosts; emits nitro events; freezes when not racing. |
| `systems/DamageSystem.js` | `tick(dt)` (decrement cooldowns), `computeDamageForImpact(impactSpeed)` (pure: `clamp(1 + max(0, impact − 60) × 0.14, 1, 25)`), `getStateForDamage(damage)` (pure thresholds on `round(clamp(damage, 0, 100))`), `handleCollisions(events, vehicles)` (0.35 s per-vehicle cooldown, both cars damaged in car-car impacts, cumulative clamp 0..100, recompute damageState/effectiveStats, emit `damage:changed`). Never immobilizes. |
| `systems/AudioManager.js` | `unlock()` (first gesture only; creates AudioContext and starts pending music), `applySettings(settings)`, `setMusicContext('menu'\|'racing'\|'championship'\|null)`, `setEngineState({active, speedRatio, throttle, braking})`, `setNitroActive(active)`, `playCollision(impactSpeed)`, `playCountdownTick(tick)`, `playRaceGo()`, `playRaceComplete()`, `dispose()`. No AudioContext or sound before `unlock()`. Graph: source → category gain (music/sfx, with toggle mutes) → master gain → destination. Synthesizes engine, collision, nitro, countdown/go, completion effects and three lookahead-sequenced music loops; reuses buffers/persistent loops, no per-frame node creation. Headless tests inject a mock AudioContext factory. |
| `input/InputManager.js` | `attach(target)`, `detach()`, `getControls()`, `reset()`. Default bindings: W/↑ throttle, S/↓ brake+reverse, A/← and D/→ steer, Space nitro, Escape emits `escape:requested`. Tracks keys independently for simultaneous presses; ignores auto-repeat for actions; clears all held keys on window `blur` and document `visibilitychange` (hidden). Prevents default scrolling for mapped keys during COUNTDOWN/RACING and ensures no focused button is re-triggered. |

## 8. UI Modules

All DOM screens implement `{ mount(context), onShow(payload), onHide(), refresh() }` where
`context` exposes the engine facade, EventBus, config, and formatting helpers; screens never
access LocalStorage. Detailed screen content and `data-testid` contracts are in
[ui-contract.md](./ui-contract.md).

| Module | Screen / role |
|--------|---------------|
| `ui/UIManager.js` | Screen registry, base-screen switching driven by `state:changed`, overlay stack, shared confirm dialog, toast queue, focus/inert management, Escape overlay handling, `formatTime`/`formatLap` helpers. |
| `ui/MainMenu.js` | Main Menu screen. |
| `ui/ModeSelection.js` | Mode Selection screen including difficulty selector and championship actions. |
| `ui/TrackSelection.js` | Track Selection screen for Circuit Racing and Time Trial contexts. |
| `ui/VehicleSelection.js` | Vehicle Selection screen. |
| `ui/GarageUI.js` | Garage screen (roster, preview, stats, upgrades, repair, purchase, selection). |
| `ui/RaceHUD.js` | Canvas HUD layer 9 (position, timer, lap, nitro, speed, damage, coins/level, coin notifications, countdown/GO) rendered from race snapshots; no DOM mutation per frame. |
| `ui/PauseMenu.js` | Pause Menu overlay (Resume, Restart, Settings, Standings when applicable, Return to Menu with confirm). |
| `ui/ResultsScreen.js` | Race Results screen (Circuit, Time Trial, championship event). |
| `ui/ChampionshipStandings.js` | Championship Standings overlay and `CHAMPIONSHIP_RESULTS` final state screen. |
| `ui/PlayerProfile.js` | Player Profile overlay. |
| `ui/SettingsMenu.js` | Settings overlay (audio controls, Reset Progress with confirm, Back). |

## 9. Test Seams and Required Module Tests

- **Injected dependencies**: `SaveManager` accepts a storage adapter/clock; `EconomyManager`
  accepts an id/timestamp generator; `AIController` accepts an RNG; `AudioManager` accepts an
  AudioContext factory; `RaceManager` accepts managers + clock/RNG. Unit tests run in Node with
  no DOM/Canvas/AudioContext globals.
- **Pure exported helpers**: `VehiclePhysics.step`, collision resolution helpers,
  `TrackManager.buildTrack`, `WaypointSystem.buildWaypoints`, `RacingBehavior` rules,
  `UpgradeManager.computeEffectiveStats`/`getDisplayStats`, `DamageSystem` formulas,
  `EconomyManager` calculators, `ProgressionManager` XP thresholds, `SaveManager.normalizeSaveData`,
  and championship standings derivation are directly unit-testable.
- **Vitest coverage map** (paths under `tests/`):
  - `tests/core/`: `core.test.js` (frozen 11-state enum, allowed/forbidden transitions,
    `EventBus` subscribe/unsubscribe/emit, `GameLoop` fixed step, frame clamp, step cap and
    `frame(nowMs)` determinism).
  - `tests/physics/`: `vehiclePhysics.test.js` (acceleration, top speed taper, braking, reverse,
    rolling resistance, steering smoothing, speed-dependent turning, momentum, nitro multiplier
    effect), `collisionSystem.test.js` (wall/obstacle push-out, car-car impulse, no tunneling at
    fixed step, collision events), `physicsEngine.test.js`.
  - `tests/racing/`: `checkpointManager.test.js`, `lapManager.test.js`,
    `positionManager.test.js`, `countdownManager.test.js`, `raceManager.test.js` (full race
    settlement, idempotency, unscored retries, frozen states), `timeTrialManager.test.js`,
    `championshipManager.test.js`, `ai.test.js` (waypoint navigation, corner speed adjustment,
    recovery, avoidance, difficulty ordering via WaypointSystem/AIController/RacingBehavior).
  - `tests/systems/`: `economyManager.test.js`, `garageManager.test.js`,
    `upgradeManager.test.js`, `nitroSystem.test.js`, `damageSystem.test.js`,
    `progressionManager.test.js`, `saveManager.test.js`, `audioManager.test.js`,
    `configIntegrity.test.js` (all tracks build valid geometry with barriers/checkpoints/grid;
    vehicle/upgrade/rival/reward tables resolve; schema invariants hold for fresh/default saves).
  - `tests/browser/`: Playwright specs against the real Vite dev server with `?e2e=1` and
    `window.__RACE_TEST_OVERRIDES__` (see quickstart). Real keyboard/mouse input is used for
    menus, driving, garage and persistence; player autopilot may be enabled only to complete
    long laps deterministically while the real physics/AI/checkpoint/reward pipeline runs.
