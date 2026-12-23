# Research: 2D Top-Down Racing Game

**Feature**: `specs/001-top-down-racing-game` | **Date**: 2026-12-16 | **Plan**: [plan.md](./plan.md)

All Technical Context unknowns are resolved below; no `NEEDS CLARIFICATION` items remain.
Concrete balance values referenced here are specified in
[contracts/config-contract.md](./contracts/config-contract.md).

## R-01 — Build tooling and module stack

- **Decision**: Vanilla JavaScript (ES2022, ES modules) with Vite as dev server and static build
  tool; zero runtime dependencies beyond browser APIs. Node.js 22 LTS and npm 10 for tooling.
  `package.json` uses `"type": "module"`; Vite base is `./` so the built `dist/` works from any
  static path.
- **Rationale**: Vite gives fast dev reloads, native ES-module bundling and a static offline
  build without adding framework runtime weight or a backend. The constitution mandates plain
  HTML5/CSS3/JavaScript/Canvas.
- **Alternatives considered**: Webpack (heavier configuration), Parcel (less common test
  integration), no build step (no module bundling/minification, weaker test tooling),
  React/Vue (unnecessary framework weight, constitution specifies vanilla ES6+).

## R-02 — Rendering approach and layers

- **Decision**: Canvas 2D rendering for the racing environment and continuous HUD. The racing
  scene draws in the required order: (1) background, (2) track surface, (3) track markings,
  (4) barriers, (5) track decorations, (6) checkpoints and finish line, (7) racing vehicles,
  (8) nitro and collision effects, (9) in-game HUD. Layers 1–6 are rendered once per track into
  cached offscreen canvases by `TrackRenderer` at load; layers 7–8 are drawn per frame from
  pre-rendered car sprites (cached per vehicle design) and pooled particle effects; layer 9 is
  drawn by `RaceHUD` in screen space. Menus, pause, results, standings, profile and settings are
  HTML/CSS overlays managed by DOM UI modules. `Renderer` owns the single canvas, clears it,
  blits the cached track layer, then draws dynamic layers.
- **Rationale**: Caching static track layers and car sprites keeps per-frame work to a few
  `drawImage` calls plus effects/HUD, meeting the 60 FPS target and avoiding duplicated track
  drawing code across the five tracks. Canvas HUD satisfies the reference's pixel-inspired HUD
  and keeps continuous elements off the DOM.
- **Alternatives considered**: Redrawing full vector track geometry each frame (expensive path
  work per frame), WebGL (disproportionate complexity for a 2D arcade game), DOM/CSS-only game
  (poor fit for rotation/physics rendering).

## R-03 — Fixed top-down camera and scaling

- **Decision**: Every track occupies a 1600×1000 world-unit space. `Renderer` computes a
  fit-contain transform (`scale = min(viewportW / 1600, viewportH / 1000)`) with centering
  offsets, never rotates the camera, and scales with `devicePixelRatio` capped at 2. On window
  or container resize, the canvas backing store and transform are recomputed and the scene
  redraws immediately. Letterbox bars use the dark industrial theme. The canvas fills the
  viewport below nothing (HUD is drawn inside the canvas), while DOM screens overlay it.
- **Rationale**: A fixed world size with fit-contain scaling guarantees the whole circuit is
  always visible at desktop window sizes from 1280×720 to 2560×1440, satisfies "no camera
  rotation", and keeps all gameplay logic in world units independent of display size.
- **Alternatives considered**: Camera that follows the player (violates fixed whole-circuit
  requirement), stretch-to-fill scaling (distorts the scene), per-track canvas aspect ratios
  (adds layout complexity without benefit).

## R-04 — Procedural visuals and audio versus binary assets

- **Decision**: All shipped visuals are drawn procedurally on Canvas (track layers, car
  sprites, textures via generated patterns, previews) and all audio is synthesized with the
  Web Audio API. `public/assets/{cars,tracks,backgrounds,textures,barriers,effects,audio,fonts}`
  are kept as reserved folders with `.gitkeep` files; `AssetLoader` builds and caches procedural
  assets during `LOADING` and can load optional static files if added later.
- **Rationale**: The game must work offline with no external APIs or paid services, and the
  referencing environment has no bundled binary assets. Procedural generation guarantees
  consistent visual identity, small repository size, deterministic tests, and zero licensing
  risk while still allowing future asset files in the reserved folders.
