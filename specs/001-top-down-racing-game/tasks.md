# Tasks: 2D Top-Down Racing Game

**Input**: Design documents from `specs/001-top-down-racing-game/`

**Prerequisites**: `plan.md`, `spec.md`, `research.md`, `data-model.md`, `contracts/`, `quickstart.md`

**Tests**: Included because the constitution's Definition of Done, the specification's acceptance tests, and the user's task list require automated and browser testing.

**Organization**: Tasks are grouped by user story so each story can be implemented and validated as an independent increment. Setup and Foundational phases are shared prerequisites; the Polish phase covers cross-cutting work. The 13 phases below mirror `plan.md`'s 13-phase Development Sequence one-to-one. Every task ends with the FR/SC references it satisfies or verifies.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependency on an incomplete task).
- **[Story]**: Maps to the user stories in `spec.md` (`US1`..`US10`).
- Every task includes exact file paths and cites the normative design source where behavior is defined.
- Traceability tags `[FR-xxx, SC-xxx]` at the end of each task identify the requirements and success criteria it covers.

## Path Conventions

- Single static client project at the repository root.
- Source: `src/`; tests: `tests/`; documentation: `specs/001-top-down-racing-game/`.
- All UI test IDs and screen behavior come from `contracts/ui-contract.md`; all balance values come from `contracts/config-contract.md`.

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Create the Vite project, scripts, static shell, and test tooling required by every later task.

- [X] T001 Create the Vite project skeleton in `package.json`, `vite.config.js`, `index.html`, `src/main.js`, `src/styles/main.css`, `.gitignore`, and the reserved `public/assets/{cars,tracks,backgrounds,textures,barriers,effects,audio,fonts}/` folders; set `"type": "module"`, `base: './'`, and scripts `dev`, `build`, `preview`, `test`, and `test:e2e` per `plan.md` Phase 1. [FR-001]
- [X] T002 Add dev-only dependencies and test configuration in `package.json`, `vite.config.js`, and `playwright.config.js` for Vitest (Node environment) and Playwright Chromium with a Vite `webServer` and `?e2e=1` base URL; keep runtime dependencies at zero per `plan.md` Technical Context. [FR-001]

**Checkpoint**: `npm run dev` serves the shell and `npm test` / `npm run test:e2e` can start without project code errors.

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Centralized configuration, core loop/state/render/input/save infrastructure, shared rule systems (economy, progression, garage, upgrades), track pipeline, waypoint/object helpers, UI shell, and the minimal navigation needed before any user story.

**⚠️ CRITICAL**: No user-story work begins until this phase is complete.

### Configuration

- [X] T003 [P] Implement `src/config/gameplay.js` and `src/config/settings.js` with the exact defaults from `contracts/config-contract.md` §3 and §10; implement `data-model.md` `DefaultSettings.masterVolume`, `DefaultSettings.musicVolume`, `DefaultSettings.sfxVolume`, `DefaultSettings.musicEnabled`, `DefaultSettings.sfxEnabled`, `DefaultSettings.difficulty` and the `GameplayConstants` group (world, fixed step, car, physics, nitro, damage, countdown, race defaults). [FR-005, FR-041, FR-043, FR-054, SC-009, SC-013]
- [X] T004 [P] Implement `src/config/vehicles.js` and `src/config/upgrades.js` with the five vehicles, **six separate upgrade categories** (`engine`, `tires`, `handling`, `brakes`, `nitro`, `boost` — labels Engine, Tires, Handling, Brakes, Nitro, Boost Capacity), four purchasable levels, costs, effect constants (Nitro `nitro.upgradeCapacityPerLevel` = +15% capacity per level; Boost Capacity `boost.upgradePowerPerLevel` = +5% boost power per level applied to the excess over 1.0 of both boost multipliers), and unlock requirements from `contracts/config-contract.md` §4–§5; implement `data-model.md` `VehicleDefinition.id`, `VehicleDefinition.name`, `VehicleDefinition.description`, `VehicleDefinition.palette`, `VehicleDefinition.unlock`, `VehicleDefinition.maxSpeed`, `VehicleDefinition.acceleration`, `VehicleDefinition.handling`, `VehicleDefinition.braking`, `VehicleDefinition.nitroCapacity` and `UpgradeDefinition.id`, `UpgradeDefinition.label`, `UpgradeDefinition.maxLevel`, `UpgradeDefinition.costs`, and distinct effect constants for all six categories. [FR-035, FR-038, FR-039, FR-042, SC-008]
- [X] T005 [P] Implement `src/config/economy.js`, `src/config/progression.js`, and `src/config/ai.js` with rivals, the Nova Championship definition, reward tables, difficulty multipliers, XP thresholds, level rewards, and Easy/Normal/Hard presets from `contracts/config-contract.md` §6–§8; implement `data-model.md` `RivalDefinition.id`, `RivalDefinition.name`, `RivalDefinition.vehicleId`, `DifficultyPreset.speedFactor`, `DifficultyPreset.corneringFactor`, `DifficultyPreset.steeringGain`, `DifficultyPreset.lookAheadFactor`, `DifficultyPreset.avoidanceSkill`, `DifficultyPreset.recoveryDelay`, `DifficultyPreset.mistakeRate`, `ChampionshipDefinition.id`, `ChampionshipDefinition.name`, `ChampionshipDefinition.events`, `ChampionshipDefinition.laps`, `ChampionshipDefinition.defaultDifficulty`, `ChampionshipDefinition.points`, `ChampionshipDefinition.coinRewards`, `ChampionshipDefinition.xpRewards`, and `RewardTables`. [FR-012, FR-013, FR-014, FR-015, FR-026, FR-028, FR-032, FR-033, SC-003, SC-007, SC-008]
- [X] T006 Implement `src/config/index.js` aggregating and freezing every config domain as named exports and applying the gated `?e2e=1` `window.__RACE_TEST_OVERRIDES__` whitelist merge from `contracts/config-contract.md` §2; tests in `tests/systems/configIntegrity.test.js` cover frozen exports and non-track config integrity including all `upgrade` categories. [FR-001, FR-038, SC-008]

### Core Services and UI Manager

- [X] T007 [P] Implement `src/core/EventBus.js` with synchronous `on`, `off`, and `emit`, stable listener isolation, and the event names in `contracts/module-contracts.md` §2. [FR-052, FR-053]
- [X] T008 [P] Implement `src/core/GameState.js` as the frozen 11-value `GameState` enum and the complete transition table with `canTransition`; encode the one-base-state invariant, overlay stack rules, and `data-model.md` `GameState` / `contracts/ui-contract.md` §1 transitions. [FR-046, FR-051, SC-012]
- [X] T009 [P] Implement `src/core/GameLoop.js` with `requestAnimationFrame`, delta-time clamping at 0.05 s, fixed 1/120 s steps capped at six per frame, one render per frame, `pause()`, `resume()`, `start()`, `stop()`, and a deterministic `frame()` test seam; prevent duplicate loops. [FR-004, FR-007, SC-014]
- [X] T010 [P] Implement `src/core/Renderer.js` with one responsive canvas, DPR cap at 2, fit-contain 1600×1000 world scaling, immediate redraw on resize, layer registration/ordering, and the fixed-camera coordinate system from `research.md` R-02/R-03. [FR-002, FR-003, FR-004, SC-001, SC-014]
- [X] T011 [P] Implement `src/core/AssetLoader.js` with cached static track layers, track previews, procedural car sprites, and shared patterns; expose preload/clear/get APIs and keep all caches off the per-frame allocation path. [FR-002, FR-004, FR-011, SC-014]
- [X] T012 [P] Implement `src/input/InputManager.js` with W/Up, S/Down, A/Left, D/Right, Space, and Escape bindings; simultaneous key tracking, auto-repeat suppression, blur/visibility release, mapped-key `preventDefault`, and the `escape:requested` event from `contracts/module-contracts.md` §7. [FR-005, FR-006, FR-023]
- [X] T013 Implement `src/ui/UIManager.js` with the `{ mount, onShow, onHide, refresh }` screen contract, screen registry, base-screen switching from `state:changed`, overlay stack, shared confirm dialog, toast queue, focus/inert management, and Escape overlay precedence; implement `data-model.md` navigation session fields `modeContext`, `trackSelectionMode`, `trackSelectionBackState`, `selectedTrackId`, `garageFocusedVehicleId`, `overlayStack`, `confirm`, `toast`, `lastResult`, `lastRaceContext`, and `autopilotEnabled`. [FR-046, FR-051, SC-012]

### Track Pipeline, Track Objects, and Waypoints

- [X] T014 [P] Implement `src/tracks/TrackData.js` with all five data-only track definitions and `data-model.md` `TrackDefinition.id`, `TrackDefinition.name`, `TrackDefinition.description`, `TrackDefinition.difficulty`, `TrackDefinition.unlockLevel`, `TrackDefinition.theme`, `TrackDefinition.world`, `TrackDefinition.roadWidth`, `TrackDefinition.centerline`, `TrackDefinition.checkpointCount`, `TrackDefinition.grid`, `TrackDefinition.obstacles`, `TrackDefinition.decorations` from `contracts/config-contract.md` §9. [FR-009, FR-010, FR-011, SC-003]
- [X] T015 [P] Implement `src/entities/TrackObject.js` with the obstacle and decoration factory/helpers consumed by `TrackManager`, `TrackRenderer`, and `TrackCollision` per `contracts/module-contracts.md` §4; keep obstacle shapes collidable and off-road and decoration draw-data layer-tagged with no rendering or physics imports. [FR-002, FR-008, FR-009]
- [X] T016 [P] Implement `src/ai/WaypointSystem.js` with `buildWaypoints(builtTrack)` returning ordered closed-loop waypoints `{ index, x, y, tangentX, tangentY, arcLength, curvature, speedLimit, lateralOffset }`, `getLookAheadWaypoint`, and `findNearestWaypoint` per `contracts/module-contracts.md` §4; `speedLimit` derives from curvature and lateral grip/turn config. [FR-013, FR-015, SC-003]
- [X] T017 Implement `src/tracks/TrackManager.js` with the smooth closed-centerline build pipeline, arc-length samples, wall segments, ordered gates, six grid slots, waypoints via `WaypointSystem.buildWaypoints`, obstacle/decoration normalization via `TrackObject.js`, caching, and previews; implement `data-model.md` `BuiltTrack.id`, `BuiltTrack.definition`, `BuiltTrack.world`, `BuiltTrack.roadWidth`, `BuiltTrack.samples`, `BuiltTrack.lapLength`, `BuiltTrack.leftWallSegments`, `BuiltTrack.rightWallSegments`, `BuiltTrack.gates`, `BuiltTrack.gridSlots`, `BuiltTrack.waypoints`, `BuiltTrack.obstacles`, `BuiltTrack.decorations`, `BuiltTrack.staticLayer`, `BuiltTrack.preview`, plus gate fields `index`, `kind`, `a`, `b`, `forward`, `arcLength`, `width` and waypoint fields `index`, `x`, `y`, `tangentX`, `tangentY`, `arcLength`, `speedLimit`, `lateralOffset`. [FR-009, FR-011, FR-013, FR-017, SC-003, SC-004]
- [X] T018 [P] Implement `src/tracks/TrackCollision.js` with shared nearest-centerline projection, road-containment, wall-segment closest-point, obstacle penetration, and swept gate queries used by physics, AI, and checkpoints; keep all geometry read-only from `BuiltTrack` and operate on the normalized obstacle shape fields (`shape`, `x`, `y`, `radius`/`width`/`height`, `kind`) in `BuiltTrack.obstacles`. [FR-008, FR-018, SC-004]

