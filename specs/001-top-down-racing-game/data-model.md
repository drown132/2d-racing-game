# Data Model: 2D Top-Down Racing Game

**Feature**: `specs/001-top-down-racing-game` | **Date**: 2026-12-16 | **Plan**: [plan.md](./plan.md)

This document defines the persistent save model, the static configuration entities, and the
runtime entities that flow through the game systems. Balance values, IDs, and tables referenced
here are normative in [contracts/config-contract.md](./contracts/config-contract.md); the saved
JSON shape is normative in [contracts/save-data-contract.md](./contracts/save-data-contract.md)
and [contracts/save-schema.json](./contracts/save-schema.json).

## 1. Conventions

- **IDs** are kebab-case strings from configuration: `starter-gt`, `drifter`, `vortex`, `titan`,
  `phantom` (vehicles); `industrial-circuit`, `city-circuit`, `desert-speedway`,
  `night-circuit`, `technical-raceway` (tracks); `engine`, `tires`, `handling`, `brakes`,
  `nitro`, `boost` (upgrades); `player`, `rival-voss`, `rival-reyes`, `rival-park`, `rival-stone`,
  `rival-turner` (competitors); `easy`, `normal`, `hard` (difficulty);
  `circuit`, `time-trial`, `championship` (race modes).
- **Times** are integer milliseconds in persisted data and race results; the live timer may
  accumulate in seconds but is rounded to integer milliseconds when recorded. Display uses
  `M:SS.mmm` or `MM:SS.cs` as specified in the UI contract.
- **World units** are logical track units on a 1600×1000 track; speed is units/second. World
  units are never persisted.
- **Persistence boundary**: only `SaveData` (and its nested objects) is written to
  LocalStorage. Runtime objects (race state, vehicle physics state, built tracks, rendered
  layers, UI session) are reconstructed on load and never stored directly. All race-derived
  save changes are committed atomically when a **scored** race/run completes.

## 2. Entity Relationships

- `SaveData` 1—1 `PlayerProfile`, `GarageState`, `TrackUnlockState`, `ChampionshipState`,
  `Records`, `Settings`; 1—N `CoinTransaction`; 1—N claimed reward refIds.
- `GarageState` 1—N owned `VehicleDefinition` references, each with 1—1 `UpgradeLevels` (six
  categories) and 1—1 damage value; `selectedCar` references one owned vehicle.
- `ChampionshipRun` 1—N `ChampionshipEvent`; each completed event 1—N
  `ClassificationEntry` referencing a competitor ID. Standings were derived from
  classifications and are not stored separately.
- `Records` 1—N `BestLapRecord`, keyed by track ID (at most one per track).
- `RaceState` 1—N runtime `Vehicle` (1 player `PlayerCar` + 0–5 `AICar`); `RaceState` belongs
  to 0—1 `ChampionshipRun` context (`runId`, `eventIndex`); on finish it produces 1 `RaceResult`
  whose reward/record/stat/championship effects are committed to `SaveData` when `scored`.

## 3. Persistent Entities (SaveData v1)

### 3.1 SaveData (root)

LocalStorage key `top-down-racing.save`; UTF-8 JSON; `version` is `1`.

| Field | Type | Default (fresh profile) | Rules |
|-------|------|-------------------------|-------|
| `version` | integer | `1` | Must be `1`; missing/other/unsupported → fresh defaults. |
| `player` | `PlayerProfile` | see §3.2 | Normalized on load. |
| `garage` | `GarageState` | see §3.3 | Normalized on load. |
| `tracks` | `TrackUnlockState` | `{ "unlocked": ["industrial-circuit"] }` | Known track IDs, unique; starter track always present. |
| `championship` | `ChampionshipState` | `{ "active": null, "lastCompleted": null }` | At most one non-null run; active run status `active`, completed run status `completed`. |
| `records` | `{ bestLaps: Record<trackId, BestLapRecord> }` | `{ "bestLaps": {} }` | Known track IDs only; invalid entries dropped. |
| `transactions` | `CoinTransaction[]` | `[]` | Chronological; latest 200 kept. |
| `claimedRewards` | `string[]` | `[]` | Unique award/XP refIds; append-only, never truncated. |
| `settings` | `Settings` | see §3.8 | Clamped/validated per config. |