- **Alternatives considered**: Downloading stock images/audio (network dependency, licensing,
  not offline), hand-drawing 5 track images and 5 car sprites in the planning phase (no source
  assets exist; procedural drawing from track data keeps previews consistent with layouts).

## R-05 — Game loop, timing, and loop order

- **Decision**: `GameLoop` drives `requestAnimationFrame`. Each frame computes raw delta time,
  clamps it to a maximum of 0.05 s (tab switches, long stalls), and feeds an accumulator that
  runs fixed 1/120 s simulation steps (maximum 6 steps per frame; excess time is dropped to
  avoid a spiral of death). Each simulation step executes in this order: (1) input processing,
  (2) physics updates (nitro energy + vehicle integration using current controls),
  (3) AI updates (compute AI control intents for the next step), (4) collision detection and
  response, (5) race state updates (checkpoints, laps, timers, positions, finish), then
  audio/effect event dispatch; rendering happens once per animation frame after the steps.
  Authors may pass `?e2e=1` with test config overrides (short countdown, 1 lap, 1 opponent) for
  browser tests.
- **Rationale**: A fixed physics step with delta-time accumulation gives identical behavior at
  30, 60, 120 or 144 Hz, makes physics unit-testable, and matches the requested responsibilities
  separation. Clamping prevents spiral-of-death and tunneling issues.
- **Alternatives considered**: Variable-dt physics (frame-rate dependent steering and
  collisions), one update per rAF with dt only (non-deterministic tests), `setInterval` physics
  (decoupled from rendering and drift-prone).

## R-06 — Game state machine and UI overlay model

- **Decision**: `GameState` is a frozen enum with the eleven required states: `LOADING`,
  `MAIN_MENU`, `MODE_SELECTION`, `TRACK_SELECTION`, `CAR_SELECTION`, `GARAGE`, `COUNTDOWN`,
  `RACING`, `PAUSED`, `RESULTS`, `CHAMPIONSHIP_RESULTS`. Only one state is active at a time and
  `GameEngine.changeState(next, payload)` enforces an explicit transition table. The three
  remaining spec screens — Player Profile, Settings and Championship Standings — are full-screen
  overlay views managed by `UIManager`'s view stack on top of the active base state
  (Profile over `MAIN_MENU`; Settings over `MAIN_MENU` or `PAUSED`; Standings over `MAIN_MENU`,
  `MODE_SELECTION`, `PAUSED` in championship races, or `RESULTS` for championship events, plus
  the full-screen `CHAMPIONSHIP_RESULTS` state in final mode). While an overlay is open the
  base state is suspended; in-race overlays are only opened from `PAUSED`, so the race stays
  frozen. The full overlay access matrix, transition table and screen inventory are in
  [contracts/ui-contract.md](./contracts/ui-contract.md).
- **Rationale**: Matches the requested state list exactly while still delivering all eleven
  spec screens; overlays avoid duplicating menu states and let Settings/Profile/Standings open
  from multiple contexts.
- **Alternatives considered**: Adding three more enum states (deviates from requested list,
  duplicative transitions), separate HTML pages (breaks single-page state persistence).

## R-07 — Arcade vehicle physics model

- **Decision**: One shared physics implementation (`VehiclePhysics.step`) used by every car;
  behavior differences come only from configuration and effective statistics. Each vehicle
  keeps: position `x, y`, velocity `vx, vy` (world units/s), rotation `angle` (radians),
  forward/lateral decomposition, control intent (`throttle`, `brake`, `steer`, `nitro`),
  effective stats, nitro energy, damage, and collision radius (15 units). Each fixed step:
  1. Decompose velocity into longitudinal (`vLong`) and lateral (`vLat`) components.
  2. Engine: `vLong += acceleration × accelFactor × (1 − clamp(vLong / effectiveMaxSpeed, 0, 1)) × dt`
     while accelerating. Brake input decelerates toward zero; holding brake at zero engages
     reverse up to `reverseSpeedFactor × effectiveMaxSpeed` with `reverseAccelFactor`.
  3. Coast: rolling resistance (55 u/s²) reduces speed magnitude toward zero when no input.
  4. Lateral grip: `vLat *= exp(−effectiveGrip × dt)` where
     `effectiveGrip = gripBase × handling × (1 + tires bonus)`.
  5. Steering: steering input is smoothed at `steerInputResponse` per second; angular change
     `angle += steer × turnRateBase × handling × turnFactor × (reverse ? −1 : 1) × dt`, where
     `turnFactor` scales linearly from 0 at standstill to 1 at `turnSpeedRef` and falls by
     `highSpeedTurnFalloff` at top speed. This makes turning tighter at low speed and wider at
     high speed.
  6. Recompose world velocity, integrate position.
  7. Effective stats combine base vehicle stats, upgrade levels, nitro boost and damage
     penalties (pure function in `UpgradeManager`).