### Save Manager Core and Shared Rule Systems (Tests First)

- [X] T019 Implement `src/systems/SaveManager.js` core: injected storage/clock, `top-down-racing.save` key, default document creation including all six upgrade keys, version guard, JSON parse, structural load/save, deep-copy snapshot, and safe fallback when storage is missing; implement `data-model.md` `SaveData.version`, `SaveData.player`, `SaveData.garage`, `SaveData.tracks`, `SaveData.championship`, `SaveData.records`, `SaveData.transactions`, `SaveData.claimedRewards`, `SaveData.settings`, `PlayerProfile.coins`, `PlayerProfile.xp`, `PlayerProfile.level`, `PlayerProfile.totalRaces`, `PlayerProfile.totalWins`, `GarageState.ownedCars`, `GarageState.selectedCar`, `GarageState.upgrades`, `GarageState.damage`, `UpgradeLevels.engine`, `UpgradeLevels.tires`, `UpgradeLevels.handling`, `UpgradeLevels.brakes`, `UpgradeLevels.nitro`, `UpgradeLevels.boost`, and `Settings.masterVolume`, `Settings.musicVolume`, `Settings.sfxVolume`, `Settings.musicEnabled`, `Settings.sfxEnabled`, `Settings.difficulty`. [FR-055, FR-056, SC-011]
- [X] T020 [P] Write `tests/systems/economyManager.test.js` for every reward component (Circuit completion/laps/win difficulty rounding, Time Trial first/completion/best lap, championship final, level-up, repair), `spendCoins` validation, transaction ledger, `claimedRewards` idempotency, and balance invariants. [FR-028, FR-030, FR-031, SC-006]
- [X] T021 [P] Write `tests/systems/progressionManager.test.js` for XP threshold formula and cumulative values, multi-level awards, level-up coins, track/vehicle unlocks, total races/wins (no Time Trial wins), idempotency, and derived level normalization. [FR-032, FR-033, FR-034, SC-007]
- [X] T022 [P] Write `tests/systems/garageManager.test.js` for ownership, starter selection, purchase/refusal, level grants, selection persistence, damage/repair cost/refusal, and save integration. [FR-035, FR-036, FR-037, FR-045, SC-008, SC-010]
- [X] T023 [P] Write `tests/systems/upgradeManager.test.js` for effective/display stat formulas across all six categories (`engine`, `tires`, `handling`, `brakes`, `nitro`, `boost`) and damage, distinct Nitro capacity vs Boost Capacity power effects, per-vehicle category levels, current/next previews, exact costs, max-level/insufficient refusal, and measurable stat deltas. [FR-038, FR-039, FR-042, SC-008]
- [X] T024 Implement `src/systems/EconomyManager.js` with `getCoins`, `hasClaimed`, idempotent `awardCoins`, validated `spendCoins`, `getTransactions`, and all pure reward calculators from `contracts/config-contract.md` §6 (Circuit/Championship race rewards, Time Trial first/completion/best-lap rewards, championship final rewards, level-up rewards, repair cost); implement `data-model.md` `CoinTransaction.id`, `CoinTransaction.type`, `CoinTransaction.amount`, `CoinTransaction.category`, `CoinTransaction.refId`, `CoinTransaction.balanceAfter`, `CoinTransaction.timestamp`, `claimedRewards`, and `RewardEntry.category`, `RewardEntry.amount`, `RewardEntry.refId`; no internal save calls. [FR-028, FR-029, FR-030, FR-031, SC-006]
- [X] T025 Implement `src/systems/GarageManager.js` with ownership, coin purchase, `grantVehicleForLevel`, selection, damage, repair cost/refusal, and save-at-boundary behavior; implement `data-model.md` `GarageState.ownedCars`, `GarageState.selectedCar`, `GarageState.upgrades`, `GarageState.damage`; every owned vehicle has six-category upgrade levels and damage entries. [FR-035, FR-036, FR-037, FR-045, SC-008, SC-010]
- [X] T026 Implement `src/systems/ProgressionManager.js` with cumulative XP thresholds, `levelForXp`, `cumulativeXpForLevel`, `xpForLevel`, `getLevelProgress`, idempotent multi-level `addXp` (awards `level:<n>` coins, tracks/vehicle unlocks via `GarageManager.grantVehicleForLevel` and `tracks.unlocked`), and `recordRaceOutcome`; implement `PlayerProfile.coins`, `PlayerProfile.xp`, `PlayerProfile.level`, `PlayerProfile.totalRaces`, `PlayerProfile.totalWins`. [FR-032, FR-033, FR-034, SC-007]
- [X] T027 Implement `src/systems/UpgradeManager.js` with `computeEffectiveStats` (config §4.1: `nitroCapacity` depends only on `nitro` level; `nitroPower` depends only on `boost` level), `getDisplayStats` (config §4.2 including Nitro boost seconds and Boost power percentage), `getUpgradePreview` for all six categories, and validated `purchaseUpgrade` via `GarageManager` + `EconomyManager`; implement `data-model.md` `UpgradeLevels.engine`, `UpgradeLevels.tires`, `UpgradeLevels.handling`, `UpgradeLevels.brakes`, `UpgradeLevels.nitro`, `UpgradeLevels.boost`, `EffectiveStats.maxSpeed`, `EffectiveStats.acceleration`, `EffectiveStats.braking`, `EffectiveStats.handlingBase`, `EffectiveStats.grip`, `EffectiveStats.turnRate`, `EffectiveStats.nitroCapacity`, `EffectiveStats.nitroPower`. [FR-038, FR-039, FR-042, SC-008]

### Composition Root and Minimal Shell

- [X] T028 Implement `src/core/GameEngine.js` as the composition root: construct the foundational systems with injection (`SaveManager`, `EconomyManager`, `GarageManager`, `ProgressionManager`, `UpgradeManager` and later-added managers), `init()` (load save, build/cache assets, mount UI), `start()`, `changeState(next, payload)`, overlay/escape routing, and the base `getState()` / `getSnapshot()` APIs; wire `src/main.js` to boot only after DOM ready and expose the gated `window.__racingGame` debug API from `contracts/module-contracts.md` §3. Audio unlock listeners are added with the AudioManager in US9. [FR-001, FR-046, FR-051, FR-055, SC-012]
- [X] T029 [P] Implement `src/ui/MainMenu.js` as the initial real-data screen: logo/title and saved coin/level/XP readouts; expose only destinations currently backed by implemented behavior (hide each entry until its phase supplies a real action; never render inert or coming-soon placeholders), and every visible entry calls a real engine action. [FR-047, FR-051, SC-012]
- [X] T030 [P] Implement `src/ui/ModeSelection.js` and `src/ui/TrackSelection.js` as the minimal real navigation shell with `data-testid` values from `contracts/ui-contract.md`; render only controls backed by available behavior, hiding destinations whose mode or action is unavailable in this phase; structural disabled states (locked tracks once lock state exists) require a visible reason. [FR-009, FR-048, FR-051, SC-012]
- [X] T031 [P] Add foundational tests in `tests/core/core.test.js`, `tests/systems/configIntegrity.test.js`, and `tests/systems/saveManager.test.js` for the 11-state enum/transition table, `EventBus`, fixed-step loop determinism, non-track config integrity (five vehicles, six upgrade categories), default save shape with all six upgrade keys, version guard, basic normalization, and storage injection. [FR-005, FR-038, FR-055, FR-056, SC-008, SC-011]
- [X] T032 Add the initial Playwright boot smoke to `tests/browser/navigation-and-screens.spec.js`: page loads without console/page errors, canvas and UI root exist, Main Menu renders saved defaults, and only implemented destinations are visible. [FR-001, FR-047, SC-012]

**Checkpoint**: Foundation ready — configuration (six upgrade categories), core services, shared economy/progression/garage/upgrade systems, track pipeline with `TrackObject.js` and waypoints, save shell, and minimal navigation exist; all foundational tests pass and user stories can begin.

---

## Phase 3: User Story 1 — Drive a Car on the Industrial Circuit (Priority: P1) 🎯 MVP

**Goal**: Deliver a drivable, collidable, smoothly rendered top-down car on the reference-style Industrial Circuit, reachable from the real Main Menu.

**Independent Test**: Start a drivable Industrial Circuit session with one vehicle; verify the full circuit and car scale to the window, all six controls respond (including simultaneous presses), physics include momentum and speed-dependent steering, barriers and central obstacles block the car, resizing keeps the circuit visible, and focus loss releases held keys.

### Tests for User Story 1

- [X] T033 [P] [US1] Write physics and collision tests in `tests/physics/vehiclePhysics.test.js`, `tests/physics/physicsEngine.test.js`, and `tests/physics/collisionSystem.test.js` for acceleration, braking/reverse, friction, momentum, speed-dependent steering, fixed-step determinism, wall/obstacle resolution, and no tunnelling through barriers. [FR-005, FR-006, FR-007, FR-008]
- [X] T034 [P] [US1] Write the initial Playwright driving smoke in `tests/browser/driving-and-circuit.spec.js`: start Industrial Circuit from visible controls, drive with W/Arrow keys, steer, brake, reverse, collide with a barrier and obstacle, resize, and blur the window; assert no page errors and no stuck inputs. [FR-002, FR-003, FR-005, FR-006, FR-007, FR-008]

