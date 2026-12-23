# Implementation Plan: 2D Top-Down Racing Game

**Branch**: `001-top-down-racing-game` | **Date**: 2026-12-16 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-top-down-racing-game/spec.md` and the project
constitution at `.specify/memory/constitution.md` (v1.0.0).

## Summary

Build the complete browser-native 2D top-down racing game described by the specification: a
fixed-camera, keyboard-controlled arcade racer with three modes (Circuit Racing, Time Trial,
Nova Championship), five original tracks, five vehicles, six separate upgrade categories
(Engine, Tires, Handling, Brakes, Nitro and Boost Capacity) with four purchasable levels each,
nitro boost, collision damage and repairs, a coin/XP/level economy,
AI opponents with three difficulty levels, eleven functional screens, synthesized Web Audio
sound and music, and LocalStorage persistence with safe recovery and confirmed reset.

The technical approach is a single static Vite project using vanilla ES2022 modules, Canvas 2D
for the racing scene and HUD, DOM/CSS for menus and overlays, and the Web Audio API for
procedural audio. A custom engine runs `requestAnimationFrame` with a fixed 1/120 s simulation
step, a 0.05 s frame-delta clamp and at most six simulation steps per frame. `GameEngine`
orchestrates all systems through constructor injection and an `EventBus`; centralized config
modules hold every balance, timing, ID and reward value. Static track layers (layers 1–6) and
car sprites are pre-rendered and cached so per-frame work is limited to blitting, dynamic
vehicles/effects and the HUD. All eleven `GameState` values are base states; Player Profile,
Settings and Championship Standings are additionally reachable as overlay views over the
active base state, as resolved in [research.md](./research.md) R-06.

The plan is delivered as design artifacts only; implementation proceeds later through
`/speckit.tasks`, optional analyze, and the thirteen incremental phases in this plan, which
mirror the phases in [tasks.md](./tasks.md) one-to-one. No game code is created during planning.

## Technical Context

**Language/Version**: JavaScript ES2022 (native ES modules), HTML5, CSS3, Canvas 2D API, Web
Audio API, LocalStorage API. Tooling runs on Node.js `v22.23.3` LTS with npm `10.9.9`.

**Primary Dependencies**: Zero runtime dependencies. Dev dependencies only: `vite` (dev server
and static bundler, `base: './'`), `vitest` (Node unit/integration tests) and
`@playwright/test` (Chromium browser E2E). No frontend framework, physics library, audio
library, backend, remote API, web font or external asset at build or runtime.

**Storage**: Browser LocalStorage under the single key `top-down-racing.save`, holding the
UTF-8 JSON `SaveData` document with `version: 1`. Shape and validation are defined in
[save-data-contract.md](./contracts/save-data-contract.md) and
[save-schema.json](./contracts/save-schema.json). `SaveManager` is the sole storage owner:
load → parse → version/migrate → normalize/recover → adopt, with fresh defaults on
missing/corrupt/newer-version data and in-memory fallback when storage writes fail. Scored race
settlement is one atomic in-memory batch followed by one `save()` call; abandoned runs and
unscored championship retries persist nothing.

**Testing**: Vitest suites in Node for physics, collision, tracks, AI, race rules, economy,
progression, garage, upgrades, nitro, damage, save/load and audio (with injected doubles for
storage, clock, RNG, IDs and `AudioContext`). Playwright Chromium E2E suites against a real Vite
server using `?e2e=1`, whitelisted `window.__RACE_TEST_OVERRIDES__` (short laps/countdown) and
the gated `window.__racingGame` snapshot/test API, with real keyboard/mouse input and player
autopilot used only for long deterministic laps. Full map is in
[contracts/module-contracts.md](./contracts/module-contracts.md) §9 and
[quickstart.md](./quickstart.md) §5.

**Target Platform**: Modern desktop browsers with ES2022 modules, Canvas 2D, Web Audio API and
LocalStorage (current Chromium/Chrome/Edge, Firefox, Safari-class browsers). Automated browser
target is Chromium via Playwright. Window sizes 1280×720 through 2560×1440, keyboard input
only; touch, mobile layouts, gamepads, multiplayer and cloud sync are out of scope. The built
`dist/` is static and runnable offline from any HTTP static path.

**Project Type**: Single project — static client-side single-page web application at the
repository root. No backend or multi-package workspace.

**Performance Goals**: Hold a 60 FPS target with 6 cars for full 5-lap races on suitable desktop
hardware; fixed 1/120 s simulation step, 0.05 s frame clamp, at most 6 steps per frame; one
`render()` per animation frame; single cached static-track blit for layers 1–6; pre-rendered
car sprites; pooled/reused effects and zero/minimal per-frame object allocation in hot paths;
Canvas backing-store scale capped at `devicePixelRatio <= 2`; immediate redraw on resize;
audio uses persistent buses/loops with no per-frame node creation.

**Constraints**:
- Offline-first: no runtime network dependency, no backend, no paid API, no remote fonts/assets;
  visuals and audio are generated procedurally with reserved empty `public/assets/*` folders for
  future optional files (research R-04).
- Balanced config: all vehicle stats, upgrade effects/costs, rewards, XP thresholds, nitro and
  damage tuning, AI presets, tracks, timings and defaults come from `src/config/*` and
  `src/tracks/TrackData.js`; modules must not hardcode balance values.
- Engineering rules: no single-file game; one shared `VehiclePhysics` and one theme-driven
  track renderer/pipeline for all tracks; no dead buttons (structurally impossible actions are
  disabled with a visible reason, economic failures are clickable and refused inline); no
  skipped testing; the app remains runnable and playable after every phase.
- Test seams are gated: `?e2e=1` is required for config overrides and debug API; overrides never
  bypass validation, idempotency or save checks.
- All 57 functional requirements (FR-001–FR-057) and 15 success criteria (SC-001–SC-015) must
  be satisfied, including plain `LocalStorage` key/reset behavior and exact eleven-screen
  coverage.
- Governance: the design conforms to constitution v1.0.0 with six separate upgrade categories
  (Nitro and Boost Capacity remain distinct); no governance exceptions are required.

**Scale/Scope**: 11 screens (8 primary base-state DOM/canvas screens plus 3 overlay screens;
Championship Standings also has a full-screen final mode in `CHAMPIONSHIP_RESULTS`; 11
`GameState` values), 3 playable modes, 5 tracks, 5 vehicles, 5 rivals, 6 upgrade categories ×
4 purchasable levels, a 3-event championship, 3 AI difficulties, 9 render layers, 57 functional
requirements, 15 measurable success criteria, 10 prioritized user stories, 13 delivery phases.

## Constitution Check

*GATE: Checked before Phase 0 research and re-checked after Phase 1 design. Constitution
version 1.0.0.*

### Pre-Phase 0 Gate

| Principle / Additional Constraint | Status | Evidence in plan and design |
|-----------------------------------|--------|-----------------------------|
| I. Browser-Native, Offline-First Platform | PASS | Vanilla ES2022 + HTML5/CSS3 + Canvas 2D + Web Audio + LocalStorage; static Vite build with `base: './'`; zero runtime dependencies, no backend/network (Technical Context, research R-01/R-04). |
| II. Reference-Faithful Visual Identity | PASS | Procedural Industrial Circuit theme reproduces dark industrial tiles, grey asphalt, white inner/outer markings, red-and-white barriers, central obstacles and checkered finish line; detailed top-down car sprites with wheels/windows/damage/nitro effects; HUD shows position, timer, lap, nitro, speed, damage, countdown, coins and level; nine ordered layers (research R-02/R-03/R-04/R-22, module contract §3–§4, UI contract §10). |
| III. Complete, Functional Gameplay (NON-NEGOTIABLE) | PASS | All three modes, garage with selection/previews/purchase/upgrades/repair, nitro, damage, economy, progression, AI, countdown, results, audio controls and persistence are specified end-to-end with no placeholder controls; UI contract §2 requires every visible control to work. |
| IV. Modular, Configurable Architecture | PASS | Focused ES modules under `core`, `physics`, `entities`, `tracks`, `ai`, `racing`, `systems`, `input`, `ui`, `config`, `styles`; explicit interfaces/dependency rules in module contract; all balance/content values centralized in config contract; single physics and single track pipeline. |
| V. Verified, Performant Incremental Delivery (NON-NEGOTIABLE) | PASS | Fixed-step deterministic simulation; cached rendering/performance strategy; per-system Vitest coverage and Playwright E2E; thirteen phases (Setup, Foundational, US1–US10, Polish) with run/test/fix/regression gates aligned 1:1 with `tasks.md`; performance and Definition-of-Done checklist in quickstart. |
| Additional: Game Modes | PASS | Circuit Racing (6 cars/5 laps), Time Trial (solo/3 laps/records), Championship (3 events/points/standings/final rewards) fully defined in data model, config, UI and module contracts. |
| Additional: Garage and Vehicles | PASS | Six separate upgrade categories per constitution and spec FR-038: Engine, Tires, Handling, Brakes, Nitro and Boost Capacity. Each vehicle stores its own levels in `UpgradeLevels` (`engine`, `tires`, `handling`, `brakes`, `nitro`, `boost`); Nitro increases only nitro energy capacity (+15%/level) and Boost Capacity increases only boost power (+5%/level scaling the excess over 1.0 of both boost multipliers), satisfying FR-042 and SC-008. |
| Additional: Nitro, Economy, and Progression | PASS | Nitro energy/drain/recharge/freeze/upgrade formulas; configurable rewards, difficulty multipliers, transaction ledger, idempotent `claimedRewards`; XP thresholds, level-up rewards/notifications and level unlocks (config contract §3.3, §6–§7; research R-13/R-15/R-16). |
| Additional: AI, Tracks, and Collisions | PASS | Waypoint AI with Easy/Normal/Hard presets, avoidance and recovery, shared physics/checkpoints/boundaries; five data-defined tracks built through one pipeline; ordered forward gate validation; wall/obstacle/car collision response (research R-08–R-11, module contract §4). |
| Additional: Damage, Controls, and Race Flow | PASS | Damage on collisions, visual states, capped performance penalties, repair; exact default keyboard bindings with simultaneous keys and blur release; 3–2–1–GO countdown holds all cars and starts timer at GO; Results shows all required data with Retry, Next Race and Return to Menu (research R-07/R-09/R-12/R-14/R-22; UI contract §10–§12). |
| Additional: Audio and Persistence | PASS | Web Audio engine/braking/collision/nitro/countdown/GO/completion SFX and three music contexts, independent music/SFX buses and master, autoplay-unlock gating; validated LocalStorage save with safe defaults, recovery, failure tolerance and confirmed reset (research R-17/R-18; save-data contract; UI contract §15). |
| Workflow, Test Coverage, Definition of Done | PASS | Plan covers Tasks → Analyze → Implement sequencing, all mandated system tests, browser acceptance suites, and every Definition-of-Done item in quickstart §6 and the Phase 13 gate. |

**Pre-Phase 0 gate result**: PASS for planning — all technical unknowns are resolved, the design
uses the constitution's six separate upgrade categories, and no architecture redesign or
governance exception is needed.

### Post-Phase 1 Design Re-check

After completing research, data model, contracts and quickstart, the gate result is unchanged:

- Every mandatory module type appears in the project tree and module contract compliance map
  (see Project Structure below); no module is missing and no circular dependency is planned.
- The data model, save schema, UI contract and module contract agree on IDs, enums, reward
  refIds, damage/nitro/upgrade formulas, championship lifecycle and `data-testid` hooks; the
  config contract is the single normative source for values.
- All 11 screens, 57 FRs and 15 SCs are traceable to a screen, system, contract rule or
  validation scenario; no `NEEDS CLARIFICATION` items remain.
- Performance, offline, test-gating and no-dead-control constraints are embedded in phase gates
  and quickstart checks.
- Six separate upgrade categories are consistent across the spec, data model, save schema,
  config contract, UI contract, research, quickstart, plan and tasks; no governance exceptions
  exist.

**Post-Phase 1 gate result**: PASS for planning; no approval gate or constitution exception is
required.

## Project Structure

### Documentation (this feature)

```text
specs/001-top-down-racing-game/
├── plan.md                          # This file (/speckit.plan output)
├── spec.md                          # Feature specification (source of requirements)
├── research.md                      # Phase 0 research decisions R-01..R-22
├── data-model.md                    # Phase 1 persistent/static/runtime entities and lifecycles
├── quickstart.md                    # Phase 1 setup, test hooks, manual/automated validation
├── contracts/
│   ├── config-contract.md           # Centralized config values, formulas, reward tables
│   ├── save-data-contract.md        # Persistence format, load/recovery, triggers, invariants
│   ├── save-schema.json             # JSON Schema (draft 2020-12) for SaveData v1
│   ├── ui-contract.md               # 11 screens, navigation, overlays, data-testid contracts
│   └── module-contracts.md          # Module responsibilities, APIs, events, pipeline, tests
├── checklists/
│   └── requirements.md              # Spec quality checklist (16/16)
└── tasks.md                         # Phase 2 output (/speckit.tasks — NOT created by /speckit.plan)
```

The Spec Kit feature directory is `specs/001-top-down-racing-game/` (from
`.specify/feature.json`); the brief's shorter `specs/001-top-down-racing/` label maps to this
directory. `.specify/` remains tooling/documentation only and is never bundled into the app.

### Source Code (repository root = working directory)

```text
.
├── index.html                       # Single HTML entry: #game-view/#game-canvas + #ui-root
├── package.json                     # "type":"module"; scripts dev/build/preview/test/test:e2e
├── package-lock.json                # Generated by npm install (dev dependencies pinned)
├── vite.config.js                   # Static build; base: './'
├── playwright.config.js             # Chromium project, webServer, baseURL, ?e2e=1 navigation
├── README.md                        # Overview, setup, controls, scripts, architecture summary
├── .gitignore                       # node_modules/, dist/, playwright-report/, test-results/
├── public/
│   └── assets/                      # Reserved, offline, empty-by-default asset folders
│       ├── cars/.gitkeep
│       ├── tracks/.gitkeep
│       ├── backgrounds/.gitkeep
│       ├── textures/.gitkeep
│       ├── barriers/.gitkeep
│       ├── effects/.gitkeep
│       ├── audio/.gitkeep
│       └── fonts/.gitkeep
├── src/
│   ├── main.js                      # App bootstrap, gated E2E debug API registration
│   ├── config/
│   │   ├── index.js                 # Aggregated frozen exports + gated test-override merge
│   │   ├── gameplay.js              # World, step, car, physics, nitro, damage, countdown, race
│   │   ├── vehicles.js              # 5 vehicle definitions (stats, unlock, palette)
│   │   ├── upgrades.js              # 6 categories, max level 4, costs, stat constants
│   │   ├── economy.js               # Rewards, multipliers, rivals, Nova Championship, repair
│   │   ├── progression.js           # XP formula/thresholds, track and level unlocks
│   │   ├── ai.js                    # Easy/Normal/Hard presets + shared AI constants
│   │   └── settings.js              # Default audio settings and difficulty enum/default
│   ├── core/
│   │   ├── GameState.js             # 11-value frozen enum + transition table/canTransition
│   │   ├── GameLoop.js              # rAF loop, fixed-step accumulator, frame() test seam
│   │   ├── GameEngine.js            # Composition root, flow controller, overlay/escape/race flow
│   │   ├── EventBus.js              # on/off/emit synchronous event bus
│   │   ├── Renderer.js              # Single canvas, fit-contain scaling, 9-layer rendering
│   │   └── AssetLoader.js           # Procedural sprite/static-layer/pattern cache during LOADING
│   ├── input/
│   │   └── InputManager.js          # Keyboard bindings, simultaneous keys, blur/visibility reset
│   ├── physics/
│   │   ├── VehiclePhysics.js        # Shared arcade physics step + pure helpers
│   │   ├── PhysicsEngine.js         # Applies VehiclePhysics to all vehicles per fixed step
│   │   └── CollisionSystem.js       # Wall/obstacle/car resolution + CollisionEvent output
│   ├── entities/
│   │   ├── Vehicle.js               # Shared runtime vehicle state + stats/progress/snapshot
│   │   ├── PlayerCar.js             # Player vehicle identity/controls
│   │   ├── AICar.js                 # Rival vehicle + AI runtime state
│   │   └── TrackObject.js           # Obstacle/decoration factory helpers
│   ├── tracks/
│   │   ├── TrackData.js             # Data-only definitions for 5 tracks
│   │   ├── TrackManager.js          # buildTrack pipeline + lazy/cached BuiltTrack registry
│   │   ├── TrackRenderer.js         # Theme-driven static layers/preview (layers 1–6)
│   │   ├── TrackCollision.js        # Shared wall/obstacle/road/centerline geometry queries
│   │   └── CheckpointManager.js     # Swept ordered forward gate validation
│   ├── ai/
│   │   ├── WaypointSystem.js        # Waypoint building, nearest/look-ahead selection
│   │   ├── RacingBehavior.js        # Pure steering/speed/avoidance/mistake/recovery rules
│   │   └── AIController.js          # Difficulty-driven AI intents + E2E player autopilot
│   ├── racing/
│   │   ├── RaceManager.js           # Race setup, fixed pipeline, finish/settlement, snapshots
│   │   ├── CountdownManager.js      # 3-2-1-GO timing
│   │   ├── LapManager.js            # Gate-validated lap timing/finish
│   │   ├── PositionManager.js       # Validated progress/finish ranking
│   │   ├── TimeTrialManager.js      # Per-run baseline/PB qualification and settlement data
│   │   └── ChampionshipManager.js   # Championship run lifecycle, classification, standings
│   ├── systems/
│   │   ├── SaveManager.js           # Sole LocalStorage owner; load/normalize/save/reset/migrate
│   │   ├── EconomyManager.js        # Coins, idempotent awards/spends, calculators, ledger
│   │   ├── ProgressionManager.js    # XP, levels, level rewards, unlocks, totals
│   │   ├── GarageManager.js         # Ownership, purchase, selection, damage, repair
│   │   ├── UpgradeManager.js        # Effective/display stats, previews, upgrade purchases
│   │   ├── NitroSystem.js           # Energy, boost multipliers, freeze, events
│   │   ├── DamageSystem.js          # Impact damage, cooldown, states, penalties
│   │   └── AudioManager.js          # Procedural Web Audio graph, music contexts, SFX
│   ├── ui/
│   │   ├── UIManager.js             # Screen registry/switching, overlays, confirm, toasts, focus
│   │   ├── MainMenu.js              # Screen 1
│   │   ├── ModeSelection.js         # Screen 2
│   │   ├── TrackSelection.js        # Screen 3
│   │   ├── VehicleSelection.js      # Screen 4
│   │   ├── GarageUI.js              # Screen 5 (Garage)
│   │   ├── RaceHUD.js               # Screen 6 HUD layer 9 drawing
│   │   ├── PauseMenu.js             # Screen 7
│   │   ├── ResultsScreen.js         # Screen 8
│   │   ├── ChampionshipStandings.js # Screen 9 (overlay + CHAMPIONSHIP_RESULTS final mode)
│   │   ├── PlayerProfile.js         # Screen 10 (overlay)
│   │   └── SettingsMenu.js          # Screen 11 (overlay; audio + reset progress)
│   └── styles/
│       └── main.css                 # Theme variables, layout, screens, overlays, focus states
└── tests/
    ├── core/
    │   └── core.test.js
    ├── physics/
    │   ├── vehiclePhysics.test.js
    │   ├── collisionSystem.test.js
    │   └── physicsEngine.test.js
    ├── racing/
    │   ├── checkpointManager.test.js
    │   ├── lapManager.test.js
    │   ├── positionManager.test.js
    │   ├── countdownManager.test.js
    │   ├── raceManager.test.js
    │   ├── timeTrialManager.test.js
    │   ├── championshipManager.test.js
    │   └── ai.test.js
    ├── systems/
    │   ├── configIntegrity.test.js
    │   ├── saveManager.test.js
    │   ├── economyManager.test.js
    │   ├── progressionManager.test.js
    │   ├── garageManager.test.js
    │   ├── upgradeManager.test.js
    │   ├── nitroSystem.test.js
    │   ├── damageSystem.test.js
    │   └── audioManager.test.js
    └── browser/
        ├── navigation-and-screens.spec.js
        ├── driving-and-circuit.spec.js
        ├── nitro-damage.spec.js
        ├── time-trial.spec.js
        ├── championship.spec.js
        ├── garage-and-progression.spec.js
        ├── persistence-and-settings.spec.js
        └── performance.spec.js
```

**Structure Decision**: Single-project layout at the repository root (no backend, no workspace
packages). The structure implements the user's requested folder tree with `src/config/*` added
for centralized tuning (constitution principle IV), `core/EventBus.js` for decoupled events,
four required UI modules for the screens absent from the original UI list
(`ModeSelection.js`, `VehicleSelection.js`, `ChampionshipStandings.js`, `PlayerProfile.js`),
and `playwright.config.js` plus a `tests/` tree covering every mandated module and browser flow.
`Vehicle Physics` exists once in `physics/VehiclePhysics.js` and is used by both player and AI
cars; track rendering exists once in `tracks/TrackRenderer.js` and consumes built tracks from
`TrackManager.js`; collision queries are shared by physics and AI via `TrackCollision.js`.

### Constitution Module Compliance Map

| Constitution-required module type | Implementation files |
|-----------------------------------|----------------------|
| Game Engine | `src/core/GameEngine.js`, `src/core/GameState.js`, `src/core/GameLoop.js` |
| Renderer | `src/core/Renderer.js`, `src/tracks/TrackRenderer.js` |
| Input Manager | `src/input/InputManager.js` |
| Physics Engine | `src/physics/VehiclePhysics.js`, `src/physics/PhysicsEngine.js` |
| Collision System | `src/physics/CollisionSystem.js`, `src/tracks/TrackCollision.js` |
| Track Manager | `src/tracks/TrackManager.js`, `src/tracks/TrackData.js` |
| Vehicle Manager | `src/entities/Vehicle.js`, `PlayerCar.js`, `AICar.js`, `src/systems/GarageManager.js` |
| AI Controller | `src/ai/AIController.js`, `WaypointSystem.js`, `RacingBehavior.js` |
| Race Manager | `src/racing/RaceManager.js`, `CountdownManager.js`, `PositionManager.js`, `TimeTrialManager.js`, `ChampionshipManager.js` |
| Lap and Checkpoint Manager | `src/racing/LapManager.js`, `src/tracks/CheckpointManager.js` |
| Economy Manager | `src/systems/EconomyManager.js` |
| Garage and Upgrade Manager | `src/systems/GarageManager.js`, `src/systems/UpgradeManager.js` |
| Progression Manager | `src/systems/ProgressionManager.js` |
| Audio Manager | `src/systems/AudioManager.js` |
| Save Manager | `src/systems/SaveManager.js` |
| UI Manager | `src/ui/UIManager.js`, all `src/ui/*` screens, `RaceHUD.js` |
| Configuration (principle IV) | `src/config/*`, `src/tracks/TrackData.js` |

## Planning Phase 0 and Phase 1 Outputs

### Planning Phase 0 — Research (`research.md`)

All technical unknowns are resolved in [research.md](./research.md) (R-01..R-22, no open
questions):

- **Platform and engine**: R-01 Vite/vanilla ES2022; R-02 Canvas 2D nine-layer rendering with
  cached static track layers and Canvas HUD; R-03 fixed 1600×1000 world fit-contain scaling
  with no camera rotation; R-04 procedural visuals/audio with reserved asset folders; R-05
  requestAnimationFrame fixed 1/120 s step/clamp; R-06 eleven `GameState` values with overlay
  views for Profile, Settings and Standings.
- **Gameplay**: R-07 arcade forward/lateral vehicle model; R-08 data-driven tracks and builder;
  R-09 circle collision response and events; R-10 swept ordered directional checkpoint gates;
  R-11 waypoint AI with presets, avoidance and recovery; R-12 race lifecycle, validated
  progress ranking and finish ordering; R-13 nitro energy/boost; R-14 damage thresholds,
  penalties and repair; R-15 reward calculators and idempotency; R-16 XP thresholds and unlock
  rules including the upgrade-category resolution; R-22 countdown, HUD and Results data/HUD
  notifications.
- **Persistence, audio, UI and verification**: R-17 save validation/recovery; R-18 Web Audio
  graph and unlock/music-context behavior; R-19 UI architecture/navigation/controls; R-20
  Vitest + Playwright strategy and test overrides; R-21 performance strategy.

### Planning Phase 1 — Design artifacts

| Artifact | Contents / normative decisions |
|----------|--------------------------------|
| [data-model.md](./data-model.md) | Persistent `SaveData` v1 entities, static content entities, runtime entities (`RaceState`, `Vehicle`, `BuiltTrack`, gates, `RaceResult`, `NextRaceInfo`), standings derivation, validation/recovery rules, state transitions, scored settlement order, mapping to spec key entities. |
| [contracts/config-contract.md](./contracts/config-contract.md) | Single source of truth for gameplay/physics/nitro/damage constants; vehicle table (`starter-gt`, `drifter`, `vortex`, `titan`, `phantom`); 6 upgrade categories × 4 levels (`engine`, `tires`, `handling`, `brakes`, `nitro`, `boost`) and display/effective stat formulas; difficulty multipliers; race, Time Trial, championship, level-up and repair rewards with exact refIds; XP thresholds and unlock levels; AI presets and rivals; 5 track definitions; default settings; E2E override whitelist. |
| [contracts/save-data-contract.md](./contracts/save-data-contract.md) + [save-schema.json](./contracts/save-schema.json) | `top-down-racing.save` format, fresh default document, examples, JSON Schema draft 2020-12, cross-field invariants, load pipeline/recovery matrix, save triggers/failure handling, reset semantics, migration registry. |
| [contracts/ui-contract.md](./contracts/ui-contract.md) | 11-screen inventory, base-state/overlay mapping, overlay access matrix, complete navigation/mode flows, global control/formatting/refusal/confirm/toast/focus rules, per-screen content and `data-testid` quick reference. |
| [contracts/module-contracts.md](./contracts/module-contracts.md) | Dependency rules, event catalog, per-module public APIs, 17-type module responsibilities, fixed-step simulation pipeline order, render order, test seams/debug API, Vitest coverage map. |
| [quickstart.md](./quickstart.md) | Prerequisites/setup/commands, `?e2e=1` overrides and debug API, manual validation scenarios mapped to stories and SCs, automated test map, release/DoD checklist, troubleshooting. |

## Development Sequence (13 Phases)

Each phase ends with the same **quality gate**: all existing and newly added Vitest tests pass
(`npm test`), the relevant Playwright specs pass (`npm run test:e2e` once the browser suite
exists for that phase), `npm run build` succeeds and the app is launched manually to test the
new functionality plus regression-check prior features. Defects are fixed before advancing. No
phase exposes an inert button: controls for not-yet-implemented destinations are simply not
shown until the phase that makes them functional (structural lock states may be disabled with a
visible reason once their data exists). Phase names, ordering and gates mirror
[tasks.md](./tasks.md) Phases 1–13 one-to-one.

### Phase 1 — Setup (Shared Infrastructure)

- **Deliverables**: Vite project skeleton (`package.json` with `"type": "module"` and scripts
  `dev`, `build`, `preview`, `test`, `test:e2e`; `vite.config.js` with `base: './'`,
  `index.html`, `src/main.js`, `src/styles/main.css`, `.gitignore`, reserved
  `public/assets/*` folders); dev-only Vitest and Playwright configuration (Chromium
  `webServer`, `?e2e=1` base URL) with zero runtime dependencies.
- **Tests**: tooling can start (`npm run dev`, `npm test`, `npm run test:e2e` configuration)
  without project-code errors.
- **Gate**: the shell is served and the test runners start cleanly.

### Phase 2 — Foundational (Blocking Prerequisites)

- **Deliverables**: all `src/config/*` domain files and `config/index.js` (frozen exports,
  gated `window.__RACE_TEST_OVERRIDES__` merge; five vehicles, six separate upgrade categories
  `engine`, `tires`, `handling`, `brakes`, `nitro`, `boost` with Nitro = +15% capacity/level and
  Boost Capacity = +5% boost power/level); `core/EventBus.js`, `core/GameState.js` (11 states +
  transition table), `core/GameLoop.js`, `core/Renderer.js`, `core/AssetLoader.js`,
  `input/InputManager.js`, `ui/UIManager.js`; `tracks/TrackData.js` (five definitions),
  `entities/TrackObject.js` (obstacle/decoration factory helpers), `ai/WaypointSystem.js`,
  `tracks/TrackManager.js` (smooth centerline, samples, walls, ordered gates, grid slots,
  waypoints, obstacles/decorations, caching), `tracks/TrackCollision.js`;
  `systems/SaveManager.js` core (default save, version guard, structural load/save, deep-copy,
  storage injection/fallback); complete shared rule systems `systems/EconomyManager.js`,
  `systems/GarageManager.js`, `systems/ProgressionManager.js`,
  `systems/UpgradeManager.js` (all reward calculators, idempotent awards/XP, transactions,
  levels/unlocks, ownership/repair, six-category effective/display stats and previews);
  `core/GameEngine.js` composition root and gated debug API; minimal real-data
  `ui/MainMenu.js`, `ui/ModeSelection.js`, `ui/TrackSelection.js` exposing only implemented
  destinations.
- **Tests**: `tests/core/core.test.js` (frozen 11-state enum, transitions, `EventBus`,
  deterministic loop), `tests/systems/configIntegrity.test.js` (non-track config, all six
  categories), `tests/systems/saveManager.test.js` (fresh defaults with six upgrade keys,
  version guard, basic normalization, storage injection), unit suites for
  `economyManager`, `garageManager`, `progressionManager`, `upgradeManager`, and the initial
  Playwright boot smoke in `tests/browser/navigation-and-screens.spec.js`.
- **Gate**: every configuration, save-core and rule-system test passes; Foundation ready for
  independent user stories.

### Phase 3 — US1: Drive a Car on the Industrial Circuit (P1, MVP)

- **Deliverables**: `entities/Vehicle.js`, `PlayerCar.js` (player car built from selected
  vehicle, upgrades and saved damage through the Phase 2 managers); shared
  `physics/VehiclePhysics.js`, `PhysicsEngine.js`, `CollisionSystem.js` (walls/obstacles);
  `tracks/TrackRenderer.js` with reference Industrial Circuit identity and cached layers 1–6;
  car-rendering path in `Vehicle.js` + `Renderer.js` layers 7–9 with cached sprites; solo
  `racing/RaceManager.js` slice (`RaceState` creation, grid placement, input/physics/collision
  pipeline, snapshots); Play path wiring through `MainMenu` → `ModeSelection` →
  `TrackSelection` → `track-start` (solo, `aiCount: 0`, unlocked tracks only; not-yet-implemented
  destinations hidden rather than disabled); minimal `ui/RaceHUD.js` speed/countdown readout.
- **Tests**: `vehiclePhysics.test.js`, `physicsEngine.test.js`, `collisionSystem.test.js`;
  initial Playwright driving smoke in `driving-and-circuit.spec.js` (controls, collisions,
  resize, blur).
- **Gate**: US1 is independently playable: full Industrial Circuit visible/scaled, controls,
  momentum physics, collisions and focus release work end to end without console errors.

### Phase 4 — US2: Complete a Circuit Race Against AI Opponents (P2)

- **Deliverables**: `tracks/CheckpointManager.js`, `racing/LapManager.js`,
  `racing/PositionManager.js`, `racing/CountdownManager.js`; `entities/AICar.js`,
  `ai/RacingBehavior.js`, `ai/AIController.js` (Easy/Normal/Hard, no nitro, shared physics);
  full 6-car/5-lap Circuit flow and scored settlement in `racing/RaceManager.js` using the
  Phase 2 `EconomyManager`/`ProgressionManager` atomically: race coins/XP, level-ups, unlocks,
  achievements, best-lap records, totals, exactly one `save()` per
  scored completion, idempotent `raceId`, zero writes for abandoned/unscored attempts
  (runtime damage and its settlement persistence arrive in Phase 8);
  full `ui/RaceHUD.js` (Canvas layer 9); `ui/ResultsScreen.js` Circuit results; `ui/PauseMenu.js`
  (Resume/Restart/Return to Menu; Settings/Standings omitted until implemented); Circuit
  difficulty/start/Retry/Next Race/Return to Menu wiring in `ModeSelection`, `TrackSelection`,
  `ResultsScreen`, `GameEngine`.
- **Tests**: checkpoint/lap/position/countdown tests, `ai.test.js`, `raceManager.test.js`
  (settlement, idempotency), extended `driving-and-circuit.spec.js` including the **SC-001 timed
  launch-to-first-movement assertion** (< 30 s from fresh profile through `main-play` →
  `mode-circuit-select` → Industrial Circuit `track-start` → hold W → first movement) and
  Easy/Normal/Hard AI completion.
- **Gate**: complete Circuit race from countdown through Results; checkpoint validation,
  positions, HUD, pause, Results actions, exactly-once rewards and SC-001 pass.

### Phase 5 — US3: Set Lap Times in Time Trial (P3)

- **Deliverables**: `racing/TimeTrialManager.js` (baseline/effective record, qualifying-lap
  flags, completion data); `RaceManager` Time Trial extension (`aiCount: 0`, default 3 laps, no
  difficulty/AI, solo grid, atomic Time Trial settlement using Phase 2 reward calculators and
  record persistence); Time Trial HUD/results details in `RaceHUD.js`/`ResultsScreen.js`;
  `main-time-trial` and Time Trial wiring in `ModeSelection`, `TrackSelection`,
  `ResultsScreen`, `GameEngine`.
- **Tests**: `timeTrialManager.test.js`; `tests/browser/time-trial.spec.js` (solo run, lap
  history, records, rewards once, reload persistence, abandoned run no rewards).
- **Gate**: Time Trial completes with correct lap history, per-track records, results and
  exactly-once rewards; reload preserves records.

### Phase 6 — US4: Compete in a Multi-Race Championship (P3)

- **Deliverables**: `racing/ChampionshipManager.js` (start/resume/forfeit, classification,
  points, derived standings, final rewards/unlocks once through Phase 2 managers using runId
  refIds, active → lastCompleted); `RaceManager` championship events (`scored`,
  `isUnscoredRetry`, classification, final-event detection, unscored retries write nothing);
  `ui/ChampionshipStandings.js` overlay and `CHAMPIONSHIP_RESULTS` final screen with
  `standings-new-championship` wired to `GameEngine.startNewChampionshipFromResults()`;
  `main-standings` entry on Main Menu when a run is active/completed; `pause-standings` for
  championship races; championship controls in `ModeSelection`; Results View Standings/Next
  Race/Final Standings/unscored notice; `main-championship` entry; save-after-event and final
  reward idempotency.
- **Tests**: `championshipManager.test.js`; `tests/browser/championship.spec.js` (3-event run,
  standings/resume/forfeit/unscored retry/final rewards once/locked event tracks playable/Main
  Menu Standings entry/Start New Championship).
- **Gate**: championship can be started, resumed after reload, completed, reviewed and rewarded
  exactly once; final-mode Start New Championship and Main Menu Standings entry work.

### Phase 7 — US5: Earn Coins, Gain XP and Level Up (P4)

- **Deliverables**: `ui/PlayerProfile.js` overlay (level, XP, XP to next level, total races,
  total wins, best laps, total coins, Back); `main-profile` entry and `main-level`/`main-xp`/
  `main-coins` readouts in `MainMenu.js` with overlay wiring in `UIManager.js`/`GameEngine.js`;
  complete reward/level-up/unlock/achievement presentation in `MainMenu.js` and
  `ResultsScreen.js` derived strictly from saved state and `RaceResult` (the underlying
  `EconomyManager`/`ProgressionManager` rules and settlement were delivered in Phases 2 and
  4–6).
- **Tests**: profile/reward/level-up/unlock/reload/idempotency portions of
  `tests/browser/garage-and-progression.spec.js`; fixed defects from verification.
- **Gate**: race rewards, XP, levels, unlock notifications, profile totals and idempotency work
  across reloads and retries; every US5 test exercises only implemented functionality.

### Phase 8 — US6: Use Nitro Boost and Manage Damage (P5)

- **Deliverables**: `systems/NitroSystem.js` (energy `[0, effectiveCapacity]`, drain/recharge/
  0.75 s delay, boost multipliers, freeze outside `RACING`, player-only, events; capacity from
  `nitro` upgrade and power from `boost` upgrade via `EffectiveStats`);
  `systems/DamageSystem.js` (impact formula, cooldown, cumulative 0..100, rounded state
  thresholds, capped penalties, repair reset, events); integration into `PhysicsEngine`,
  `CollisionSystem`, `RaceManager`, `RaceHUD`, `Vehicle` (boost/damage effects, visuals, events);
  verification of scored-settlement damage persistence and zero writes for unscored/abandoned
  runs.
- **Tests**: `nitroSystem.test.js`, `damageSystem.test.js`, `tests/browser/nitro-damage.spec.js`
  (boost/HUD/empty-meter/collisions/visuals/max-damage drivability/persisted damage).
- **Gate**: nitro and damage are fully functional, visually communicated, drivable at maximum
  damage and persisted until repaired; repair UI follows in Phase 9.

### Phase 9 — US7: Collect, Upgrade and Repair Vehicles in the Garage (P5)

- **Deliverables**: `ui/GarageUI.js` (five-vehicle roster, focused detail, preview with damage
  overlay, current/next stat bars, six upgrade rows in order `engine`, `tires`, `handling`,
  `brakes`, `nitro`, `boost` with distinct Nitro capacity vs Boost power current/next display,
  repair cost/state, purchase/select/repair/upgrade actions, inline refusals, all testids);
  `ui/VehicleSelection.js` (owned/locked cards, previews, stats, select/buy, messages);
  `main-garage` and `main-car-selection` entries plus screen wiring in `UIManager`/`GameEngine`;
  Titan level-3 grant display and coin vehicle prices; verification that selected vehicle,
  six-category upgrades and saved damage flow into `RaceManager` and measurably affect driving.
  `GarageManager`/`UpgradeManager` rule systems were delivered in Phase 2.
- **Tests**: `tests/browser/garage-and-progression.spec.js` full garage roster/purchase/
  selection/six-category upgrades 0→4/refusals/damage repair/Titan unlock/on-track effects/
  reload persistence; system unit suites re-run.
- **Gate**: from earned coins a player can buy/select/upgrade all six categories and repair
  damage through working UI; refusals leave state unchanged; upgrades measurably change race
  performance and persist after reload.

### Phase 10 — US9: Control Audio and Settings (P6)

- **Deliverables**: `systems/AudioManager.js` (first-gesture unlock, persistent music/SFX/master
  buses, synthesized engine/braking/collision/nitro/countdown/GO/completion effects, three
  lookahead-sequenced music loops, context switching, volume/toggle application, no AudioContext
  before unlock); `ui/SettingsMenu.js` (master/music/SFX sliders, music/SFX toggles, immediate
  application, visible values, persistence; Reset Progress added in Phase 11); Main Menu
  `main-settings` and Pause Menu `pause-settings` entries wired with `UIManager`/`GameEngine`,
  one-time unlock listeners and music context switching for menu/racing/championship/pause/
  results/final standings.
- **Tests**: `audioManager.test.js`; audio/settings portions of
  `tests/browser/persistence-and-settings.spec.js` (silence before gesture, menu music after
  gesture, independent volume/toggle behavior, racing/championship music contexts, Settings
  from Main Menu and Pause with race frozen, persistence after reload).
- **Gate**: audio starts only after the first gesture; settings are functional, independent and
  persistent; no phase depends on US8 screen-completion work.

### Phase 11 — US10: Save, Restore and Reset Progress (P6)

- **Deliverables**: complete `SaveManager` normalization/recovery/migration for every row in
  `data-model.md` §6.1 (including six-category `UpgradeLevels` with `boost`, derived
  level/unlocks, championship invariants, records, transactions, `claimedRewards`, settings,
  quota failure, migrations, deep-copy isolation); Reset Progress in `SettingsMenu.js` with
  shared confirm dialog, Cancel no-op, Confirm fresh save, persisted reset, stale in-memory
  state cleared and Main Menu refreshed; audit that every mutation path saves exactly at its
  documented boundary (purchases/upgrades/selection/repair, scored settlement, championship
  events, settings, level unlocks); save-failure handling (`{ ok: false }`, in-memory playable,
  `save:failed`, non-blocking warning toast).
- **Tests**: expanded `saveManager.test.js` for every recovery row; save/reset/recovery portions
  of `tests/browser/persistence-and-settings.spec.js` (full progress reload, corrupt/partial/
  newer saves, unwritable storage, reset cancel/confirm, abandoned race no rewards).
- **Gate**: all progress categories persist, invalid saves recover safely, reset is confirmed
  and persisted, and save failure is non-fatal.

### Phase 12 — US8: Navigate All Game Screens and Select Tracks (P6)

- **Deliverables**: complete `ui/MainMenu.js` (logo/title, Play, Garage, Car Selection,
  Championship, Time Trial, Track Selection, profile level/XP, coins, Settings, conditional
  Standings entry), complete
  `ui/ModeSelection.js` (three modes, difficulty, championship summary/start/resume/forfeit/
  standings, structural disabled reasons), complete `ui/TrackSelection.js` (all five previews,
  names, difficulty, unlock requirement, best time, availability, start blocking, Back),
  complete `ui/PauseMenu.js` (Resume, Restart, Settings, Standings when applicable, Return to
  Menu confirm, Escape precedence) and `ui/ResultsScreen.js` navigation; full overlay access
  matrix wiring in `UIManager`, `PlayerProfile`, `SettingsMenu`, `ChampionshipStandings`; City
  Circuit, Desert Speedway, Night Circuit and Technical Raceway themes/decorations/previews
  through `TrackData.js`/`TrackRenderer.js`.
- **Tests**: extended `navigation-and-screens.spec.js` walking all eleven screens (including
  Settings controls and Reset dialog from Phases 10–11), all Main Menu entries, Back/Return,
  Escape precedence, focus/inert, confirm dialogs and no-inert-control assertions; all-five-track
  validation in `configIntegrity.test.js` and `checkpointManager.test.js`.
- **Gate**: all eleven screens and five tracks are reachable, functional, consistent and
  navigable with zero inert controls; every test exercises implemented functionality.

### Phase 13 — Polish and Cross-Cutting Concerns

- **Deliverables**: visual polish (vehicle details, textures/barriers, HUD typography,
  damage/nitro effects, transitions); performance optimization (cached static blits, DPR cap,
  collision broad phase, pooled effects, minimal allocations) plus `performance.spec.js`;
  complete unit/browser test maps; `README.md`; final regression fixes.
- **Tests**: `performance.spec.js` (60 FPS sample, 5-lap 6-car run, resize, no page errors);
  full `npm test`, `npm run test:e2e`, `npm run build`, `npm run preview`; every manual scenario
  in `quickstart.md` §4 from a fresh profile including the SC-001 under-30-second stopwatch
  check in §4.1 and the full SC-015 loop; all 57 FRs and 15 SCs traceable.
- **Gate (Definition of Done)**: `npm test`, `npm run test:e2e` and `npm run build` all pass;
  `npm run preview` serves the offline build with no failed app-asset requests; every quickstart
  §4 manual scenario passes from a fresh profile including the full SC-015 loop; every
  constitution Definition-of-Done item is checked; all FR-001–FR-057 and SC-001–SC-015 are
  verified; all six upgrade categories with distinct Nitro capacity and Boost Capacity power
  effects are verified; SC-001 is verified under 30 seconds by the automated test and manual
  stopwatch check.