- **Rationale**: This forward/lateral arcade model produces drifting, momentum and
  speed-dependent turning with simple math, is fully unit-testable as a pure function, and
  supports every requested behavior (acceleration, braking, reverse, friction, momentum,
  collision response) without a rigid-body engine.
- **Alternatives considered**: Bicycle model (more realistic but harder to tune and test for
  arcade drifting), full rigid-body with inertia tensors (overkill, complex collisions),
  velocity-aligned movement (lacks drift/momentum feel).

## R-08 — Track data model and runtime construction

- **Decision**: `TrackData.js` holds five self-contained data definitions (Industrial Circuit,
  City Circuit, Desert Speedway, Night Circuit, Technical Raceway) with: id, name, description,
  difficulty (1–5), theme/palette, world size (1600×1000), `roadWidth`, `centerline` control
  points (closed loop), `checkpointCount`, optional `grid` positions (defaults derived behind
  the finish line), `obstacles` (collidable circles/rects with draw kind) and `decorations`
  (non-colliding, layered). `TrackManager` builds a runtime `BuiltTrack` per track: smooths the
  closed centerline (Catmull-Rom) into arc-length-parameterized samples; derives the road
  polygon, left/right boundary wall segments (used for rendering and collision), checkpoints
  (evenly spaced gates with index 0 = finish line), 6 staggered grid slots behind the finish
  line, AI waypoints (samples with curvature-derived target speeds), and bounds checks.
  Track data never imports rendering or physics code; `TrackRenderer` and `TrackCollision`
  consume the built track. Industrial Circuit is defined first and uses the reference palette:
  dark industrial tiled floor, grey asphalt, white edge markings, red-and-white barriers,
  central industrial obstacles/decorations and a checkered finish line.
- **Rationale**: Keeping tracks as pure data plus one builder lets new tracks be added without
  touching core logic, guarantees every track has consistent boundaries, checkpoints, grids and
  waypoints, and lets previews be rendered from the same data.
- **Alternatives considered**: Hand-authored collision images (hard to validate and render),
  per-track custom logic (violates "never duplicate track rendering"), tile maps (poor fit for
  smooth racing curves).

## R-09 — Collision detection and response

- **Decision**: Vehicles are circles (radius 15). `TrackCollision` exposes static collision
  geometry: wall segments along both road edges, obstacle circles/rects, plus road-containment
  and nearest-centerline queries. `CollisionSystem`, run after physics each step:
  1. Resolves each car against wall segments and obstacle shapes (closest-point penetration,
     push-out along normal, reflect normal velocity with restitution 0.35, apply tangential
     friction).
  2. Resolves car-car pairs (circle-circle; equal-mass impulse with restitution 0.4 and
     positional separation) using a simple broad-phase radius check (6 cars — O(n²) is trivial).
  3. Produces collision events `{ a, b, impactSpeed, x, y, normal }` consumed by
     `DamageSystem`, `NitroSystem` effects, `AudioManager` and `Renderer` particles.
  Impact speed is the closing speed along the contact normal before resolution; every contact
  event is forwarded to DamageSystem, where low-speed impacts deal only the minimum damage and
  higher-speed impacts scale upward (R-14).
- **Rationale**: Circle-vs-segment collisions are simple, robust against tunneling at 120 Hz
  fixed steps (max travel ≈ 4 units per step), and keep cars inside the circuit. Collision
  events decouple physics from damage/audio/effects.
- **Alternatives considered**: OBB/SAT car shapes (added complexity for little visual gain),
  tile-grid collision (awkward for smooth barriers), polygon clipping (overkill for 6 cars).

## R-10 — Checkpoint and lap validation