### Implementation for User Story 1

- [X] T035 [US1] Implement `src/entities/Vehicle.js` and `src/entities/PlayerCar.js` with shared runtime fields and the player control surface; construct the player car from the selected vehicle, six-category upgrade levels and saved damage through `GarageManager`/`UpgradeManager`; implement `data-model.md` `Vehicle.id`, `Vehicle.competitorId`, `Vehicle.name`, `Vehicle.vehicleId`, `Vehicle.isPlayer`, `Vehicle.isAI`, `Vehicle.x`, `Vehicle.y`, `Vehicle.angle`, `Vehicle.prevX`, `Vehicle.prevY`, `Vehicle.vx`, `Vehicle.vy`, `Vehicle.speed`, `Vehicle.vLong`, `Vehicle.vLat`, `Vehicle.controls`, `Vehicle.baseDef`, `Vehicle.upgrades`, `Vehicle.damage`, `Vehicle.effectiveStats`, `Vehicle.nitro`, `Vehicle.damageState`, `Vehicle.damageCooldownRemaining`, `Vehicle.nextGateIndex`, `Vehicle.lapsCompleted`, `Vehicle.lapTimesMs`, `Vehicle.currentLapStartMs`, `Vehicle.finished`, `Vehicle.finishTimeMs`, `Vehicle.finishOrder`, `Vehicle.position`, and `Vehicle.raceProgress`. [FR-007, FR-035, FR-040]
- [X] T036 [US1] Implement `src/physics/VehiclePhysics.js` and `src/physics/PhysicsEngine.js` using the shared arcade model from `contracts/config-contract.md` §3.2 and `research.md` R-07: forward/lateral velocity decomposition, acceleration, braking/reverse, friction, lateral grip, speed-dependent turn authority, progressive rotation, and deterministic fixed-step integration. [FR-005, FR-007]
- [X] T037 [US1] Implement `src/physics/CollisionSystem.js` for walls and static obstacles using `src/tracks/TrackCollision.js` and `src/entities/TrackObject.js` shapes: closest-point penetration, push-out, normal-velocity reflection with configured restitution, tangential friction, and collision events `{ aId, bId, impactSpeed, x, y, normalX, normalY, kind }`; cars must never cross outside the drivable circuit. [FR-008]
- [X] T038 [US1] Implement `src/tracks/TrackRenderer.js` for the Industrial Circuit reference identity: dark industrial tiled background, grey asphalt, white inner/outer markings, red-and-white barriers, central obstacles, checkered finish line, and theme-driven cached layers 1–6 plus preview; consume `BuiltTrack` and `TrackObject.js` draw data only, never renderer-specific track duplication. [FR-002, FR-003, FR-011, SC-001]
- [X] T039 [US1] Implement the car-rendering path in `src/entities/Vehicle.js` and `src/core/Renderer.js` layers 7–9: top-down body, windows, wheels, details, palette support, smooth rotation, independent multi-car drawing, and the fit-contain camera; add cached car sprites through `src/core/AssetLoader.js`. [FR-002, FR-003, SC-001]
- [X] T040 [US1] Implement the solo-session slice of `src/racing/RaceManager.js` for an immediate-start Industrial Circuit drive: create `RaceState` with `data-model.md` `RaceState.raceId`, `RaceState.mode`, `RaceState.trackId`, `RaceState.difficulty`, `RaceState.laps`, `RaceState.aiCount`, `RaceState.builtTrack`, `RaceState.vehicles`, `RaceState.playerVehicleId`, `RaceState.status`, `RaceState.elapsedMs`, `RaceState.countdown`, `RaceState.championship`, `RaceState.scored`, `RaceState.isUnscoredRetry`, `RaceState.result`, and `RaceState.nextRace`; place the player on the grid, run the fixed update pipeline for input/physics/collision, and expose snapshots without implementing AI or lap settlement yet. [FR-007, FR-008, FR-040]
- [X] T041 [US1] Wire `src/core/GameEngine.js`, `src/ui/MainMenu.js`, `src/ui/ModeSelection.js`, and `src/ui/TrackSelection.js` so the visible Play path (`main-play` → `mode-circuit-select` → `track-card-industrial-circuit` → `track-start`) starts the solo Industrial Circuit session with `aiCount: 0` for this increment; keep those testids functional, hide destinations whose modes are not part of this increment instead of showing them disabled or inert, and retain structural locked-track blocking with a visible reason once lock state is displayed. [FR-010, FR-040, FR-047, FR-048, FR-051, SC-001, SC-012]
- [X] T042 [US1] Add the minimal race HUD speed/countdown readout in `src/ui/RaceHUD.js` from actual race snapshots, then run `tests/browser/driving-and-circuit.spec.js` and the US1 manual checks; fix all blocking physics, collision, rendering, resize, focus, and console issues before marking US1 complete. [FR-003, FR-020]

**Checkpoint**: US1 is playable and testable independently; the Industrial Circuit, car rendering, controls, physics, collisions, resizing, and focus behavior work end to end.

---

## Phase 4: User Story 2 — Complete a Circuit Race Against AI Opponents (Priority: P2)

**Goal**: Deliver a complete default Circuit race: six cars, 3–2–1–GO countdown, five laps, ordered checkpoint validation, live positions, AI opponents, HUD, pause, results, rewards, and next-race flow.

**Independent Test**: Launch a default Circuit race from the menu and complete it; verify six cars, all frozen through 3/2/1 and released at GO, timer starts at zero at GO, AI cars complete laps without stalling, a skipped checkpoint rejects the lap, positions update, and Results shows final position, total/lap/best times, coins, XP, achievements, and Retry/Next Race/Return to Menu. The economy and progression rule systems used for rewards were completed in Phase 2, so this story adds no dependency on US5.

### Tests for User Story 2

- [X] T043 [P] [US2] Write checkpoint, lap, position, and countdown tests in `tests/racing/checkpointManager.test.js`, `tests/racing/lapManager.test.js`, `tests/racing/positionManager.test.js`, and `tests/racing/countdownManager.test.js` for ordered forward gates, backward/skipped crossings, lap timing, finish order, validated progress ranking, and 3–2–1–GO freeze/release. [FR-015, FR-017, FR-018, FR-019, SC-004, SC-005]
- [X] T044 [P] [US2] Write AI tests in `tests/racing/ai.test.js` for waypoint following via `WaypointSystem`, corner speed reduction, avoidance, recovery, difficulty ordering, no nitro, and deterministic autopilot controls. [FR-013, FR-014, FR-015, SC-003]
- [X] T045 [P] [US2] Write race-flow tests in `tests/racing/raceManager.test.js` for six-car setup, countdown freeze, timer start, AI finish order, player finish, result assembly, `NextRaceInfo`, achievements, coins/XP through the foundational `EconomyManager`/`ProgressionManager`, level-ups, and exactly-once atomic scored settlement. [FR-012, FR-016, FR-017, FR-019, FR-021, FR-022, FR-028, FR-031, FR-032, SC-003, SC-004, SC-005, SC-006, SC-007]
- [X] T046 [P] [US2] Extend `tests/browser/driving-and-circuit.spec.js` to the full default Circuit flow: six-car grid, countdown freeze, HUD regions, AI laps with shortened overrides, checkpoint rejection, pause/resume/restart, Results data and breakdowns, no duplicate rewards on Results reopen/retry, and Easy/Normal/Hard AI completion. [FR-016, FR-017, FR-018, FR-019, FR-020, FR-021, FR-022, FR-023, SC-003, SC-004, SC-005, SC-006, SC-007]
- [X] T047 [US2] Add the explicit SC-001 timed launch-to-first-movement assertion to `tests/browser/driving-and-circuit.spec.js` (same file as T046, after T046 completes): from a fresh profile start timing when navigation begins, click Main Menu `main-play` → `mode-circuit-select` → Industrial Circuit `track-start`, hold W and stop at the first visible vehicle movement; assert elapsed < 30,000 ms and the entire circuit visible at 1280×720 and 2560×1440. [FR-001, FR-003, FR-005, FR-010, FR-047, SC-001]

### Implementation for User Story 2