### 3.2 PlayerProfile

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `coins` | integer | `0` | `>= 0`; only changed through EconomyManager award/spend. |
| `xp` | integer | `0` | Lifetime XP, `>= 0`; drives level. |
| `level` | integer | `1` | Derived from `xp` via cumulative thresholds; recomputed on load and after every XP award. |
| `totalRaces` | integer | `0` | Scored completed runs in any mode; `>= 0`, monotonic except reset. |
| `totalWins` | integer | `0` | 1st-place finishes in scored Circuit Racing or Championship events; `0 <= totalWins <= totalRaces`. |

Derived profile view (not stored): `levelProgress = { level, xp, levelStartXp, nextLevelXp,
xpIntoLevel, xpForNextLevel, progress }`; Profile shows `level`, `xp`, remaining XP
(`nextLevelXp - xp`), totals, best laps per track, and `coins` as total coins.

### 3.3 GarageState

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `ownedCars` | vehicle ID array | `["starter-gt"]` | Unique, known IDs; must contain `starter-gt`; also contains every vehicle whose level unlock threshold is met. |
| `selectedCar` | vehicle ID | `"starter-gt"` | Must be in `ownedCars`; invalid value normalizes to `starter-gt`. |
| `upgrades` | `Record<vehicleId, UpgradeLevels>` | starter entry with all zeros | Keys restricted to owned vehicles; every owned vehicle has all six categories. |
| `damage` | `Record<vehicleId, number>` | `{ "starter-gt": 0 }` | Keys restricted to owned vehicles; finite number `0..100`, stored rounded to 2 decimals. |

`UpgradeLevels` = `{ engine, tires, handling, brakes, nitro, boost }`, each an integer `0..4`
(0 = stock, 4 = maximum). `nitro` is the Nitro category (nitro energy capacity);
`boost` is the Boost Capacity category (boost power); each affects only its own statistic.
`Titan GT` is granted by level 3; `Drift Fox`, `Vortex X`, and
`Phantom RS` are coin purchases; `Rookie GT` (`starter-gt`) is free from the first launch.

### 3.4 BestLapRecord