- **Decision**: Each built track has ordered gates: gate 0 is the finish line, gates 1..N are
  checkpoints in racing direction, each a segment spanning the road width with a forward normal.
  Each vehicle tracks `nextGateIndex` (starts at 1) and its previous position. After each
  collision step, `CheckpointManager` tests the swept segment (previous → current position)
  against the expected gate only (segment-segment intersection) and requires crossing in the
  forward direction. Passing the expected checkpoint advances `nextGateIndex`; crossing the
  finish gate (0) counts a lap only when `nextGateIndex` wrapped to 0 (all checkpoints passed).
  After a valid finish crossing the index resets to 1. Crossings out of order, backward
  crossings and skipped gates are ignored (no lap, no progress credit). Reversing over the
  finish line never decrements or increments laps.
- **Rationale**: Swept, ordered and directional gate validation makes checkpoint skipping,
  infield shortcuts and reverse-line exploits impossible while being deterministic and cheap.
- **Alternatives considered**: Distance-to-point checks (can be triggered without passing the
  gate), "all checkpoints visited in any order" sets (allows cutting), time-based plausibility
  checks (unreliable).

## R-11 — AI navigation, difficulty and recovery

- **Decision**: `AIController` drives each `AICar` using waypoint-based navigation with the
  same `Vehicle` physics and control intent interface as the player (no AI-only movement).
  `WaypointSystem` precomputes waypoints with position, racing-line lateral offset, tangent and
  a curvature-derived `speedLimit`. Each AI tick: pick the look-ahead target waypoint (distance
  scaled by current speed and `lookAheadFactor`); steering = clamped heading error ×
  `steeringGain`; desired speed = minimum upcoming `speedLimit` over the braking-distance
  window × `speedFactor`; throttle/brake are applied to approach that speed; nearby-car
  detection (ahead cone/radius) adds a lateral steering offset and, if very close, lifts
  throttle, scaled by `avoidanceSkill`; occasional `mistakeRate` steering jitter reduces
  precision on easier levels. Recovery: if speed stays below a threshold while throttle is
  applied for `stuckTime`, or the car is off the road, it enters recovery (reverse briefly,
  steer toward the nearest waypoint ahead, or reseat onto the nearest waypoint with the correct
  heading after `recoveryDelay`, never advancing `nextGateIndex` progress artificially).
  Difficulty presets (Easy/Normal/Hard) configure `speedFactor`, `corneringFactor`,
  `steeringGain`, `lookAheadFactor`, `avoidanceSkill`, `recoveryDelay` and `mistakeRate`.
  AI vehicles are held during countdown and never use nitro.
- **Rationale**: Waypoints with corner-speed planning give competitive, mistake-tolerant
  opponents; difficulty presets change measurable parameters; reusing player physics and
  checkpoint progress keeps competition fair and positions accurate.
- **Alternatives considered**: Pure pursuit on centerline without speed planning (corners
  overshot), full racing-line optimization (unnecessary complexity), rubber-banding
  (not requested; would complicate balance and tests).

## R-12 — Race lifecycle, positions and finish ordering

- **Decision**: `RaceManager` owns a shared `raceState` (`mode`, `trackId`, `difficulty`,
  `laps`, `status`, `elapsed`, `vehicles`, `results`). On race start it builds the player car
  (`PlayerCar`) and AI cars (`AICar`, 5 rivals for Circuit/Championship; none for Time Trial),
  places them on the track grid (AI rivals in slots 1–5, player in slot 6 for Circuit and
  Championship; player in slot 1 for Time Trial), resets nitro to full and keeps existing
  vehicle damage, sets state `COUNTDOWN`, and lets `CountdownManager` run 3-2-1-GO (1.0 s per
  number, GO shown 0.8 s). All vehicles are frozen until GO; the race timer starts at GO.
  After GO, `CheckpointManager` validates gates in order and `LapManager` consumes validated
  lap events to record lap times, increment laps and mark finished vehicles with finish time
  and order. `PositionManager` ranks every vehicle each step: finished cars first by finish
  order, then unfinished cars by validated course progress
  `lapsCompleted × lapLength + prevGateArc + fraction × (nextGateArc − prevGateArc)`, where
  `gatesPassed = nextGateIndex === 0 ? N : nextGateIndex − 1`, `prevGateArc` is gate
  `gatesPassed`'s arc length (0 for gate 0), `nextGateArc` is the expected gate's arc length
  (`lapLength` when the expected gate is the finish gate 0), and `fraction` clamps the projected
  centerline arc length between those two gates. Cutting the infield therefore cannot inflate
  position. When the player finishes the final lap, the race ends for the player: finished cars
  keep their order and times; unfinished cars are ranked by validated course progress and have
  no finish time (shown without a total time).
  `RaceManager` assembles `RaceResult`, performs `EconomyManager` awards, calls
  `ProgressionManager`, `GarageManager` (damage persistence), `TimeTrialManager` /
  `ChampionshipManager` as applicable and `SaveManager`, then transitions to `RESULTS`.
  Pausing (`PAUSED`) freezes physics, timers and nitro; restarting from pause creates a fresh
  race attempt with a new `raceId` and no rewards for the abandoned attempt. Retrying from
  Results starts a fresh scored attempt in Circuit Racing and Time Trial; in Championship, an
  already-scored event retry is an unscored practice run that leaves points, standings and
  rewards untouched.