- [X] T048 [P] [US2] Implement `src/tracks/CheckpointManager.js` with swept ordered gate tests using `BuiltTrack.gates` fields `index`, `kind`, `a`, `b`, `forward`, `arcLength`, `width` and `Vehicle.prevX`/`.prevY`/`.nextGateIndex`; only the expected forward gate advances progress, and gate 0 completes a validated lap only after all checkpoints. [FR-018, SC-004]
- [X] T049 [P] [US2] Implement `src/racing/LapManager.js` for validated lap counting, integer-millisecond lap times, best lap, finish detection, and `Vehicle.lapsCompleted`, `.lapTimesMs`, `.currentLapStartMs`, `.finished`, and `.finishTimeMs`; invalid or backward finish crossings must not count. [FR-018, FR-021, SC-004]
- [X] T050 [P] [US2] Implement `src/racing/PositionManager.js` using the validated-progress formula in `data-model.md` §5.4 and `Vehicle.nextGateIndex`, `.lapsCompleted`, `.raceProgress`, `.finished`, and `.finishOrder`; rank finished cars before unfinished cars and update every vehicle’s `.position`. [FR-019, SC-005]
- [X] T051 [P] [US2] Implement `src/racing/CountdownManager.js` with `start`, `update`, `reset`, and `getSnapshot`, the 3–2–1–GO sequence, `countdown:tick` / `race:go`, frozen physics/nitro/timer during countdown, and GO display handling from `contracts/module-contracts.md` §5. [FR-016, FR-017]
- [X] T052 [P] [US2] Implement `src/entities/AICar.js` with competitor identity and AI runtime state; implement `data-model.md` `Vehicle.rivalId`, `Vehicle.waypointIndex`, `Vehicle.targetWaypointIndex`, `Vehicle.recoveryState`, `Vehicle.stuckTime`, `Vehicle.offRoadTime`, `Vehicle.mistakeOffset`, and `Vehicle.rngSeed`, plus zero upgrades/damage and no nitro. [FR-012, FR-013, SC-003]
- [X] T053 [P] [US2] Implement `src/ai/RacingBehavior.js` as pure steering, corner-speed, avoidance, mistake, stuck/off-road recovery, and difficulty-scaled decision helpers consuming waypoints from `WaypointSystem`. [FR-013, FR-014, SC-003]
- [X] T054 [US2] Implement `src/ai/AIController.js` with Easy/Normal/Hard presets, per-step intents using `WaypointSystem` + `RacingBehavior`, avoidance, recovery, no nitro, and the E2E player-autopilot seam; AI cars must use the same physics, checkpoints, boundaries, and finish rules as the player. [FR-013, FR-014, FR-015, SC-003]
- [X] T055 [US2] Extend `src/racing/RaceManager.js` to the full 6-car/5-lap Circuit flow: spawn rivals on grid slots 1–5 and the player on slot 6, run countdown, AI intents, physics, collisions, checkpoints, laps, positions, timer, finish order, result assembly, pause/restart/abandon behavior, and `data-model.md` `RaceState.raceId`, `RaceState.mode`, `RaceState.trackId`, `RaceState.difficulty`, `RaceState.laps`, `RaceState.aiCount`, `RaceState.builtTrack`, `RaceState.vehicles`, `RaceState.playerVehicleId`, `RaceState.status`, `RaceState.elapsedMs`, `RaceState.countdown`, `RaceState.championship`, `RaceState.scored`, `RaceState.isUnscoredRetry`, `RaceState.result`, and `RaceState.nextRace`. Implement the Circuit scored-settlement path from `data-model.md` §6.3 atomically in memory using the foundational `EconomyManager`/`ProgressionManager`: compute race reward entries, award coins/XP with configured refIds, process level-ups/unlocks, compute achievements, best-lap records and totals (`recordRaceOutcome`), call `SaveManager.save()` exactly once per scored completion, enforce `raceId` idempotency, write nothing for abandoned/unscored attempts, and build `data-model.md` `RaceResult.raceId`, `RaceResult.mode`, `RaceResult.trackId`, `RaceResult.difficulty`, `RaceResult.laps`, `RaceResult.scored`, `RaceResult.isUnscoredRetry`, `RaceResult.championship`, `RaceResult.player`, `RaceResult.standings[]`, `RaceResult.achievements[]`, `RaceResult.rewards`, `RaceResult.levelUps[]`, `RaceResult.newRecords[]`, `RaceResult.unlocks`, `RaceResult.nextRace` and `NextRaceInfo.available`, `NextRaceInfo.mode`, `NextRaceInfo.trackId`, `NextRaceInfo.difficulty`, `NextRaceInfo.label`, `NextRaceInfo.reason`. [FR-012, FR-016, FR-017, FR-019, FR-021, FR-022, FR-028, FR-031, FR-032, FR-055, SC-003, SC-004, SC-005, SC-006, SC-007, SC-011]
- [X] T056 [US2] Implement `src/ui/RaceHUD.js` as Canvas layer 9 with position top-left, timer top-center, lap top-right plus coins/level, nitro bottom-left, speed and damage readouts, coin notifications, countdown/GO, and damage/nitro state styling from `contracts/ui-contract.md` §10; no DOM mutation per frame; read nitro and damage values from vehicle snapshots so the US6 systems can drive them without changing the HUD. [FR-020, FR-029, SC-005]
- [X] T057 [US2] Implement `src/ui/ResultsScreen.js` for Circuit results with final position, total time, every lap time, best lap, coins/XP totals and breakdowns, achievements, level-up rows, new-record notice, Retry, Next Race, Return to Menu, and `NextRaceInfo` availability/reason from `contracts/ui-contract.md` §12. [FR-021, FR-022, FR-029, FR-032, SC-002, SC-006, SC-007, SC-012]
- [X] T058 [US2] Implement `src/ui/PauseMenu.js` with Resume, Restart, Return to Menu confirmation, frozen race state, and Escape handling; omit Settings and Standings until their phases make them functional so no inert controls exist, and ensure every visible control performs its stated action. [FR-023, FR-051, SC-012]
- [X] T059 [US2] Wire `src/ui/ModeSelection.js`, `src/ui/TrackSelection.js`, `src/ui/ResultsScreen.js`, and `src/core/GameEngine.js` for Circuit difficulty selection, `track-start`, Retry, Next Race to the next unlocked track in order, and Return to Menu; keep `results-next-reason` visible when no following race exists and keep destinations unavailable in this phase hidden. [FR-014, FR-016, FR-021, FR-023, FR-024, FR-048, FR-051, SC-002, SC-006, SC-012]
- [X] T060 [US2] Run `tests/browser/driving-and-circuit.spec.js` including the SC-001 timed assertion plus the Circuit unit suites, validate AI completion on Easy/Normal/Hard, fix all race-flow defects, and confirm Results/Retry/reopen cannot duplicate rewards and SC-001 passes under 30 seconds before marking US2 complete. [FR-012, FR-016, FR-021, FR-022, SC-001, SC-003, SC-006]

**Checkpoint**: US2 is playable and testable independently; a complete Circuit race runs from countdown through Results with AI, validated laps, HUD, pause, next-race navigation, exactly-once rewards, and the timed SC-001 launch-to-first-movement check passes. Every tested behavior is implemented by the end of this phase.

---

## Phase 5: User Story 3 — Set Lap Times in Time Trial (Priority: P3)

**Goal**: Deliver solo Time Trial with no AI, running lap timing, lap history, per-track personal records, qualifying-lap rewards, and complete results.

**Independent Test**: Start Time Trial on Industrial Circuit; verify no AI cars, complete the configured laps, and check lap timer/history/best lap, personal record, new-record notice, rewards, and persistence after reload.

### Tests for User Story 3

- [X] T061 [P] [US3] Write `tests/racing/timeTrialManager.test.js` for baseline-record loading, effective-record qualification across multiple laps, qualifying-lap flags, completion detection, new-record data, and independent per-track results. [FR-025, FR-031, SC-002]
- [X] T062 [P] [US3] Write `tests/browser/time-trial.spec.js` for solo grid, no AI, lap HUD, lap history, new-record notice, results, reward-once behavior, reload persistence, and abandoned-run no-reward behavior. [FR-021, FR-022, FR-025, FR-028, FR-031, FR-055, SC-002, SC-006, SC-011]

### Implementation for User Story 3

- [X] T063 [US3] Implement `src/racing/TimeTrialManager.js` with the run baseline, effective record, qualifying lap flags, lap evaluation, and completion data from `data-model.md` §5.6; the effective record starts at the stored best lap (or none) and becomes each qualifying lap that beats it. [FR-025, FR-031]
- [X] T064 [US3] Extend `src/racing/RaceManager.js` for Time Trial: `aiCount: 0`, `scored: true`, configured `laps` (default 3), no difficulty multipliers, no AI, solo grid, lap evaluation through `TimeTrialManager`, and `RaceResult` Time Trial data; implement `RaceState.aiCount`, `RaceState.laps`, `RaceState.scored`, `RaceState.mode`, `RaceState.trackId`, and `RaceState.result`; connect finish to the scored settlement and record path implemented in T066. [FR-021, FR-022, FR-025, FR-028, FR-031, FR-055, SC-002, SC-006, SC-011]
- [X] T065 [US3] Implement Time Trial HUD and results details in `src/ui/RaceHUD.js` and `src/ui/ResultsScreen.js`: current-lap, best-so-far, last-lap lines, all lap times, best lap, new-record status, coins/XP, and Retry/Next Race/Menu actions. [FR-020, FR-021, FR-025, FR-029, SC-002, SC-006]
- [X] T066 [US3] Implement Time Trial rewards, record update, and atomic scored settlement in `src/systems/EconomyManager.js`, `src/systems/SaveManager.js`, and `src/racing/RaceManager.js` with exactly one save per completion; implement `data-model.md` `BestLapRecord.timeMs`, `BestLapRecord.vehicleId`, `BestLapRecord.mode`, `BestLapRecord.achievedAt`, `records.bestLaps`, and the first-completion/qualifying-lap refIds from `contracts/config-contract.md` §6.3. [FR-025, FR-028, FR-031, FR-055, SC-006, SC-011]
- [X] T067 [US3] Wire `src/ui/ModeSelection.js`, `src/ui/TrackSelection.js`, `src/ui/MainMenu.js`, and `src/ui/ResultsScreen.js` for `main-time-trial` selection/start/Retry/Next Race, show per-track best times, and hide destinations whose mode is unavailable in this phase. [FR-025, FR-046, FR-048, FR-051, SC-002, SC-012]
- [X] T068 [US3] Run `tests/browser/time-trial.spec.js` and `tests/racing/timeTrialManager.test.js`, verify lap history, records, exactly-once rewards, reload persistence, and abandoned-run no-reward behavior, then fix all defects before marking US3 complete. [FR-025, SC-002, SC-006, SC-011]

**Checkpoint**: US3 is independently playable; solo Time Trial completes with correct lap history, per-track records, rewards, and results. Every tested behavior is implemented by the end of this phase.

---

## Phase 6: User Story 4 — Compete in a Multi-Race Championship (Priority: P3)

**Goal**: Deliver the Nova Championship with sequential events, points, standings, resume/forfeit, final rewards, exactly-once completion, Main Menu Standings access, and Start New Championship.

**Independent Test**: Start a new championship, complete every event, and verify points by position, leaderboard updates after each event, saved progress/resume, final standings only after the last event, championship rewards granted once, Main Menu Standings access, and Start New Championship from final standings.

### Tests for User Story 4

- [X] T069 [P] [US4] Write `tests/racing/championshipManager.test.js` for run lifecycle, points, standings sorting/tie-breaks, current-event advancement, final rewards, forfeit, resume, start-new-championship behavior, and idempotency. [FR-026, FR-027, FR-031, SC-002, SC-006, SC-007]
- [X] T070 [P] [US4] Write `tests/browser/championship.spec.js` for a shortened three-event run, standings after each event, reload/resume, forfeit confirm/cancel, unscored retry, final standings/rewards once, locked event tracks remaining playable, the Main Menu Standings entry, and Start New Championship from final standings. [FR-026, FR-027, FR-050, FR-051, SC-002, SC-006, SC-012]

### Implementation for User Story 4