| Field | Type | Rules |
|-------|------|-------|
| `timeMs` | integer | `>= 1`; strict minimum of validated lap times for the track. |
| `vehicleId` | vehicle ID | Known vehicle ID used for the record lap (player's selected vehicle at settlement). |
| `mode` | enum | `circuit` \| `time-trial` \| `championship` (mode of the run that set it). |
| `achievedAt` | integer | Epoch ms of scored run settlement. |

Invalid track keys or invalid records are dropped during normalization. A lap updates a record
only if `lapTimeMs < timeMs`; ties leave the existing record unchanged.

### 3.5 ChampionshipState and ChampionshipRun

`ChampionshipState = { active: ChampionshipRun | null, lastCompleted: ChampionshipRun | null }`.
Invariant: never both non-null. `active` (when present) has `status: "active"`;
`lastCompleted` (when present) has `status: "completed"`.

**ChampionshipRun**

| Field | Type | Rules |
|-------|------|-------|
| `runId` | string | Unique per run, e.g. `champ-<base36 timestamp>-<seq>`; used in final reward refIds. |
| `definitionId` | string | `"nova-championship"`. |
| `difficulty` | enum | `easy` \| `normal` \| `hard`, chosen at championship start (default from settings). |
| `status` | enum | `active` \| `completed`. |
| `events` | `ChampionshipEvent[]` | 1–3 events, `index` 0..n−1 in order; default config has 3 (Industrial Circuit, City Circuit, Desert Speedway), 5 laps each. |
| `currentEventIndex` | integer | Number of completed events; equals the index of the next event while active and `events.length` when completed. |
| `startedAt` | integer | Epoch ms. |
| `completedAt` | integer \| null | Null while active; epoch ms when completed. |
| `finalPosition` | integer \| null | 1–6; null while active; player's final standings rank when completed. |
| `rewards` | `{ coins, xp, refIds }` \| null | Null while active; when completed, the final championship rewards listed in config §6.4 and their refIds. |

**ChampionshipEvent**

| Field | Type | Rules |
|-------|------|-------|
| `index` | integer | 0-based event index. |
| `trackId` | track ID | Known track; playable for this championship event regardless of free-play unlock state. |
| `laps` | integer | `1..5`; default `championship.laps` (5). |
| `status` | enum | `upcoming` \| `completed`. |
| `classification` | `ClassificationEntry[]` \| null | Null while upcoming; non-empty (1–6 entries) when completed. |

**ClassificationEntry**

| Field | Type | Rules |
|-------|------|-------|
| `competitorId` | competitor ID | `player` or a rival ID; unique within the classification. |
| `position` | integer | 1..N with no gaps or duplicates within the classification; higher finish = smaller number. |
| `points` | integer | Config points table by position: 1st 10, 2nd 8, 3rd 6, 4th 5, 5th 4, 6th 3. Recomputed from position during normalization. |
| `totalTimeMs` | integer \| null | Finish time in ms when the car finished; null for AI cars classified by course progress after the player finished. |

**Derived standings** (computed on read; never persisted): rows for the union of `player` and
all rival IDs appearing in classifications. Each row has `competitorId`, `displayName` (from
config: "You" for player, rival name otherwise), `points` (sum), `positions` (array indexed by
event: finishing position or null), `wins` (count of 1st places), `bestFinish`. Sort by points
descending, then wins descending, then best finish ascending, then fixed order (player first,
then rivals in config order). `finalPosition` is the player's 1-based row index after all events.

**Championship lifecycle**

| From | Trigger | To | Effects |
|------|---------|----|---------|
| none (`active=null,lastCompleted=null`) | Start championship | active | New run, new `runId`, `currentEventIndex=0`; saved before event 1 countdown. |
| completed (`lastCompleted` set) | Start new championship | active | Clears `lastCompleted`; new run; no confirmation needed. |
| active | Start new championship (confirmed) | active | Forfeits active run (no final rewards/record), new run; cancelled leaves unchanged. |
| active | Scored championship event completes and events remain | active | Event classification appended, `currentEventIndex++`; saved after the event. |
| active | Final scored event completes | completed | Standings computed, final rewards awarded once (`championship:<runId>:final`, `…:final:xp`), run moved to `lastCompleted`, `active=null`; saved. |

### 3.6 CoinTransaction and claimedRewards

`CoinTransaction`:

| Field | Type | Rules |
|-------|------|-------|
| `id` | string | Unique, e.g. `tx-<base36 timestamp>-<seq>`. |
| `type` | enum | `award` \| `spend`. |
| `amount` | integer | `>= 1`; always positive. |
| `category` | enum | Awards: `race-completion`, `race-lap`, `race-win`, `championship`, `time-trial`, `time-trial-best`, `level-up`. Spends: `purchase-vehicle`, `upgrade`, `repair`. |
| `refId` | string | Award/XP refId (config §6) or audit refId for spends (`purchase:<vehicleId>`, `upgrade:<vehicleId>:<category>:<newLevel>`, `repair:<vehicleId>:<txId>`). |
| `balanceAfter` | integer | `>= 0`; coin balance after applying the transaction. |
| `timestamp` | integer | Epoch ms, `>= 0`. |

`claimedRewards`: array of unique non-empty strings containing every award/XP refId already
granted. Spend refIds are never stored here. Transactions keep only the latest 200 valid entries
in append order; `claimedRewards` is never truncated. `coins` always equals the fresh starting
balance (0) plus all awards minus all spends; spends that would make it negative are rejected.

### 3.7 Unlock, Repair, and Upgrade State Rules

- **Unlock types** (from config): `free`, `coins` (price), `level` (required level). Level-based
  unlocks are granted automatically when the level is reached and during load normalization;
  coin unlocks require `GarageManager.purchaseVehicle` with sufficient balance, spending once.
- **Selection**: only an owned vehicle can be selected; selection persists immediately.
- **Upgrade purchase**: requires ownership, current level `< 4`, and sufficient coins; spends
  the configured cost via `EconomyManager`, increments that vehicle/category level once, and
  saves. Insufficient funds or max level leaves everything unchanged.
- **Repair**: requires ownership and `damage > 0`; cost `ceil(damage) × 2` coins; successful
  repair spends via `EconomyManager`, sets that vehicle's damage to `0`, and saves.
- **Damage persistence**: runtime race damage for the player's selected vehicle is written to
  `garage.damage[selectedCar]` at scored race settlement. Unscored retries and abandoned races
  write nothing.

### 3.8 Settings

| Field | Type | Default | Rules |
|-------|------|---------|-------|
| `masterVolume` | number | `0.8` | Finite, clamped `0..1`. |
| `musicVolume` | number | `0.7` | Finite, clamped `0..1`. |
| `sfxVolume` | number | `0.8` | Finite, clamped `0..1`. |
| `musicEnabled` | boolean | `true` | Non-boolean → default. |
| `sfxEnabled` | boolean | `true` | Non-boolean → default. |
| `difficulty` | enum | `normal` | `easy` \| `normal` \| `hard`; invalid → `normal`. Written when difficulty is changed in Mode Selection or Circuit Track Selection. |

## 4. Static / Content Entities (configuration; not persisted)

| Entity | Defined in | Key fields | Notes |
|--------|-----------|------------|-------|
| `VehicleDefinition` | `src/config/vehicles.js` | `id`, `name`, `description`, `palette`, `unlock`, `maxSpeed`, `acceleration`, `handling`, `braking`, `nitroCapacity` | Five vehicles; starter `starter-gt` free. |
| `UpgradeDefinition` | `src/config/upgrades.js` | `id`, `label`, `maxLevel` (4), `costs[4]`, effect constants | Six categories: `engine`, `tires`, `handling`, `brakes`, `nitro`, `boost`. |
| `EffectiveStats` | computed by `UpgradeManager.computeEffectiveStats` | `maxSpeed`, `acceleration`, `braking`, `handlingBase`, `grip`, `turnRate`, `nitroCapacity`, `nitroPower`, plus display values | Pure function of vehicle definition, upgrade levels, and damage; `nitroCapacity` depends only on the `nitro` level, `nitroPower` only on the `boost` level; nitro runtime multipliers are applied separately. |
| `TrackDefinition` | `src/tracks/TrackData.js` | `id`, `name`, `description`, `difficulty`, `unlockLevel`, `theme`, `world`, `roadWidth`, `centerline`, `checkpointCount`, `grid?`, `obstacles`, `decorations` | Five data-only definitions; no rendering/physics imports. |
| `RivalDefinition` | `src/config/economy.js` | `id`, `name`, `vehicleId` | Five rivals used by Circuit and Championship; base vehicle stats, no upgrades, no nitro. |
| `DifficultyPreset` | `src/config/ai.js` | `speedFactor`, `corneringFactor`, `steeringGain`, `lookAheadFactor`, `avoidanceSkill`, `recoveryDelay`, `mistakeRate` | Easy/Normal/Hard; Normal default. |
| `ChampionshipDefinition` | `src/config/economy.js` | `id`, `name`, `events[]`, `laps`, `defaultDifficulty`, `points`, `coinRewards`, `xpRewards` | `nova-championship`: 3 events, 5 laps, points [10,8,6,5,4,3]. |
| `RewardTables` | `src/config/economy.js` | race, Time Trial, championship, repair, level-up values and difficulty multipliers | Normative in config contract §6–§7. |
| `DefaultSettings` | `src/config/settings.js` | `masterVolume`, `musicVolume`, `sfxVolume`, `musicEnabled`, `sfxEnabled`, `difficulty` | Defaults matching §3.8 (`0.8`, `0.7`, `0.8`, `true`, `true`, `normal`). |
| `GameplayConstants` | `src/config/gameplay.js` | world size, fixed step, car dimensions, physics, nitro, damage, countdown, race defaults | Normative in config contract §3. |

## 5. Runtime Entities (not persisted directly)

### 5.1 Game State and Navigation Session

`GameState` is the frozen enum: `LOADING`, `MAIN_MENU`, `MODE_SELECTION`, `TRACK_SELECTION`,
`CAR_SELECTION`, `GARAGE`, `COUNTDOWN`, `RACING`, `PAUSED`, `RESULTS`,
`CHAMPIONSHIP_RESULTS`. Exactly one base state is active. Overlay views (`PLAYER_PROFILE`,
`SETTINGS`, `CHAMPIONSHIP_STANDINGS`) sit on an overlay stack above the base state and never
replace it. The full transition table, screen inventory, and navigation payloads are in
[contracts/ui-contract.md](./contracts/ui-contract.md).

Runtime navigation session data (never saved): `modeContext` (`circuit` \| `time-trial` \|
`championship` \| null), `trackSelectionMode`, `trackSelectionBackState`,
`selectedTrackId` (highlighted card), `garageFocusedVehicleId`, `overlayStack`, `confirm`
request, `toast` queue, `lastResult` (`RaceResult`), `lastRaceContext` (for Retry/Next Race),
`autopilotEnabled` (E2E only), and cached DOM screen instances.

### 5.2 RaceState

| Field | Type | Notes |
|-------|------|-------|
| `raceId` | string | Unique per attempt, created when the countdown starts. |
| `mode` | enum | `circuit` \| `time-trial` \| `championship`. |
| `trackId` | track ID | Must be unlocked for free play, or an event track for Championship. |
| `difficulty` | enum | Applies to Circuit/Championship; Time Trial ignores multipliers and AI presets. |
| `laps` | integer | 5 default for Circuit/Championship, 3 default for Time Trial (test overrides may lower). |
| `aiCount` | integer | 5 default for Circuit/Championship; 0 for Time Trial. |
| `builtTrack` | `BuiltTrack` | Runtime geometry from TrackManager (§5.4). |
| `vehicles` | `Vehicle[]` | Player first conceptually; grid order per config (rivals slots 1–5, player slot 6; Time Trial player slot 1). |
| `playerVehicleId` | string | Runtime vehicle ID of the player's car. |
| `status` | enum | `countdown` \| `racing` \| `finished`. |
| `elapsedMs` | integer | Race timer, 0 until GO; advances only in `racing`; frozen in `PAUSED`. |
| `countdown` | runtime | CountdownManager state: current tick (`3`, `2`, `1`, `GO`), remaining ms, go-display remaining ms. |
| `championship` | null \| `{ runId, eventIndex, isFinalEvent }` | Present for championship events. |
| `scored` | boolean | True for Circuit, Time Trial, and official championship events; false for unscored championship retries. |
| `isUnscoredRetry` | boolean | True only for a Results-screen Retry of an already-scored championship event. |
| `result` | `RaceResult` \| null | Set at finish. |
| `nextRace` | `NextRaceInfo` | Computed at result assembly; drives the Results "Next Race" action. |

Freeze rules: in `COUNTDOWN`, vehicles are positioned on the grid and cannot move, boost, or
damage; the race timer is 0 and nitro does not drain/recharge. In `PAUSED`, simulation,
countdown, timer, nitro, and damage are frozen. In `RESULTS`/`CHAMPIONSHIP_RESULTS` no race
simulation runs.

### 5.3 Vehicle (runtime) — `Vehicle`, `PlayerCar`, `AICar`

All cars share the same `VehiclePhysics` implementation and fields below; `PlayerCar` adds
`isPlayer = true` and reads player controls, and `AICar` adds competitor/AI fields. Differences
come from configuration, upgrades, and damage, never from duplicated physics.

| Field group | Fields | Notes |
|-------------|--------|-------|
| Identity | `id`, `competitorId`, `name`, `vehicleId`, `isPlayer`, `isAI` | `competitorId` is `player` or a rival ID. |
| Transform | `x`, `y`, `angle`, `prevX`, `prevY` (previous step position for swept gate tests) | `angle` in radians. |
| Motion | `vx`, `vy`, `speed`, `vLong`, `vLat` | World units and units/s; derived decomposition updated each step. |
| Controls | `controls: { throttle, brake, steer, nitro }` | `throttle`/`brake` in `0..1`, `steer` in `-1..1` (smoothed), `nitro` boolean. |
| Stats | `baseDef`, `upgrades`, `damage`, `effectiveStats` | Player carries owned upgrade levels and saved damage; AI has zero upgrades/damage 0 and no nitro. Effective stats recomputed when damage changes. |
| Nitro | `nitro: { energy, capacity, active, rechargeDelayRemaining, accelMultiplier, maxSpeedMultiplier }` | Player only uses nitro; capacity from effective stats; starts full each race. AI energy 0, inactive. |
| Damage | `damage` (`0..100`), `damageState` (`clean`/`minor`/`heavy`/`critical`), `damageCooldownRemaining` | Runtime damage starts from saved garage damage for the player car and 0 for AI. Damage never immobilizes (penalties only). |
| Race progress | `nextGateIndex`, `lapsCompleted`, `lapTimesMs[]`, `currentLapStartMs`, `finished`, `finishTimeMs`, `finishOrder`, `position`, `raceProgress` | See §5.2 and gates in §5.4; `nextGateIndex` starts at 1. |
| AI state (AICar only) | `rivalId`, `waypointIndex`, `targetWaypointIndex`, `recoveryState`, `stuckTime`, `offRoadTime`, `mistakeOffset`, `rngSeed?` | Managed by AIController/RacingBehavior. |

### 5.4 BuiltTrack, Gates, Waypoints

- **BuiltTrack**: runtime, built once per track by `TrackManager` and cached.
  - `id`, `definition`, `world {width:1600, height:1000}`, `roadWidth`.
  - `samples[]`: smoothed closed centerline samples `{ x, y, tangentX, tangentY, arcLength, curvature }`, uniformly arc-length spaced; `lapLength` is total centerline length.
  - `leftWallSegments[]`, `rightWallSegments[]`: boundary wall segments derived from centerline offset by `roadWidth / 2` (render + collision).
  - `gates[]`: ordered gates with `gate[0]` the finish line at `arcLength 0`; `gate[1..checkpointCount]` intermediate checkpoints evenly spaced by arc length around the lap. Each gate `{ index, kind: "finish" | "checkpoint", a, b, forward, arcLength, width }`; `a`–`b` spans the road width; `forward` is the unit racing direction normal.
  - `gridSlots[6]`: staggered start positions behind the finish line `{ x, y, angle }`.
  - `waypoints[]`: AI route samples `{ index, x, y, tangentX, tangentY, arcLength, curvature, speedLimit, lateralOffset }`.
  - `obstacles[]`: collidable circles/rects `{ shape, x, y, radius/width/height, kind }`, kept off the drivable road.
  - `decorations[]`: non-colliding `{ layer, kind, x, y, ... }` draw data.
  - `staticLayer` / `preview`: cached canvases produced by TrackRenderer and owned by AssetLoader.
- **Checkpoint progress per vehicle**: `nextGateIndex` starts at 1; each step `CheckpointManager` tests the swept segment `(prevX, prevY) → (x, y)` against only the expected gate with the forward direction. Passing advances `nextGateIndex`; after gate N the expected gate is 0 (finish); passing gate 0 then completes a validated lap and resets `nextGateIndex` to 1. Out-of-order, skipped, and backward crossings are ignored.
- **Validated progress** (PositionManager): for an unfinished car,
  `gatesPassed = nextGateIndex === 0 ? N : nextGateIndex - 1`;
  `prevGateArc = gatesPassed === 0 ? 0 : gates[gatesPassed].arcLength`;
  `nextGateArc = nextGateIndex === 0 ? lapLength : gates[nextGateIndex].arcLength`;
  `fraction = clamp((projectedArc - prevGateArc) / (nextGateArc - prevGateArc), 0, 1)`;
  `raceProgress = lapsCompleted * lapLength + prevGateArc + fraction * (nextGateArc - prevGateArc)`.
  Finished cars rank before unfinished cars by finish order.

### 5.5 RaceResult, LapResult, RewardBreakdown, NextRaceInfo

`RaceResult` (runtime; feeds Results screen and settlement; not stored wholesale):

| Field | Type | Notes |
|-------|------|-------|
| `raceId`, `mode`, `trackId`, `difficulty`, `laps` | same as RaceState | Identifies the attempt. |
| `scored` | boolean | False for unscored championship retries. |
| `isUnscoredRetry` | boolean | Drives the "Unscored retry" notice. |
| `championship` | null \| `{ runId, eventIndex, isFinalEvent, finalPosition? }` | Present for championship events; `isFinalEvent` and optionally `finalPosition` after conclusion. |
| `player` | `{ position: number \| null, totalTimeMs, lapTimesMs: number[], bestLapMs, damageAtEnd, vehicleId }` | `position` null only for solo Time Trial display ("Solo"); Time Trial `position` may be stored as null. |
| `standings[]` | `{ competitorId, name, vehicleId, position, lapsCompleted, totalTimeMs \| null, isPlayer }[]` | Ordered by final position; unfinished AI have `totalTimeMs: null`. |
| `achievements[]` | string tokens | e.g. `win`, `podium`, `clean-race`, `new-track-record`, `new-lap-record`, `championship-complete`; display labels come from UI config/constants. |
| `rewards` | `{ coins: RewardEntry[], xp: RewardEntry[], totalCoins, totalXp }` | `RewardEntry = { category, amount, refId }`; only awarded entries with amount > 0 are listed. Includes level-up coins (`level-up`) and championship/TT rewards where applicable. Unscored retry has empty arrays and zero totals. |
| `levelUps[]` | `{ previousLevel, level, coinReward, unlockedTracks: string[], unlockedVehicles: string[] }[]` | In order of occurrence during settlement. |
| `newRecords[]` | `{ trackId, previousBestMs: number \| null, newBestMs: number }[]` | Record updates committed by this run. |
| `unlocks` | `{ tracks: string[], vehicles: string[] }` | Aggregated level-based unlocks from this settlement. |
| `nextRace` | `NextRaceInfo` | Drives Results "Next Race". |

`NextRaceInfo` = `{ available: boolean, mode, trackId: string | null, difficulty: string | null,
label: string, reason: string | null }`. Rules: in Championship, the next official event of
the active run (including after an unscored retry of an intermediate event, where the official
run stays active); on the final event (official result or unscored retry result of that final
event), `available=true`, `label="Final Standings"`, `trackId=null`, and activating it opens
`CHAMPIONSHIP_RESULTS`. Otherwise the next unlocked track after the current track in track
order for the same mode (same difficulty for Circuit Racing); when no following track is
unlocked, `available=false`, `trackId=null`, and `reason` explains why (e.g. "No next unlocked
track").

### 5.6 Countdown, Time Trial, and Championship runtime helpers

- **Countdown state**: `{ status: "idle" | "counting" | "go", tick: 3 | 2 | 1 | null,
  stepRemainingMs, goRemainingMs }`. Emits `countdown:tick` (3, 2, 1) and `race:go`; releases
  vehicles and starts the timer at `race:go`, then shows "GO!" for `goDisplaySeconds` while
  `RACING` runs.
- **TimeTrial run state**: baseline stored best lap per track (or none), lap times, effective
  record (starts at the baseline and becomes each qualifying lap's time), qualifying lap flags,
  completion flags. Evaluation and awarding happen at
  settlement as described in §6.4.
- **Championship settlement context**: active run snapshot plus event index; on scored
  completion, builds classification from final standings, assigns points, saves; if final
  event, computes final standings and final rewards/unlocks.

## 6. Validation Rules and Lifecycles

### 6.1 Save validation and recovery

The load pipeline is: guard `JSON.parse` → version check (`1`; migrations registry applied for
older versions) → structural type checks → normalization/sanitization against config →
in-memory save returned. Any unreadable, non-object, unknown/newer-version, or unrecoverably
malformed payload yields a fresh default save; issues are logged as console warnings and never
throw. Field-level recovery:

| Area | Invalid condition | Recovery |
|------|-------------------|----------|
| `player.coins`, `xp`, `totalRaces`, `totalWins` | Missing, non-integer, negative | Use `0`; ensure `totalWins <= totalRaces` (clamp wins to races). |
| `player.level` | Missing/not integer/does not match XP | Recompute from `xp` via cumulative thresholds. |
| `garage.ownedCars` | Missing/invalid IDs/no starter | Keep valid known IDs, add `starter-gt`; dedupe. Also add level-unlocked vehicles for current level. |
| `garage.selectedCar` | Not owned/unknown | Use `starter-gt`. |
| `garage.upgrades` | Missing vehicle/category, non-integer, out of range | Keep only owned vehicles; fill missing categories; clamp integers to `0..4`, non-numbers → `0`. |
| `garage.damage` | Missing/invalid/out of range | Keep only owned vehicles; fill missing `0`; clamp finite numbers to `0..100`, round to 2 decimals, non-numbers → `0`. |
| `tracks.unlocked` | Missing/invalid IDs/no starter | Keep valid known track IDs, add `industrial-circuit`, and add all tracks whose `unlockLevel <= level`; dedupe. |
| `championship` | Missing/wrong shape/both runs non-null/inconsistent run (including an `active` run with all events completed) | Drop invalid runs; enforce active/lastCompleted invariants; validate run fields, event tracks/laps/order/status, classifications, recompute points/currentEventIndex/finalPosition/rewards from standings and config; active run must have `currentEventIndex < events.length` with an `upcoming` next event; any unrecoverable run → `null`. |
| `records.bestLaps` | Missing/non-object/unknown track/invalid entry | Drop invalid track entries; require `timeMs > 0` integer, known `vehicleId`, valid `mode`, integer `achievedAt >= 0`; fill `{}`. |
| `transactions` | Not array/invalid items/over 200 | Keep valid items in order, keep latest 200. |
| `claimedRewards` | Not array/invalid/duplicates | Keep non-empty unique strings in order. |
| `settings` | Missing/invalid fields | Clamp volumes `0..1` (non-finite → default); booleans must be booleans else default; difficulty must be `easy`/`normal`/`hard` else `normal`. |
| Write failure (quota/security/unavailable storage) | `setItem` throws | Return `{ ok: false }`; keep in-memory state usable for the session; do not crash. |

### 6.2 Domain invariants

- `coins >= 0`; every balance change has a matching transaction with correct `balanceAfter`.
- Each award/XP refId is recorded in `claimedRewards` at most once and can never be granted
  twice; spend refIds are not recorded there.
- `ownedCars` always contains `starter-gt`; `selectedCar` is owned; every owned vehicle has
  complete upgrade levels and damage in range; every level-unlocked vehicle/track for the
  current level is owned/unlocked.
- `player.level` equals the derived level for `player.xp`.
- `championship.active` XOR `championship.lastCompleted` (at most one non-null); completed runs
  have all events completed and rewards set.
- `records.bestLaps` only contains known tracks and valid positive times; best times never
  increase via settlement.
- Vehicle damage stays within `0..100`; the car always remains drivable (performance penalties
  only, max −12% speed / −10% acceleration / −12% handling at 100).
- Runtime: exactly one base `GameState`; race timers/nitro never advance in PAUSED or before GO;
  lap completion only after ordered forward crossings of gates 1..N then gate 0; positions use
  validated progress/finish order; RaceManager results are computed from validated state.

### 6.3 State transitions

**Vehicle ownership**: `locked` → `owned` on coin purchase (deduct once) or level unlock
(automatic when level reached / load normalization); `owned` → selected (only one selected at a
time); reset returns to fresh ownership (`starter-gt` only, selected).

**Upgrade level**: integer 0 (stock) → 1 → 2 → 3 → 4 (max); each step requires ownership and
coins; no downgrade; reset clears to 0.

**Damage state** (from the displayed rounded damage percentage `round(damage)`, so displayed
labels and state never disagree at boundaries): `clean` 0–24 → `minor` 25–49 → `heavy` 50–74 →
`critical` 75–100; collisions only increase damage; repair sets 0 (`clean`); restart/retry does
not reset the damage carried into the race (runtime damage starts from saved damage).

**Race attempt lifecycle**:

```text
COUNTDOWN --(GO; timer starts)--> RACING --(player finishes final lap)--> RESULTS
COUNTDOWN/RACING --(Escape)--> PAUSED --(Resume)--> previous state (COUNTDOWN or RACING)
PAUSED --(Restart)--> COUNTDOWN (new attempt, new raceId; abandoned attempt earns nothing)
PAUSED --(Return to Menu + confirm)--> MAIN_MENU (unfinished attempt abandoned; no save changes)
RESULTS --(Retry: Circuit/Time Trial)--> COUNTDOWN (new scored attempt; new raceId)
RESULTS --(Retry: Championship after scored event)--> COUNTDOWN (unscored retry; save untouched)
RESULTS --(Next Race / Final Standings)--> COUNTDOWN (next race) or CHAMPIONSHIP_RESULTS
RESULTS/CHAMPIONSHIP_RESULTS --(Return to Menu)--> MAIN_MENU
```

**Scored race settlement order** (atomic commit; not executed for unscored retries):

1. Validate result and build lap/order data from CheckpointManager/LapManager/PositionManager.
2. Compute race coin components, race XP, and Time Trial qualifying laps/records from the
   baseline saved record and the run's validated laps.
3. Apply awards in order via `EconomyManager` / `ProgressionManager` using refIds from config §6;
   XP awards may produce level-ups, level-up coin rewards (`level:<n>`), and unlocks; record all
   RewardEntries and LevelUp notices.
4. Update best-lap records for any lap faster than the stored track record.
5. If Championship: `ChampionshipManager` records the event classification/points; on the final
   event it awards championship final coins/XP once and moves the run to `lastCompleted`.
6. Increment `player.totalRaces` and (if 1st in Circuit/Championship) `player.totalWins`.
7. Persist the player's runtime damage to `garage.damage[selectedCar]`.
8. Call `SaveManager.save()` once, build the complete `RaceResult`, emit `race:finished` and
   change state to `RESULTS`.

Because settlement is idempotent by refId and starts only once per completed scored `raceId`,
reopening Results, reloading after finish, or retrying cannot duplicate rewards.

**Championship run lifecycle** and **best-lap record update** are described in §3.5 and §3.4.

## 7. Mapping to Spec Key Entities

| Spec key entity | Model location |
|-----------------|----------------|
| Player Profile | `SaveData.player`; `PlayerProfile` (§3.2); profile view derived from saves/records. |
| Vehicle | `VehicleDefinition` (static, §4) + `GarageState` ownership/upgrades/damage (§3.3); runtime `Vehicle` (§5.3). |
| Upgrade | `UpgradeDefinition` + `UpgradeLevels` (§3.3, §4); `EffectiveStats` via UpgradeManager. |
| Track | `TrackDefinition` (static, §4) + `BuiltTrack` runtime geometry (§5.4); unlock state and best-lap records in save. |
| Race Result | `RaceResult` runtime (§5.5), built at finish; its effects are committed to save. |
| Championship | `ChampionshipState`/`ChampionshipRun` (§3.5). |
| Coin Transaction | `CoinTransaction` + `claimedRewards` (§3.6). |
| Player Settings | `Settings` in save (§3.8). |