- **Rationale**: A single race state shared by race systems satisfies the spec's consistency
  requirement; the ordering rule matches the spec's documented assumption for AI finishing
  order.
- **Alternatives considered**: Waiting for all AI to finish (slower results, AFK risk),
  computing positions purely by lap count (inaccurate mid-lap ordering).

## R-13 — Nitro system

- **Decision**: `NitroSystem` manages each vehicle's nitro energy (player uses it; AI has none)
  with energy in `[0, effectiveCapacity]`: starts full each race; activation requires race
  running, Space held and energy > 0; while active, energy drains at 28/s and the vehicle gets
  `boostAccelMultiplier = 1 + 0.9 × powerFactor` and `boostMaxSpeedMultiplier = 1 + 0.18 ×
  powerFactor` (base 1.9× acceleration, 1.18× max speed); when not active, energy recharges at
  10/s after a 0.75 s delay since boosting stopped; frozen during countdown and pause. The
  Nitro upgrade raises energy capacity by 15% per level; the separate Boost Capacity upgrade
  raises boost power by 5% per level (scaling the excess over 1.0 of both boost multipliers).
  Nitro emits events for boost start/stop, drain state and empty (renderer flame/trail + HUD
  meter; audio boost loop/one-shot).
- **Rationale**: Simple, tunable energy model with a clear risk/reward window; 1.9×/1.18×
  keeps boost decisive on straights without replacing normal driving; energy is a per-race
  resource tied to the garage upgrade.
- **Alternatives considered**: Coins-per-boost (pay-to-win, conflicts with free boost meter),
  instant full-meter recharge on laps (less skill-based).

## R-14 — Damage and repair system

- **Decision**: `DamageSystem` listens to collision events. Damage per event:
  `raw = clamp(1 + max(0, impactSpeed − 60) × 0.14, 1, 25)` — every collision event inflicts
  at least 1 damage point (so collisions always increase the indicator unless already at the
  100 cap), scaling upward above 60 u/s and capped at 25 per event — ignored for the same
  vehicle within a 0.35 s cooldown, accumulated into `damage ∈ [0, 100]`. Visual states are
  derived from the displayed rounded percentage: clean 0–24, minor 25–49, heavy 50–74,
  critical 75–100 (distinct overlay/scorch/smoke presentation). Performance penalty grows
  linearly with damage: at 100 damage
  `maxSpeed −12%`, `acceleration −10%`, `handling −12%` (never immobilizing). Repair cost is
  `ceil(damage) × 2` coins (0 damage = no repair offered); repairing deducts via
  `EconomyManager` and resets damage to 0. Race damage is held on the runtime vehicle and
  written to the selected vehicle's garage damage value at scored race end (abandoned races
  persist nothing); repairs persist immediately. Damage persists across sessions until repaired,
  and the vehicle always remains drivable.
- **Rationale**: Collision damage is visible, meaningful but forgiving; costs scale with
  damage; the cap and moderate penalties satisfy "not permanently unusable".
- **Alternatives considered**: Random parts failure (frustrating, hard to test), destruction
  state (violates "never permanently unusable").

## R-15 — Economy, rewards and idempotency