- [X] T071 [US4] Implement `src/racing/ChampionshipManager.js` with start/resume/forfeit, event classification, points, derived standings, final-position calculation, and final rewards; implement `data-model.md` `ChampionshipState.active`, `ChampionshipState.lastCompleted`, `ChampionshipRun.runId`, `ChampionshipRun.definitionId`, `ChampionshipRun.difficulty`, `ChampionshipRun.status`, `ChampionshipRun.events`, `ChampionshipRun.currentEventIndex`, `ChampionshipRun.startedAt`, `ChampionshipRun.completedAt`, `ChampionshipRun.finalPosition`, `ChampionshipRun.rewards`, `ChampionshipEvent.index`, `ChampionshipEvent.trackId`, `ChampionshipEvent.laps`, `ChampionshipEvent.status`, `ChampionshipEvent.classification`, and `ClassificationEntry.competitorId`, `ClassificationEntry.position`, `ClassificationEntry.points`, `ClassificationEntry.totalTimeMs`. [FR-026, FR-027, FR-031, SC-002, SC-006, SC-007]
- [X] T072 [US4] Extend `src/racing/RaceManager.js` for championship events: `RaceState.championship`, `RaceState.scored`, `RaceState.isUnscoredRetry`, event classification, final-event detection, and unscored practice retries that write no save, rewards, standings, or records; scored settlement delegates classification and final rewards to `ChampionshipManager`, with atomic single-save persistence completed and verified in T077. [FR-012, FR-015, FR-016, FR-022, FR-026, FR-027, FR-031, FR-055, SC-002, SC-004, SC-006, SC-011]
- [X] T073 [US4] Implement `src/ui/ChampionshipStandings.js` as the overlay and `CHAMPIONSHIP_RESULTS` final screen: leaderboard rows, points, completed/upcoming events, final standings, rewards, Return to Menu, and `standings-new-championship` wired to `GameEngine.startNewChampionshipFromResults()`; implement that method in `src/core/GameEngine.js` so a new run uses the current `settings.difficulty`, clears `championship.lastCompleted`, and starts at event 1. [FR-046, FR-050, FR-051, SC-002, SC-012]
- [X] T074 [US4] Add the `main-standings` entry to `src/ui/MainMenu.js`, visible only when `championship.active` or `championship.lastCompleted` exists and opening the `CHAMPIONSHIP_STANDINGS` overlay; add `pause-standings` to `src/ui/PauseMenu.js` for championship races and wire both through `src/ui/UIManager.js` and `src/core/GameEngine.js` without replacing the active base state. [FR-047, FR-050, FR-051, SC-012]
- [X] T075 [US4] Implement championship controls in `src/ui/ModeSelection.js`: start, resume, forfeit confirmation, difficulty selection synced to and persisted in `Settings.difficulty`, championship summary, and Standings entry; championship event tracks must be playable regardless of free-play unlock state. [FR-014, FR-026, FR-027, FR-046, FR-048, FR-051, SC-002, SC-012]
- [X] T076 [US4] Implement championship Results behavior in `src/ui/ResultsScreen.js` and `src/core/GameEngine.js`: View Standings, Next Race to the next official event, Final Standings on the final event (including an unscored retry of that final event), unscored-retry notice, and Retry rules; implement `NextRaceInfo.available`, `NextRaceInfo.mode`, `NextRaceInfo.trackId`, `NextRaceInfo.difficulty`, `NextRaceInfo.label`, and `NextRaceInfo.reason`. [FR-021, FR-026, FR-027, FR-050, FR-051, SC-002, SC-012]
- [X] T077 [US4] Complete and verify championship persistence after each scored event and final rewards exactly once through `src/systems/SaveManager.js`, `src/systems/EconomyManager.js`, and `src/systems/ProgressionManager.js`; implement `ChampionshipRun.rewards`, `ChampionshipState.active`, `ChampionshipState.lastCompleted`, and the `championship:<runId>:final` / `:final:xp` refIds. [FR-026, FR-028, FR-031, FR-055, SC-006, SC-007, SC-011]
- [X] T078 [US4] Run `tests/browser/championship.spec.js` and `tests/racing/championshipManager.test.js`, validate resume after reload, forfeit cancel/confirm, final rewards once, event-track playability, Main Menu Standings, and Start New Championship; fix all defects before marking US4 complete. [FR-026, FR-027, FR-050, SC-002, SC-006, SC-012]

**Checkpoint**: US4 is independently playable; a championship can be started, resumed, completed, reviewed, and rewarded exactly once, with working Main Menu Standings and Start New Championship. Every tested behavior is implemented by the end of this phase.

---

## Phase 7: User Story 5 — Earn Coins, Gain XP and Level Up (Priority: P4)

**Goal**: Deliver the complete player-facing coin/XP/level loop: profile totals, Results breakdowns, level-up notifications, unlock notices, and idempotent presentation derived from the shared managers and settlements delivered earlier.

**Independent Test**: With a fresh profile, complete a race and verify Results coins/XP match the balance/profile exactly; reopen Results and retry without duplicate awards; cross an XP threshold and verify level-up/unlock notices; reload and verify all values persist. The economy, progression and settlement rules are already implemented in Phases 2 and 4–6, so this story tests only its profile and presentation surfaces.

### Tests for User Story 5

- [X] T079 [US5] Write the profile/reward portions of `tests/browser/garage-and-progression.spec.js`: fresh profile, race rewards, Results breakdown, level-up notice, unlock notice, profile totals/best laps, reload persistence, and no duplicate rewards on reopen/retry. [FR-028, FR-029, FR-032, FR-034, SC-006, SC-007, SC-012]

### Implementation for User Story 5

- [X] T080 [US5] Implement `src/ui/PlayerProfile.js` with level, XP, XP to next level, total races, total wins, best lap times, and total coins from saved data; add the profile overlay entry and Back navigation. [FR-034, FR-046, FR-051, SC-012]
- [X] T081 [US5] Update `src/ui/MainMenu.js` and `src/ui/ResultsScreen.js` with real coin/level/XP summaries, reward breakdowns, level-up notifications, unlock notices, and achievement labels; keep all values derived from saved state and `RaceResult`, never from UI-local counters. [FR-029, FR-032, FR-033, FR-034, FR-047, SC-006, SC-007, SC-012]
- [X] T082 [US5] Wire `main-profile`, `main-level`, `main-xp`, and `main-coins` in `src/ui/MainMenu.js` plus the Player Profile overlay in `src/ui/UIManager.js` and `src/core/GameEngine.js`, preserving the active base state on close. [FR-034, FR-046, FR-047, FR-051, SC-012]
- [X] T083 [US5] Verify cross-mode reward and XP presentation for Circuit, Time Trial, and Championship, including level-up coin rows, track/vehicle unlock notices, achievement labels, profile totals, and exactly-once behavior on Results reopen and retry. [FR-028, FR-031, FR-032, FR-033, SC-006, SC-007]
- [X] T084 [US5] Run the profile/reward portions of `tests/browser/garage-and-progression.spec.js` and the relevant unit suites, fix all presentation defects, and confirm every US5 test exercises only functionality already delivered before marking US5 complete. [FR-028, FR-029, FR-031, FR-032, FR-034, SC-006, SC-007, SC-012]

**Checkpoint**: US5 is independently testable; race rewards, XP, levels, unlocks, profile totals, and idempotency are correctly presented across reloads and retries. Every tested behavior is implemented by the end of this phase.

---

## Phase 8: User Story 6 — Use Nitro Boost and Manage Damage (Priority: P5)

**Goal**: Deliver functional nitro boost and collision damage with HUD feedback, visual states, capped performance penalties, freeze rules, and damage persistence at scored settlement.

**Independent Test**: Race with nitro and verify Space boosts only while energy remains, drains/recharges with the configured delay, freezes while paused/counting down, and scales with the Nitro and Boost Capacity upgrades; collide repeatedly and verify damage rises, visuals and HUD update, a fully damaged car remains drivable, and damage persists after a scored race until repaired.

### Tests for User Story 6

- [X] T085 [P] [US6] Write `tests/systems/nitroSystem.test.js` for activation, drain, recharge delay, capacity, empty-meter refusal, pause/countdown freeze, capacity scaling from the `nitro` upgrade, power scaling from the `boost` upgrade, player-only behavior, and events. [FR-041, FR-042, SC-009]
- [X] T086 [P] [US6] Write `tests/systems/damageSystem.test.js` for every collision event, minimum/scaled damage, per-vehicle cooldown, car-car damage to both cars, 0..100 clamping, rounded damage-state thresholds, capped handling/speed penalties, no immobilization, and damage events. [FR-043, FR-044, SC-010]
- [X] T087 [P] [US6] Write `tests/browser/nitro-damage.spec.js` for boost effects/HUD, empty-meter refusal, collision damage and state visuals, 100%-damage drivability, damage persistence after a scored race, and no damage persistence for an abandoned run or unscored retry. [FR-041, FR-042, FR-043, FR-044, FR-055, SC-009, SC-010, SC-011]

### Implementation for User Story 6

- [X] T088 [US6] Implement `src/systems/NitroSystem.js` with energy `[0, effectiveCapacity]`, drain/recharge, 0.75 s recharge delay, active state, boost multipliers, freeze outside `RACING`, player-only behavior, and events; capacity comes from the `nitro` upgrade and power from the `boost` upgrade through `EffectiveStats`. [FR-041, FR-042, SC-009]
- [X] T089 [US6] Implement `src/systems/DamageSystem.js` with `computeDamageForImpact`, cooldowns, cumulative `0..100` damage, rounded damage-state thresholds, capped handling/speed penalties, no immobilization, and `damage:changed` events. [FR-043, FR-044, SC-010]
- [X] T090 [US6] Integrate nitro and damage into `src/physics/PhysicsEngine.js`, `src/physics/CollisionSystem.js`, `src/racing/RaceManager.js`, `src/ui/RaceHUD.js`, and `src/entities/Vehicle.js`: boost application, collision damage, damage penalties, visual states, nitro/damage HUD readouts, effects, and events. [FR-020, FR-041, FR-042, FR-043, FR-044, SC-009, SC-010]
- [X] T091 [US6] Persist the player's runtime damage to `garage.damage[selectedCar]` at scored settlement in `src/racing/RaceManager.js` through `src/systems/SaveManager.js`; abandoned races and unscored championship retries must write no damage or save data. [FR-043, FR-055, SC-010, SC-011]
- [X] T092 [US6] Run `tests/systems/nitroSystem.test.js`, `tests/systems/damageSystem.test.js`, and `tests/browser/nitro-damage.spec.js`; verify freeze rules, upgrade scaling, maximum-damage drivability, and persistence, then fix all defects before marking US6 complete. [FR-041, FR-042, FR-043, FR-044, SC-009, SC-010, SC-011]

**Checkpoint**: US6 is independently playable; nitro and damage are fully functional, visually communicated, drivable at maximum damage, and persisted until repaired. Every tested behavior is implemented by the end of this phase; repair UI follows in US7.

---