- **Decision**: `EconomyManager` owns the coin balance and the ledger. Every award has a
  deterministic `refId` defined in [config-contract.md](./contracts/config-contract.md) §6
  (e.g. `race:<raceId>:completion`, `race:<raceId>:laps`, `race:<raceId>:win`,
  `race:<raceId>:xp`, `tt-first:<trackId>`, `tt-complete:<raceId>:xp`,
  `tt-best:<trackId>:<lapId>:xp`, `championship:<runId>:final`, `level:<newLevel>`).
  `awardCoins(refId, amount, category)` returns already-claimed (no-op) if `refId` exists in
  `claimedRewards`; otherwise it records the `refId`, increments coins, appends a
  `CoinTransaction` `{ id, type, amount, category, refId, balanceAfter, timestamp }`, and
  emits `coins:changed`. `ProgressionManager.addXp(refId, amount)` uses the same
  claimed-reward array, with distinct `:xp` refIds, to prevent duplicate XP.
  `spendCoins(amount, category, refId)` rejects (returns `{ ok: false, reason:
  'INSUFFICIENT_FUNDS' | 'INVALID_AMOUNT' }`) when balance < amount or amount ≤ 0, otherwise
  deducts, appends a balance-annotated transaction and emits `coins:changed`; spend refIds are
  never added to `claimedRewards`. Reward amounts come from `src/config/economy.js` and are
  computed by `EconomyManager` (`calculateRaceRewards`, `calculateTimeTrialFirstReward`,
  `calculateTimeTrialCompletionXp`, `calculateTimeTrialBestLapReward`,
  `calculateChampionshipRewards`, `calculateRepairCost`). Transactions keep the last 200
  entries; `claimedRewards` is never truncated. Managers do not call `save()` inside
  per-frame loops; the top-level action boundary or scored race settlement calls
  `SaveManager.save()` once after the in-memory mutations complete.
- **Rationale**: Deterministic refIds make duplicate claims impossible across retries, UI
  re-renders and browser reloads, and the transaction log satisfies "save transactions" and
  auditability.
- **Alternatives considered**: Per-screen guard flags (lost on reload), timestamp-based
  dedupe (fragile), no ledger (fails spec).

## R-16 — Progression, unlocks and upgrade categories

- **Decision**: `player.xp` is lifetime XP; level is derived from cumulative thresholds using
  `xpForLevel(level) = 100 + (level − 1) × 50` (level 2 at 100 XP, level 3 at 250, level 4 at
  450, level 5 at 700, level 6 at 1000, level 7 at 1350, level 8 at 1750, and so on). On load,
  level is recomputed from XP. `ProgressionManager.addXp(refId, amount)` is idempotent via the
  claimed-reward namespace, processes multiple level-ups in one call, emits `levelup` events
  `{ previousLevel, level, coinReward, unlockedTracks, unlockedVehicles }`, awards the
  configured level-up coin reward (`level:<n>` refId), and adds level-unlocked tracks/vehicles to
  `tracks.unlocked` / `garage.ownedCars`. Track unlocks: City Circuit at level 2, Desert
  Speedway at level 4, Night Circuit at level 6, Technical Raceway at level 8 (Industrial is
  free). Vehicle unlocks: Titan GT at level 3; Drift Fox, Vortex X and Phantom RS are coin
  purchases. **Upgrade categories**: implement the constitution's six separate categories —
  Engine, Tires, Handling, Brakes, Nitro and Boost Capacity. Nitro raises only nitro energy
  capacity; Boost Capacity raises only boost power. Both are stored per vehicle in
  `UpgradeLevels` and are configured independently.
- **Rationale**: Lifetime XP with derived level is tamper-resistant and simple to validate;
  deterministic thresholds make levels, unlocks and tests predictable. Six categories match
  FR-038/SC-008 and the constitution, with distinct observable effects for Nitro and Boost
  Capacity.
- **Alternatives considered**: Storing XP within level (more invalid-state combinations),
  merging Nitro and Boost Capacity (violates the constitution and removes one distinct upgrade
  effect), fixed per-level XP (flat pacing).

## R-17 — Save data, validation, migration and failure handling

- **Decision**: `SaveManager` reads/writes one LocalStorage key `top-down-racing.save` holding
  a JSON object with `version: 1` (structure in
  [contracts/save-data-contract.md](./contracts/save-data-contract.md) and
  [contracts/save-schema.json](./contracts/save-schema.json)). Loading runs:
  `JSON.parse` (guarded) → version check → ordered migrations when registered → structural
  type checks → normalization/sanitization against config (derives level, ensures starter
  content, filters unknown IDs, clamps numbers, fills defaults). Any parse error, non-object
  value, unknown/newer version or
  unrecoverable structure yields a fresh default save (and logs a console warning) without
  throwing. Writes are guarded against quota/security errors; a failed write keeps the session
  playable and returns `{ ok: false }`. `resetProgress()` writes and returns a fresh default
  save. `save()` is called after every persisted mutation (transactions, XP, upgrades,
  purchases, repairs, race completion, championship updates, settings changes, reset).
- **Rationale**: LocalStorage is mandated by the constitution; one validated, versioned
  document with deterministic defaults and a migration registry handles missing, corrupted and
  future data safely and satisfies "never trust invalid save data".
- **Alternatives considered**: IndexedDB (unnecessary async complexity, not mandated), multiple
  keys (partial-write inconsistency), storing derived values without recomputation (tampering).

## R-18 — Audio architecture

- **Decision**: `AudioManager` uses one lazily created `AudioContext`, created/resumed only
  after the first user gesture (`pointerdown`/`keydown`) per autoplay rules. Graph:
  source → category gain (music bus, sfx bus) → master gain → destination. Settings map
  directly to master/music/sfx gains and bus mutes (toggles). Sounds are synthesized: engine
  loop (oscillator pair + low-pass, pitch/volume driven by speed/throttle, with load change
  for acceleration/braking), noise-based collision burst scaled by impact, nitro whoosh/loop,
  countdown beeps (3-2-1) and race-start tone, race-complete fanfare, and three procedural
  music loops (menu, racing, championship) sequenced with a lightweight lookahead scheduler.
  Audio buffers/oscillator templates are created once and reused; the audio clock schedules
  music notes so gameplay loops never allocate audio nodes per frame (engine/nitro loops are
  persistent nodes whose parameters are updated). The music context is derived from the game
  flow:
  - `menu`: Main Menu, Mode Selection, Track Selection, Vehicle Selection, Garage, free-play
    Results, and Player Profile/Settings overlays opened over menu screens.
  - `racing`: Circuit Racing and Time Trial countdown, race and pause (Settings opened from
    pause keeps the paused race context).
  - `championship`: championship event countdown, race and pause, championship event Results,
    the Championship Standings overlay, and Championship Results.
  No music or effect starts before the first user gesture; the requested context is remembered
  and starts as soon as audio is unlocked.
- **Rationale**: Web Audio synthesis meets the zero-asset/offline constraint, provides precise
  volume separation and respects autoplay restrictions.
- **Alternatives considered**: HTMLAudioElement with audio files (need binary assets, coarse
  volume/timing control), external streaming (forbidden network dependency).

## R-19 — UI architecture and navigation

- **Decision**: `UIManager` mounts DOM screens into `#ui-root` and keeps a registry of screen
  modules implementing `{ mount(context), onShow(payload), onHide(), refresh() }`; it subscribes
  to `GameEngine` state changes and manager events (coins, XP, level-up, toasts). Each screen
  module builds its own DOM once at mount and updates dynamic values on show/refresh.
  Screens are toggled with CSS classes (no router). A confirm dialog component (in
  `UIManager`) handles destructive actions (reset progress, restarting an active championship,
  abandoning an unfinished race from Pause). Toasts show level-ups, purchase results,
  insufficient-funds refusals and unlock notifications.
  Keyboard shortcuts are limited to gameplay keys handled by `InputManager`; DOM buttons are
  native focusable elements. The complete screen/element/action contract is in
  [contracts/ui-contract.md](./contracts/ui-contract.md).
- **Rationale**: Static DOM screens with centralized navigation avoid framework overhead,
  keep menus accessible and styleable with CSS3, and cleanly separate UI from Canvas gameplay.
- **Alternatives considered**: Canvas-drawn menus (hard to make accessible/responsive), SPA
  router framework (unnecessary dependency).

## R-20 — Testing strategy and browser automation