## Phase 9: User Story 7 — Collect, Upgrade and Repair Vehicles in the Garage (Priority: P5)

**Goal**: Deliver the five-vehicle garage and vehicle-selection UI, six-category upgrades with previews and refusals, damage repair, Titan/level unlocks, and on-track effects from the selected vehicle and upgrades.

**Independent Test**: From earned coins, buy a vehicle, select it, upgrade each of the six categories from 0 to 4, verify current/next stats and exact costs, trigger refusals without state changes, repair damage, verify the selected vehicle and upgrades measurably affect a race, and reload to confirm persistence.

### Tests for User Story 7

- [X] T093 [US7] Write the full garage/upgrade/repair flow in `tests/browser/garage-and-progression.spec.js`: fresh roster, purchase/refusal, selection, each of the six categories 0→4, current/next stats, exact coin deduction, max-level/insufficient-funds refusal, damage repair, Titan unlock, on-track effects, and reload persistence. [FR-035, FR-036, FR-037, FR-038, FR-039, FR-040, FR-045, SC-008, SC-010, SC-011]

### Implementation for User Story 7

- [X] T094 [US7] Implement `src/ui/GarageUI.js` with the five-vehicle roster, preview, owned/locked state, current/next stat bars, six upgrade rows in order `engine`, `tires`, `handling`, `brakes`, `nitro`, `boost` with distinct Nitro capacity vs Boost power current/next display, repair cost/state, purchase/select/repair/upgrade actions, inline refusals, and all `data-testid` hooks from `contracts/ui-contract.md` §9. [FR-037, FR-038, FR-039, FR-045, SC-008, SC-010]
- [X] T095 [US7] Implement `src/ui/VehicleSelection.js` with owned/locked cards, previews, statistics, select/buy actions, refusal messages, and `vehicle-*` testids. [FR-036, FR-037, FR-040, FR-049, SC-008]
- [X] T096 [US7] Wire `main-garage` and `main-car-selection` in `src/ui/MainMenu.js` and connect the Garage and Vehicle Selection screens through `src/ui/UIManager.js` and `src/core/GameEngine.js`. [FR-046, FR-047, FR-049, FR-051, SC-012]
- [X] T097 [US7] Verify and finalize integration of the selected vehicle, six-category upgrade levels, and saved damage into race car construction in `src/racing/RaceManager.js` and `src/core/GameEngine.js` now that the Garage and Vehicle Selection UI are live; add regression assertions that upgrades measurably change max speed, acceleration, braking, grip/turn rate, nitro capacity, and boost power on track. [FR-035, FR-038, FR-040, SC-008, SC-010]
- [X] T098 [US7] Implement Titan’s level-3 unlock, coin vehicle prices, level requirements, repair UI/cost (`ceil(damage) × 2`), zero-damage refusal, and persistence in `src/ui/GarageUI.js`, `src/ui/VehicleSelection.js`, `src/systems/GarageManager.js`, and `src/systems/SaveManager.js`. [FR-033, FR-036, FR-037, FR-045, SC-008, SC-010]
- [X] T099 [US7] Run `tests/browser/garage-and-progression.spec.js` and the garage/upgrade unit suites, verify exact coin deduction, refusal states, selection persistence, on-track upgrade effects, Titan unlock, and damage repair, then fix all defects before marking US7 complete. [FR-035, FR-037, FR-038, FR-039, FR-040, FR-045, SC-008, SC-010, SC-011]

**Checkpoint**: US7 is independently testable; from earned coins a player can buy/select/upgrade all six categories and repair damage through working UI, refusals leave state unchanged, and upgrades measurably change race performance and persist after reload. Every tested behavior is implemented by the end of this phase.

---

## Phase 10: User Story 9 — Control Audio and Settings (Priority: P6)

**Goal**: Deliver procedural Web Audio SFX/music, gesture-gated startup, independent volume/toggle controls, Settings access from both the Main Menu and Pause Menu, and persistence.

**Independent Test**: Load the game without interaction and confirm silence; interact and confirm menu music; adjust master/music/SFX volumes and toggles and verify only the intended category changes; enter races and confirm engine/braking/collision/nitro/countdown/GO/completion SFX and context music; open Settings from the Main Menu and from Pause with the race frozen; reload and verify settings persist.

### Tests for User Story 9

- [X] T100 [P] [US9] Write `tests/systems/audioManager.test.js` with a mock AudioContext factory for unlock gating, buses, volumes/toggles, engine/braking/collision/nitro/countdown/GO/completion SFX, three music contexts, lookahead sequencing, and disposal. [FR-052, FR-053, FR-054, SC-013]
- [X] T101 [P] [US9] Write the audio/settings portions of `tests/browser/persistence-and-settings.spec.js`: silence before gesture, menu music after gesture, independent volume/toggle behavior, racing/championship music context, Settings from Main Menu and Pause with the race frozen, and settings persistence after reload. [FR-052, FR-053, FR-054, FR-055, SC-011, SC-013]

### Implementation for User Story 9

- [X] T102 [US9] Implement `src/systems/AudioManager.js` with first-gesture unlock, persistent buses (music/SFX/master), synthesized engine/braking/collision/nitro/countdown/GO/completion effects, three lookahead-sequenced music loops, context switching, volume/toggle application, and `dispose()`; no AudioContext or sound before `unlock()`. [FR-052, FR-053, FR-054, SC-013]
- [X] T103 [US9] Implement `src/ui/SettingsMenu.js` with master/music/SFX volume sliders, music/SFX toggles, immediate application, visible values, and persistence through `SaveManager`; implement `Settings.masterVolume`, `Settings.musicVolume`, `Settings.sfxVolume`, `Settings.musicEnabled`, and `Settings.sfxEnabled`. [FR-054, FR-055, SC-011, SC-013]
- [X] T104 [US9] Wire `src/ui/MainMenu.js`, `src/ui/PauseMenu.js`, and `src/core/GameEngine.js` so `main-settings` and `pause-settings` open Settings as an overlay, audio unlock listeners fire once on the first gesture, and every visible control has a real effect. [FR-046, FR-047, FR-051, FR-054, SC-012, SC-013]
- [X] T105 [US9] Implement music context switching and mute behavior in `src/systems/AudioManager.js` and `src/core/GameEngine.js` for menu, racing, championship, pause, results, and final standings; ensure toggles silence only their category. [FR-053, FR-054, SC-013]
- [X] T106 [US9] Run `tests/browser/persistence-and-settings.spec.js` and the audio unit suite, verify no audio before gesture, independent volume/toggle behavior, Settings from both entries, and persistence, then fix all defects before marking US9 complete. [FR-052, FR-053, FR-054, SC-013]

**Checkpoint**: US9 is independently testable; audio starts only after a gesture, Settings opens from the Main Menu and Pause Menu, and settings are functional, independent, and persistent. Every tested behavior is implemented by the end of this phase.

---

## Phase 11: User Story 10 — Save, Restore and Reset Progress (Priority: P6)

**Goal**: Deliver complete SaveData validation/recovery/migration, atomic persistence of every progression category, reset confirmation, and graceful save-failure behavior.

**Independent Test**: Play, purchase, upgrade, damage, set a record, change settings, and advance a championship; reload and compare all values. Blank/corrupt/partial/newer saves start safely. Reset Cancel changes nothing; Reset Confirm restores fresh defaults. Closing mid-race awards nothing and preserves previous progress.

### Tests for User Story 10

- [X] T107 [P] [US10] Extend `tests/systems/saveManager.test.js` for every recovery row in `data-model.md` §6.1: missing/corrupt/newer versions, invalid root/nested values, championship invariants, records, transactions, claimedRewards, settings, quota failure, migrations, reset, and deep-copy isolation. [FR-055, FR-056, FR-057, SC-011]
- [X] T108 [P] [US10] Extend the save/reset/recovery portions of `tests/browser/persistence-and-settings.spec.js`: full progress reload, blank/corrupt/partial save startup, unwritable storage fallback, reset cancel/confirm, and abandoned-race no-reward behavior. [FR-055, FR-056, FR-057, SC-011]

### Implementation for User Story 10

- [X] T109 [US10] Complete `src/systems/SaveManager.js` normalization/recovery/migration per `contracts/save-data-contract.md` and `data-model.md` §6.1; enforce `SaveData.version`, `SaveData.player`, `SaveData.garage`, `SaveData.tracks`, `SaveData.championship`, `SaveData.records`, `SaveData.transactions`, `SaveData.claimedRewards`, `SaveData.settings`, `PlayerProfile.coins`, `PlayerProfile.xp`, `PlayerProfile.level`, `PlayerProfile.totalRaces`, `PlayerProfile.totalWins`, `GarageState.ownedCars`, `GarageState.selectedCar`, `GarageState.upgrades`, `GarageState.damage`, `UpgradeLevels.engine`, `UpgradeLevels.tires`, `UpgradeLevels.handling`, `UpgradeLevels.brakes`, `UpgradeLevels.nitro`, `UpgradeLevels.boost`, `BestLapRecord.timeMs`, `BestLapRecord.vehicleId`, `BestLapRecord.mode`, `BestLapRecord.achievedAt`, `ChampionshipState.active`, `ChampionshipState.lastCompleted`, `ChampionshipRun.runId`, `ChampionshipRun.definitionId`, `ChampionshipRun.difficulty`, `ChampionshipRun.status`, `ChampionshipRun.events`, `ChampionshipRun.currentEventIndex`, `ChampionshipRun.startedAt`, `ChampionshipRun.completedAt`, `ChampionshipRun.finalPosition`, `ChampionshipRun.rewards`, `ChampionshipEvent.index`, `ChampionshipEvent.trackId`, `ChampionshipEvent.laps`, `ChampionshipEvent.status`, `ChampionshipEvent.classification`, `ClassificationEntry.competitorId`, `ClassificationEntry.position`, `ClassificationEntry.points`, `ClassificationEntry.totalTimeMs`, `CoinTransaction.id`, `CoinTransaction.type`, `CoinTransaction.amount`, `CoinTransaction.category`, `CoinTransaction.refId`, `CoinTransaction.balanceAfter`, `CoinTransaction.timestamp`, `claimedRewards`, `tracks.unlocked`, `records.bestLaps`, and `Settings.masterVolume`, `Settings.musicVolume`, `Settings.sfxVolume`, `Settings.musicEnabled`, `Settings.sfxEnabled`, `Settings.difficulty`. [FR-055, FR-056, FR-057, SC-011]
- [X] T110 [US10] Implement Reset Progress in `src/ui/SettingsMenu.js` with the shared confirm dialog, Cancel no-op, Confirm fresh save, and persisted reset; wire `SaveManager.resetProgress()` and verify no stale in-memory references remain. [FR-054, FR-057, SC-011]
- [X] T111 [US10] Ensure every mutation path saves through `SaveManager` exactly at its documented boundary: purchases/upgrades/selection/repair, scored race settlement, championship event completion, settings changes, and level unlocks in `src/systems/SaveManager.js`, `src/systems/EconomyManager.js`, `src/systems/GarageManager.js`, `src/systems/UpgradeManager.js`, `src/racing/RaceManager.js`, `src/racing/ChampionshipManager.js`, and `src/ui/SettingsMenu.js`; verify all `SaveData` root and nested fields survive reload and that abandoned/unscored runs persist nothing. [FR-030, FR-055, SC-006, SC-011]
- [X] T112 [US10] Implement save-failure handling in `src/systems/SaveManager.js`, `src/core/GameEngine.js`, and `src/ui/UIManager.js`: return `{ ok: false }`, keep in-memory state playable, emit `save:failed`, and show a non-blocking warning toast without crashing. [FR-056, SC-011]
- [X] T113 [US10] Run `tests/browser/persistence-and-settings.spec.js` and the full save unit suite, verify fresh/corrupt/partial/newer/unwritable saves, reset cancel/confirm, abandoned-race behavior, and exact reload restoration, then fix all defects before marking US10 complete. [FR-055, FR-056, FR-057, SC-011]

**Checkpoint**: US10 is independently testable; all progress categories persist, invalid data recovers safely, reset is confirmed, and save failure is non-fatal. Every tested behavior is implemented by the end of this phase.

---

## Phase 12: User Story 8 — Navigate All Game Screens and Select Tracks (Priority: P6)

**Goal**: Deliver all eleven functional screens, consistent navigation, full Track Selection for five tracks, Pause/Results flows, the four remaining track themes, and zero inert controls.

**Independent Test**: Walk every screen from Main Menu using only visible controls; verify each button works, saved data appears, all five tracks show preview/difficulty/unlock/best time, locked tracks cannot start, Escape pauses/resumes, Settings and Reset work in their navigation positions, and every non-race screen returns to the Main Menu.

### Tests for User Story 8

- [X] T114 [P] [US8] Extend `tests/browser/navigation-and-screens.spec.js` to walk all eleven screens (including Settings controls and the Reset dialog delivered in Phases 10–11), all Main Menu entries including the conditional `main-standings` entry, Mode Selection, Track Selection, Vehicle Selection, Garage, Pause, Results, Standings, Profile, Back/Return, Escape precedence, focus/inert handling, confirm dialogs, `standings-new-championship`, and no-inert-control assertions. [FR-046, FR-047, FR-048, FR-049, FR-050, FR-051, SC-012]
- [X] T115 [P] [US8] Extend `tests/systems/configIntegrity.test.js` and `tests/racing/checkpointManager.test.js` with all-five-track validation: closed geometry, finite bounds, wall/gate/grid/waypoint counts, obstacles off-road, unique gates, and valid laps for every track. [FR-009, FR-010, FR-011, SC-003, SC-004, SC-012]

### Implementation for User Story 8

- [X] T116 [US8] Complete `src/ui/MainMenu.js` with logo/title, Play, Garage, Car Selection, Championship, Time Trial, Track Selection, profile level/XP, coin balance, Settings, and the conditional Standings entry; load every value from saved data and expose only working destinations. [FR-029, FR-047, FR-051, SC-012]
- [X] T117 [US8] Complete `src/ui/ModeSelection.js` with Circuit Racing, Time Trial, and Championship cards, difficulty selector, championship summary/start/resume/forfeit/standings, and correct structural enabled/disabled reasons with a visible reason whenever a control is disabled. [FR-014, FR-048, FR-051, SC-012]
- [X] T118 [US8] Add the City Circuit, Desert Speedway, Night Circuit, and Technical Raceway themes/decorations/previews through `src/tracks/TrackData.js` and `src/tracks/TrackRenderer.js`, consuming `TrackDefinition.theme`, `TrackDefinition.obstacles`, and `TrackDefinition.decorations`; keep each track independently playable, data-only, and built through the shared pipeline. [FR-002, FR-009, FR-011, SC-001, SC-012]
- [X] T119 [US8] Complete `src/ui/PauseMenu.js` with Resume, Restart, Settings, Standings when applicable, Return to Menu confirmation, Escape precedence, and exact state restoration on resume. [FR-023, FR-051, SC-012]
- [X] T120 [US8] Complete Results navigation in `src/ui/ResultsScreen.js` and `src/core/GameEngine.js`: Retry, Next Race, View Standings, Final Standings, Return to Menu, disabled reasons, and consistent back behavior for Circuit, Time Trial, and Championship. [FR-021, FR-051, SC-002, SC-012]
- [X] T121 [US8] Audit and finalize overlay access in `src/ui/UIManager.js`, `src/ui/PlayerProfile.js`, `src/ui/SettingsMenu.js`, and `src/ui/ChampionshipStandings.js` so Profile, Settings, and Standings are reachable from every cell of the access matrix in `contracts/ui-contract.md` §3 and preserve the active base state; use and verify the `data-model.md` navigation session fields `modeContext`, `trackSelectionMode`, `trackSelectionBackState`, `selectedTrackId`, `garageFocusedVehicleId`, `overlayStack`, `confirm`, `toast`, `lastResult`, `lastRaceContext`, and `autopilotEnabled` delivered in T013. [FR-046, FR-050, FR-051, SC-012]
- [X] T122 [US8] Complete `src/ui/TrackSelection.js` with all five track previews delivered in T118, names, track difficulty, Circuit difficulty toggles synced to and persisted in `Settings.difficulty`, unlock requirement, best time, availability, start blocking, and Back; implement `TrackDefinition.id`, `TrackDefinition.name`, `TrackDefinition.description`, `TrackDefinition.difficulty`, `TrackDefinition.unlockLevel`, `TrackDefinition.theme`, `TrackDefinition.world`, `TrackDefinition.roadWidth`, `TrackDefinition.centerline`, `TrackDefinition.checkpointCount`, `TrackDefinition.grid`, `TrackDefinition.obstacles`, `TrackDefinition.decorations` and `BestLapRecord.timeMs`, `BestLapRecord.vehicleId`, `BestLapRecord.mode`, `BestLapRecord.achievedAt`. [FR-009, FR-010, FR-011, FR-014, FR-051, SC-012]
- [X] T123 [US8] Run `tests/browser/navigation-and-screens.spec.js` and all-track validation, verify zero inert controls and locked-track blocking, fix navigation/theme defects, and confirm every non-race screen can return to Main Menu before marking US8 complete. [FR-046, FR-047, FR-048, FR-049, FR-050, FR-051, SC-012]

**Checkpoint**: US8 is independently testable; all eleven screens and five tracks are reachable, functional, consistent, and navigable with zero inert controls. Every tested behavior is implemented by the end of this phase.

---

## Phase 13: Polish & Cross-Cutting Concerns

**Purpose**: Visual polish, performance, complete test coverage, final integration, documentation, and Definition-of-Done validation.

- [X] T124 [P] Polish vehicle details, track textures/barriers, HUD typography, damage/nitro effects, and menu transitions in `src/entities/Vehicle.js`, `src/tracks/TrackRenderer.js`, `src/ui/RaceHUD.js`, `src/styles/main.css`, and `src/ui/UIManager.js` without changing validated game rules. [FR-002, FR-020, FR-042]
- [X] T125 [P] Optimize `src/core/Renderer.js`, `src/core/AssetLoader.js`, `src/physics/CollisionSystem.js`, and `src/racing/RaceManager.js` for cached static blits, DPR cap, broad-phase collision, pooled effects, and zero/minimal per-frame allocations; add `tests/browser/performance.spec.js` for 60 FPS sampling, 5-lap 6-car runs, resize, and no page errors. [FR-004, SC-014]
- [X] T126 [P] Complete the unit-test map in `contracts/module-contracts.md` §9 across `tests/core/`, `tests/physics/`, `tests/racing/`, and `tests/systems/`; add any missing mandated coverage and keep tests deterministic with injected storage/clock/RNG/IDs/AudioContext. [FR-007, FR-018, FR-028, FR-032, FR-041, FR-043, FR-055]
- [ ] T127 [P] Complete the browser-test map in `quickstart.md` §5 across the seven non-performance browser specs (T125 owns the performance spec): `tests/browser/navigation-and-screens.spec.js`, `driving-and-circuit.spec.js`, `nitro-damage.spec.js`, `time-trial.spec.js`, `championship.spec.js`, `garage-and-progression.spec.js`, and `persistence-and-settings.spec.js`; verify real keyboard/mouse input and gated E2E overrides only. [FR-046, FR-047, FR-051, FR-054, FR-057, SC-002, SC-012, SC-013, SC-015]
- [ ] T128 Run `npm test`, `npm run test:e2e`, `npm run build`, and `npm run preview` from `package.json`; fix all failures, verify the offline build has no failed app-asset requests, and confirm no critical console errors. [FR-001, FR-004, SC-014]
- [ ] T129 Execute every manual scenario in `quickstart.md` §4 from a fresh profile, including the SC-001 under-30-second launch-to-first-movement stopwatch check, the full SC-015 loop, all modes, all tracks, garage/upgrades/repair, championship, audio, reset, and persistence; fix remaining defects in the relevant `src/` files. [FR-005, FR-010, FR-020, FR-021, FR-025, FR-026, FR-028, FR-034, FR-035, FR-037, FR-038, FR-042, FR-043, FR-045, FR-052, FR-054, FR-055, FR-057, SC-001, SC-002, SC-006, SC-008, SC-010, SC-013, SC-015]
- [ ] T130 Update `README.md` with overview, prerequisites, setup, controls, scripts, architecture summary, test commands, and the pointer to `quickstart.md` §6 for verification; do not document any constitution exception or approval gate. [FR-001, FR-046]
- [ ] T131 Verify the Definition of Done in `specs/001-top-down-racing-game/quickstart.md` §6 and `specs/001-top-down-racing-game/plan.md` Phase 13: all 57 FRs and 15 SCs are covered, all phase gates pass, every visible control is functional, all six upgrade categories with distinct Nitro capacity and Boost Capacity power effects are verified, and SC-001 passes under 30 seconds. [FR-001, FR-002, FR-003, FR-004, FR-005, FR-006, FR-007, FR-008, FR-009, FR-010, FR-011, FR-012, FR-013, FR-014, FR-015, FR-016, FR-017, FR-018, FR-019, FR-020, FR-021, FR-022, FR-023, FR-024, FR-025, FR-026, FR-027, FR-028, FR-029, FR-030, FR-031, FR-032, FR-033, FR-034, FR-035, FR-036, FR-037, FR-038, FR-039, FR-040, FR-041, FR-042, FR-043, FR-044, FR-045, FR-046, FR-047, FR-048, FR-049, FR-050, FR-051, FR-052, FR-053, FR-054, FR-055, FR-056, FR-057, SC-001, SC-002, SC-003, SC-004, SC-005, SC-006, SC-007, SC-008, SC-009, SC-010, SC-011, SC-012, SC-013, SC-014, SC-015]

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies; starts immediately.
- **Foundational (Phase 2)**: Depends on Setup; blocks all user stories. It delivers the full economy, progression, garage, and upgrade rule systems so later stories never depend on US5 for reward logic.
- **US1 (Phase 3)**: Depends on Foundational; MVP increment.
- **US2 (Phase 4)**: Depends on US1 for driving, physics, collisions, and Industrial Circuit rendering; uses the Phase 2 rule systems for scored Circuit settlement.
- **US3 (Phase 5)**: Depends on US2; extends shared `RaceManager.js`, `RaceHUD.js`, `ResultsScreen.js`, `ModeSelection.js`, `TrackSelection.js`, and `GameEngine.js`. It is sequenced after US2, not parallel with it.
- **US4 (Phase 6)**: Depends on US2 and follows US3 because it extends the same shared race, results, and navigation files; it also adds Main Menu Standings and Start New Championship. It is not parallel with US3.
- **US5 (Phase 7)**: Depends on US2, US3, and US4 for settlement results to present; the underlying economy/progression rules were delivered in Phase 2. It adds profile and presentation UI only.
- **US6 (Phase 8)**: Depends on US1 and US2 for the race loop and HUD; it follows US5 but shares `RaceManager.js`, `RaceHUD.js`, `Vehicle.js`, and `GameEngine.js`, so it is not parallel with US7.
- **US7 (Phase 9)**: Depends on US5 for earned coins/XP UI and on US6 for damage persistence and repair; it shares `GarageUI.js`, `VehicleSelection.js`, `MainMenu.js`, and `GameEngine.js` with prior work and is not parallel with US6.
- **US9 (Phase 10)**: Depends on US2 for Main Menu/Pause Menu entry points and on US7 for complete UI flows; it introduces AudioManager and SettingsMenu. It does not depend on US8.
- **US10 (Phase 11)**: Depends on US5, US6, US7, and US9 for all persisted categories and Reset Progress in SettingsMenu.
- **US8 (Phase 12)**: Depends on US1–US10 for every screen and track; it finalizes navigation, all five tracks, and walkthrough verification after Settings and Reset exist.
- **Polish (Phase 13)**: Depends on all desired user stories.