- **Decision**: Vitest runs in Node environment for pure modules: physics (`VehiclePhysics`,
  `CollisionSystem`), racing (`CheckpointManager`, `LapManager`, `PositionManager`,
  `CountdownManager`, `RaceManager`, `TimeTrialManager`, `ChampionshipManager`), AI
  (`WaypointSystem`, `AIController`), systems (`EconomyManager`, `GarageManager`,
  `UpgradeManager`, `NitroSystem`, `DamageSystem`, `ProgressionManager`, `SaveManager` with a
  fake storage, `AudioManager` with a mocked `AudioContext`), and config integrity (all tracks
  build valid geometry with barriers/checkpoints/grid; all vehicles/upgrades/rewards resolve).
  Playwright (`tests/browser/`) runs against the Vite dev server using Chromium and uses:
  - `page.addInitScript` to set `window.__RACE_TEST_OVERRIDES__` (e.g.,
    `gameplay.countdown.stepSeconds: 0.15`, `gameplay.countdown.goDisplaySeconds: 0.1`,
    `gameplay.race.laps: 1`, `gameplay.race.aiCount: 1`, `gameplay.timeTrial.laps: 1`,
    `economy.championship.events: ['industrial-circuit']`, `economy.championship.laps: 1`)
    merged into config only when the URL has `?e2e=1`.
  - `window.__racingGame` debug API (`getState()`, `getSnapshot()`,
    `test.setPlayerAutopilot(true)`, `test.getPerfSample()` enabled only with `?e2e=1`) so
    browser tests can assert state/snapshots and let the same physics/AI/checkpoint pipeline
    complete a race deterministically. Real keyboard events are
    used for driving checks, menu interactions, garage actions and persistence.
  - A fresh browser context (empty LocalStorage) per test for deterministic saves.
- **Rationale**: Unit tests give fast, precise coverage of game rules; Playwright verifies the
  real browser integration (menus, race flow, garage, persistence). Test overrides shorten
  races without bypassing checkpoint/lap validation or reward logic.
- **Alternatives considered**: Testing race completion by manually steering for minutes
  (slow/flaky), mocking everything in jsdom only (doesn't prove browser integration).

## R-21 — Performance strategy

- **Decision**: Hot-path rules: no per-frame DOM writes (HUD on canvas, DOM updated only on
  state/events), pre-allocated scratch vectors and reusable objects in physics/collision, car
  sprites and static track layers pre-rendered offscreen, particle pools with hard caps (e.g.,
  150 particles), capped `devicePixelRatio` (≤2), no per-frame array/object literals inside
  physics/rendering loops, collision checks only against nearby segments/vehicles (bounds
  pre-check), and single canvas with no CSS filters/shadows on animated layers. Track previews
  are cached once per track. A performance measurement helper in the E2E hook samples rAF
  intervals for a quick regression check.
- **Rationale**: Meets 60 FPS on desktop and keeps the loop non-blocking; addresses
  constitution principle V directly.
- **Alternatives considered**: WebGL batching (unnecessary), offscreen worker physics (complex
  message passing for 6 cars), CSS transforms on DOM cars (incompatible with Canvas track).

## R-22 — Countdown, race HUD and results data

- **Decision**: `CountdownManager` emits `tick` (3, 2, 1) and `go`; the HUD renders the current
  number centered and large (with a "GO!" flash), and vehicles stay frozen until `go`. HUD
  layout in canvas screen space: top-left position (`POS 3/6`), top-center race timer
  (`MM:SS.cs`), top-right lap counter (`LAP 2/5`) with a small secondary line showing coins
  and player level (constitution HUD requirement), bottom-left nitro meter (bar + label,
  amber while boosting, dim when empty), bottom-right speed (`182 KM/H`) and damage bar
  (`DMG 34%`), coin reward toasts below the lap counter, and countdown in the center. Results
  data is assembled by `RaceManager` and includes: final position, total time, per-lap times,
  best lap, reward breakdown (`completion`, `laps`, `win`, `championship` where applicable),
  total coins, XP breakdown and total, new personal records, unlocked items and level-up
  notices. "Next Race" semantics follow the spec assumption: next championship event in
  Championship (on the final event's results the button is labelled "Final Standings" and opens
  `CHAMPIONSHIP_RESULTS`); otherwise the next unlocked track in track order for the same mode;
  disabled with an explanation when none exists. "Retry" starts a fresh scored attempt for
  Circuit Racing and Time Trial; for an already-scored Championship event it starts an unscored
  practice retry (zero rewards, standings untouched) and the results display an "Unscored
  retry" notice while preserving the official championship context for "Next Race".
- **Rationale**: Meets the required HUD positions and constitution additions in one canvas
  layer; a single result object feeds results UI, rewards and saves consistently.
- **Alternatives considered**: DOM HUD (per-frame DOM updates are slower and conflict with
  layer order 9 on canvas).

## Open questions

None. All Technical Context items are resolved; R-16 aligns the six separate upgrade categories
with the constitution, and no governance exceptions remain.