### User Story Completion Order

`Setup → Foundational → US1 → US2 → US3 → US4 → US5 → US6 → US7 → US9 → US10 → US8 → Polish`

### Within Each User Story

- Tests first; they must fail before implementation.
- Entity/model tasks before service tasks; services before UI integration.
- Core implementation before browser/E2E validation.
- Each checkpoint is a stop-and-validate point and tests only behavior implemented by the end of that phase.

### Parallel Opportunities

- Setup and Foundational: config domains, core modules, track data, track objects, waypoint helpers, and test suites marked `[P]` have distinct files and no incomplete-task dependency.
- US1: physics/collision tests and browser smoke test are distinct files; track rendering and vehicle rendering are separate files but implementation tasks are ordered.
- US2: checkpoint/lap/position/countdown tests, AI tests, race-flow tests, and browser tests are separate files; the pure `CheckpointManager`, `LapManager`, `PositionManager`, `CountdownManager`, `AICar`, and `RacingBehavior` modules are distinct files marked `[P]`.
- US3 and US4 are **not** parallel: both modify `RaceManager.js`, `ResultsScreen.js`, `ModeSelection.js`, `TrackSelection.js`, and `GameEngine.js`.
- US6 and US7 are **not** parallel: both modify `RaceManager.js`, `Vehicle.js`, `GameEngine.js`, and `SaveManager.js`.
- US9, US10, and US8 are sequenced; US8's all-screen walkthrough depends on Settings/Reset and therefore runs after US9 and US10.
- Polish visual, performance, unit-test, and browser-test tasks marked `[P]` touch distinct areas and can run in parallel before final integration.

### Parallel Example: US2 Tests

```text
Task: T043 Write checkpoint/lap/position/countdown tests in tests/racing/
Task: T044 Write AI tests in tests/racing/ai.test.js
Task: T045 Write race-flow tests in tests/racing/raceManager.test.js
Task: T046 Extend tests/browser/driving-and-circuit.spec.js
```

### Parallel Example: US2 Pure Modules

```text
Task: T048 Implement src/tracks/CheckpointManager.js
Task: T049 Implement src/racing/LapManager.js
Task: T050 Implement src/racing/PositionManager.js
Task: T051 Implement src/racing/CountdownManager.js
```

---

## Implementation Strategy

### MVP First (US1 Only)

1. Complete Phase 1 (Setup).
2. Complete Phase 2 (Foundational).
3. Complete Phase 3 (US1).
4. Stop and validate the drivable Industrial Circuit independently.
5. Demo the MVP before adding competitive systems.

### Incremental Delivery

1. Setup + Foundational → shell, shared services, and complete reward/progression rule systems.
2. US1 → drivable Industrial Circuit.
3. US2 → complete Circuit race with AI, HUD, Results, and exactly-once rewards.
4. US3 → solo Time Trial with lap history and records.
5. US4 → Championship with standings, final rewards, Main Menu Standings, and Start New Championship.
6. US5 → profile and reward/level-up presentation.
7. US6 → nitro and damage.
8. US7 → garage, vehicle selection, six-category upgrades, and repair.
9. US9 → audio and Settings from Main Menu and Pause.
10. US10 → full persistence, recovery, Reset Progress, and save-failure handling.
11. US8 → completed eleven-screen navigation, all five track themes, and zero inert controls.
12. Polish → visual/performance/test completion and final acceptance.

### Definition of Done

The game is complete only when `npm test`, `npm run test:e2e`, and `npm run build` pass; `npm run preview` serves the offline build; every `quickstart.md` §4 manual scenario passes from a fresh profile including the SC-001 under-30-second launch-to-first-movement check and the full SC-015 loop; all 57 FRs and 15 SCs are covered; every visible control is functional; and all six upgrade categories with distinct Nitro capacity and Boost Capacity power effects are verified.

---

## Data Model Coverage Index

The implementing tasks below cite the canonical fields in `data-model.md`. This index is a traceability aid; the task citations are normative for implementation.

| Data-model area | Implementing task(s) |
|---|---|
| `SaveData` root: `version`, `player`, `garage`, `tracks`, `championship`, `records`, `transactions`, `claimedRewards`, `settings` | T019, T109, T111 |
| `PlayerProfile`: `coins`, `xp`, `level`, `totalRaces`, `totalWins` | T019, T026, T109 |
| `GarageState`: `ownedCars`, `selectedCar`, `upgrades`, `damage` | T019, T025, T109 |
| `UpgradeLevels`: `engine`, `tires`, `handling`, `brakes`, `nitro`, `boost` | T004, T027, T109 |
| `BestLapRecord`: `timeMs`, `vehicleId`, `mode`, `achievedAt` | T066, T122, T109 |
| `ChampionshipState`: `active`, `lastCompleted` | T071, T077, T109 |
| `ChampionshipRun`: `runId`, `definitionId`, `difficulty`, `status`, `events`, `currentEventIndex`, `startedAt`, `completedAt`, `finalPosition`, `rewards` | T071, T077, T109 |
| `ChampionshipEvent`: `index`, `trackId`, `laps`, `status`, `classification` | T071, T077, T109 |
| `ClassificationEntry`: `competitorId`, `position`, `points`, `totalTimeMs` | T071, T077, T109 |
| `CoinTransaction`: `id`, `type`, `amount`, `category`, `refId`, `balanceAfter`, `timestamp` | T024, T109 |
| `claimedRewards` | T024, T109 |
| `Settings`: `masterVolume`, `musicVolume`, `sfxVolume`, `musicEnabled`, `sfxEnabled`, `difficulty` | T003, T075, T103, T109, T122 |
| `VehicleDefinition` fields | T004 |
| `UpgradeDefinition` fields | T004 |
| `EffectiveStats` fields | T027 |
| `TrackDefinition` fields | T014, T118, T122 |
| `RivalDefinition` fields | T005 |
| `DifficultyPreset` fields | T005 |
| `ChampionshipDefinition` fields | T005 |
| `RewardTables` | T005, T024 |
| `DefaultSettings` fields | T003 |
| `GameplayConstants` group | T003 |
| `GameState` and navigation session fields | T008, T013, T121 |
| `RaceState` fields | T040, T055, T064, T072 |
| `Vehicle` fields | T035, T039, T090 |
| `BuiltTrack`, gates, waypoints | T014, T016, T017, T018, T048 |
| `TrackObject` obstacle/decoration helpers | T015, T017, T037, T038 |
| `RaceResult`, `NextRaceInfo` | T055, T064, T072, T076 |
| Time Trial runtime state | T063 |
| Championship settlement context | T071, T072 |

---

## Notes

- Tests are mandatory for this feature; do not mark a task complete until its functionality and tests pass.
- Do not replace real systems with mocks in application code; mocks are allowed only as injected test doubles.
- Do not hardcode balance values outside `src/config/*` and `src/tracks/TrackData.js`.
- Use `SaveManager` as the only LocalStorage owner; never access LocalStorage from UI or systems directly.
- Keep the E2E seams gated behind `?e2e=1` and the exact override whitelist in `contracts/config-contract.md` §9.
- The constitution's six-category clause is fully satisfied: Engine, Tires, Handling, Brakes, Nitro and Boost Capacity are separate upgrade categories; no exception or approval gate exists.
- US3/US4, US6/US7, and US8/US9/US10 share files and are not parallel; only tasks with distinct files and no incomplete-task dependency carry `[P]`.
