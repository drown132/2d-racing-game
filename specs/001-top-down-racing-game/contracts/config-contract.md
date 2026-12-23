# Contract: Centralized Game Configuration

**Feature**: `specs/001-top-down-racing-game` | **Version**: 1.0.0 | **Date**: 2026-12-16

This contract defines the single source of truth for all configurable values (constitution
principle IV; spec FR-012, FR-028, FR-032, FR-033, FR-038). Game logic and UI modules MUST read
these values from `src/config/` and MUST NOT hardcode balance values, IDs, costs, rewards, XP
thresholds, AI tuning, or timings elsewhere.

## 1. Configuration modules

| File | Contents |
|------|----------|
| `src/config/index.js` | Aggregates and re-exports every config domain as named exports; single import point for modules. |
| `src/config/gameplay.js` | Physics constants, collision/render dimensions, timing, nitro tuning, damage tuning, countdown timings. |
| `src/config/vehicles.js` | Vehicle definitions (stats, unlock, pricing, visual palette) and vehicle IDs. |
| `src/config/upgrades.js` | Upgrade categories, max levels, cost tables and per-level effect values; stat computation constants. |
| `src/config/economy.js` | Coin and XP rewards, difficulty multipliers, time-trial rewards, repair pricing, championship definition, rivals, level-up reward. |
| `src/config/progression.js` | XP threshold formula, track unlock levels, level-derived unlocks. |
| `src/config/ai.js` | AI difficulty presets (Easy, Normal, Hard) and shared AI behavior constants. |
| `src/config/settings.js` | Default audio/game settings and valid difficulty enum. |
| `src/tracks/TrackData.js` | Track definitions (see [data-model.md](../data-model.md) and §9). |

Invariants (enforced by `tests/systems/configIntegrity.test.js`): IDs are kebab-case and unique;
all costs and rewards are positive integers unless stated; `normal` is always a valid difficulty;
every track referenced by the championship exists; every vehicle referenced by rivals exists;
every upgrade category exists on every vehicle; no config object is mutated at runtime (deep
frozen in development/tests).

## 2. Test override hook (browser tests only)

When the page URL contains `?e2e=1`, values in `window.__RACE_TEST_OVERRIDES__` (injected via
Playwright `addInitScript`) are deep-merged over a whitelist of config paths. Without `?e2e=1`
this hook is ignored. Whitelisted paths and ranges:

| Path (relative to the config aggregate exported by `src/config/index.js`) | Range |
|------|-------|
| `gameplay.race.laps` | integer 1–5 |
| `gameplay.race.aiCount` | integer 0–5 |
| `gameplay.timeTrial.laps` | integer 1–3 |
| `gameplay.countdown.stepSeconds` | 0.05–1.0 |
| `gameplay.countdown.goDisplaySeconds` | 0.05–0.8 |
| `economy.championship.events` | 1–3 valid track IDs |
| `economy.championship.laps` | integer 1–5 |

Overrides outside these paths or values outside the listed ranges (including unknown track IDs)
are ignored, not clamped or partially applied. No test override may disable checkpoint/lap
validation, reward idempotency, or save validation.

## 3. Gameplay constants (`gameplay.js`)

### 3.1 Simulation and world

| Key | Value | Notes |
|-----|-------|-------|
| `world.width`, `world.height` | 1600, 1000 | Logical track/world units for every track. |
| `fixedStep` | 1/120 s | Physics/AI/race simulation step. |
| `maxFrameDelta` | 0.05 s | Frame delta clamp; max 6 steps per frame. |
| `maxDevicePixelRatio` | 2 | Canvas backing-store cap. |
| `car.length`, `car.width` | 46, 26 units | Visual footprint. |
| `car.collisionRadius` | 15 units | Physics circle radius. |
| `race.laps` | 5 | Default Circuit/Championship laps. |
| `race.aiCount` | 5 | Default AI opponents (6 cars total). |
| `timeTrial.laps` | 3 | Default Time Trial laps. |
| `countdown.stepSeconds` | 1.0 s | Duration of each of “3”, “2”, “1”. |
| `countdown.goDisplaySeconds` | 0.8 s | “GO!” display time after release. |

### 3.2 Vehicle physics

| Key | Value | Notes |
|-----|-------|-------|
| `physics.reverseSpeedFactor` | 0.42 | Reverse max speed = factor × max speed. |
| `physics.reverseAccelFactor` | 0.65 | Reverse acceleration = factor × acceleration. |
| `physics.rollingResistance` | 55 u/s² | Coast deceleration with no throttle/brake. |
| `physics.turnRateBase` | 2.4 rad/s | Multiplied by handling and upgrades. |
| `physics.turnSpeedRef` | 160 u/s | Speed at which full steering authority is reached. |
| `physics.highSpeedTurnFalloff` | 0.35 | Fraction of turn rate lost at top speed. |
| `physics.gripBase` | 9.0 s⁻¹ | Lateral velocity damping multiplier before handling. |
| `physics.steerInputResponse` | 14 s⁻¹ | Steering-input smoothing rate. |
| `physics.wallRestitution` | 0.35 | Barrier/obstacle bounce factor. |
| `physics.carRestitution` | 0.40 | Car-car bounce factor. |

### 3.3 Nitro

| Key | Value | Notes |
|-----|-------|-------|
| `nitro.drainRate` | 28 energy/s | Consumption while boosting. |
| `nitro.rechargeRate` | 10 energy/s | Recharge when not boosting. |
| `nitro.rechargeDelay` | 0.75 s | Delay after boost stops before recharge. |
| `nitro.boostAccelMultiplier` | 1.9 | Base acceleration multiplier while boosting. |
| `nitro.boostMaxSpeedMultiplier` | 1.18 | Base max-speed multiplier while boosting. |
| `nitro.upgradeCapacityPerLevel` | +15% | Per Nitro upgrade level (nitro energy capacity). |
| `boost.upgradePowerPerLevel` | +5% | Per Boost Capacity upgrade level; scales the excess over 1.0 of both boost multipliers. |

Nitro starts full (effective capacity) at each race start; frozen while paused or counting down.
With `n` Nitro upgrade levels and `c` Boost Capacity upgrade levels
(`power = 1 + boost.upgradePowerPerLevel × c`):

```text
effectiveNitroCapacity = base.nitroCapacity × (1 + nitro.upgradeCapacityPerLevel × n)
boostAccelMultiplier    = 1 + (boostAccelMultiplierBase − 1) × power
boostMaxSpeedMultiplier = 1 + (boostMaxSpeedMultiplierBase − 1) × power
```

Nitro upgrades change only nitro capacity; Boost Capacity upgrades change only boost power.
Both are independent per-vehicle categories (FR-038, FR-042).

### 3.4 Damage

| Key | Value | Notes |
|-----|-------|-------|
| `damage.max` | 100 | Damage points (also percentage). |
| `damage.minPerEvent` | 1 | Minimum damage points for every collision event, so every collision inflicts damage. |
| `damage.thresholdSpeed` | 60 u/s | Impact speed above which damage scales upward; impacts at or below it deal `minPerEvent`. |
| `damage.scale` | 0.14 | Extra damage per u/s of impact speed above threshold. |
| `damage.maxPerEvent` | 25 | Cap per collision event. |
| `damage.cooldown` | 0.35 s | Per-vehicle minimum interval between damage events. |
| `damage.penalties.maxSpeed` | 12% at 100 damage | Linear with damage fraction. |
| `damage.penalties.acceleration` | 10% at 100 damage | Linear. |
| `damage.penalties.handling` | 12% at 100 damage | Linear; applies to grip and turn rate. |
| `damage.states` | clean 0–24, minor 25–49, heavy 50–74, critical 75–100 | Derived from the displayed rounded percentage `round(damage)`; drives car visuals and HUD color. |
| `damage.repairCostPerPoint` | 2 coins | Repair cost = `ceil(damage) × 2`; 0 damage = no repair. |

Damage applied per collision event to each involved vehicle is
`clamp(minPerEvent + max(0, impactSpeed − thresholdSpeed) × scale, minPerEvent, maxPerEvent)`,
subject to the per-vehicle cooldown and accumulated with a 0..100 clamp.

## 4. Vehicles (`vehicles.js`)

Five original vehicles; `starter-gt` is free and owned on a fresh profile.

| id | Name | Unlock | Max speed (u/s) | Acceleration (u/s²) | Handling | Braking (u/s²) | Nitro capacity |
|----|------|--------|----------------:|--------------------:|---------:|---------------:|---------------:|
| `starter-gt` | Rookie GT | Free | 340 | 240 | 1.00 | 560 | 100 |
| `drifter` | Drift Fox | 800 coins | 330 | 265 | 1.15 | 580 | 100 |
| `vortex` | Vortex X | 1500 coins | 365 | 255 | 1.05 | 590 | 110 |
| `titan` | Titan GT | Level 3 | 395 | 215 | 0.92 | 620 | 105 |
| `phantom` | Phantom RS | 3200 coins | 380 | 290 | 1.12 | 640 | 120 |

Each definition also has `name`, `description`, and `palette` (body, accent, stripe, window
colors) used by the procedural car sprite renderer. Unlock shape:
`{ type: 'free' } | { type: 'coins', cost } | { type: 'level', level }`.

### 4.1 Effective statistics (pure function in `UpgradeManager`)

Given upgrade levels `e` (engine), `t` (tires), `h` (handling), `b` (brakes), `n` (nitro),
`c` (boost capacity) and damage fraction `dmg = damage / 100`:

```text
maxSpeed       = base.maxSpeed      × (1 + 0.04·e) × (1 − 0.12·dmg)
acceleration   = base.acceleration  × (1 + 0.07·e) × (1 − 0.10·dmg)
braking        = base.braking       × (1 + 0.08·b)
handlingBase   = base.handling      × (1 − 0.12·dmg)
grip           = gripBase × handlingBase × (1 + 0.06·t)
turnRate       = turnRateBase × handlingBase × (1 + 0.06·h)
nitroCapacity  = base.nitroCapacity × (1 + 0.15·n)
nitroPower     = 1 + 0.05·c
```

Nitro boost at runtime: `accel = acceleration × (1 + (1.9 − 1) × nitroPower)`,
`maxSpeedBoost = maxSpeed × (1 + (1.18 − 1) × nitroPower)`.

### 4.2 Statistic display (`UpgradeManager.getDisplayStats`)

| Stat | Value | Bar fill (0–1) |
|------|-------|----------------|
| Top Speed | `round(maxSpeed)` `km/h` | `clamp(maxSpeed / 450)` |
| Acceleration | `round(acceleration)` | `clamp(acceleration / 320)` |
| Handling | `round(100 × base.handling × (1 + 0.06·t) × (1 + 0.06·h) × (1 − 0.12·dmg))` | `clamp(rating / 130)` |
| Braking | `round(braking)` | `clamp(braking / 700)` |
| Nitro | `round(nitroCapacity / 28 × 10) / 10` `s boost` | `clamp(nitroCapacity / 160)` |
| Boost | `round(100 × nitroPower)` `% boost power` (100% at stock, +5 points per level) | `clamp((nitroPower − 1) / 0.20)` |

Garage and selection screens show display stats for current damage/upgrades; the garage shows
“current → next level” values for the selected upgrade before purchase. The garage upgrade rows
show the Nitro display stat for the `nitro` row and the Boost display stat for the `boost` row.

## 5. Upgrades (`upgrades.js`)

Six separate categories, each with 4 purchasable levels (level 0 = stock, max level 4). Cost
arrays are indexed by the level being purchased (index 0 → level 1).

| id | Label | Effect per level | Costs (levels 1–4) |
|----|-------|------------------|--------------------|
| `engine` | Engine | +4% max speed, +7% acceleration | 120, 220, 360, 540 |
| `tires` | Tires | +6% lateral grip | 100, 180, 300, 450 |
| `handling` | Handling | +6% steering rate | 100, 180, 300, 450 |
| `brakes` | Brakes | +8% braking | 90, 160, 260, 400 |
| `nitro` | Nitro | +15% nitro capacity | 100, 180, 300, 450 |
| `boost` | Boost Capacity | +5% boost power | 110, 200, 320, 480 |

Nitro and Boost Capacity are independent upgrades: `nitro` changes only nitro energy capacity
(and therefore boost duration), while `boost` changes only boost power (the excess over 1.0 of
the boost acceleration and max-speed multipliers).

Upgrade levels are stored per vehicle. Purchases are validated against max level and coin
balance (`EconomyManager.spendCoins`).

## 6. Economy (`economy.js`)

### 6.1 Difficulty multipliers

| Difficulty | Coin multiplier | XP multiplier |
|------------|----------------:|--------------:|
| `easy` | 0.8 | 0.8 |
| `normal` | 1.0 | 1.0 |
| `hard` | 1.3 | 1.25 |

Applied to Circuit/Championship race coin and XP rewards and rounded with `Math.round`; never
applied to Time Trial. Each coin component in §6.2 and the single XP formula are rounded once
after multiplying; for the configured multipliers this yields the same total as rounding the
combined subtotal (the laps component is computed on total validated laps, not per lap).

### 6.2 Circuit Racing and Championship race rewards (per validated race)

| Reward | Rule | Ref ID pattern |
|--------|------|----------------|
| Completion | 30 coins × difficulty coin multiplier | `race:<raceId>:completion` |
| Laps | 8 coins × validated laps completed × coin multiplier | `race:<raceId>:laps` |
| Win (position 1) | 60 coins × coin multiplier | `race:<raceId>:win` |
| Race XP | `(25 + positionXp[position−1] + (position === 1 ? 15 : 0)) × xp multiplier` | `race:<raceId>:xp` |
| Position XP table | 1st 60, 2nd 45, 3rd 35, 4th 25, 5th 20, 6th 15 (index by finishing position) | — |

All three coin components and the XP award are separate idempotent awards with the same race
ID. Each scored race attempt gets a unique `raceId` (for example `race-<base36 timestamp>-<seq>`)
when its countdown starts; unscored retries get a new `raceId` but no awards. Championship
events use the same per-event race rewards plus the championship rewards in §6.4. For a
default Normal-difficulty 5-lap win, the totals are 130 coins and 100 XP.

### 6.3 Time Trial rewards

| Reward | Rule | Ref ID pattern |
|--------|------|----------------|
| First completion on track | 50 coins and 35 XP, once per track | `tt-first:<trackId>` (coins), `tt-first:<trackId>:xp` |
| Run completion XP | 15 XP per scored completed run | `tt-complete:<raceId>:xp` |
| New personal-best lap | 25 coins and 10 XP per qualifying lap | `tt-best:<trackId>:<lapId>` (coins), `tt-best:<trackId>:<lapId>:xp` |

`<lapId>` is `<raceId>:L<lapNumber>` with 1-based lap numbers. Qualification is evaluated lap
by lap against an **effective record** that starts at the track's stored best lap at run start
(or no record when none is stored). A validated Time Trial lap qualifies when it is faster
than the effective record, or when no effective record exists; after a qualifying lap the
effective record becomes that lap's time. Thus, when a stored record exists, only laps beating
it qualify (and each faster later lap qualifies again); when no record exists, the first
validated lap qualifies and each later lap faster than the best qualifying lap so far
qualifies again. Every race/run commits its rewards, best-lap record updates, statistics,
damage and championship changes atomically only when a **scored** race/run completes; abandoned
or unscored runs change nothing in the save. Every validated lap in any scored completed
race/run that beats the stored track best at settlement updates that record. Each qualifying
lap's refId is evaluated once. Only scored Time Trial runs award Time Trial rewards.
Difficulty never modifies Time Trial.

### 6.4 Championship rewards and points

| Final position | 1 | 2 | 3 | 4 | 5 | 6 |
|----------------|---|---|---|---|---|---|
| Points per event | 10 | 8 | 6 | 5 | 4 | 3 |
| Championship coins | 500 | 300 | 200 | 120 | 80 | 60 |
| Championship XP | 150 | 100 | 75 | 50 | 40 | 30 |

Each new championship run receives a unique `runId` (for example
`champ-<base36 timestamp>-<seq>`). Final rewards are awarded once when the last required event
concludes (ref IDs `championship:<runId>:final` for coins and
`championship:<runId>:final:xp` for XP). Starting a new championship while one is active
forfeits the active run without final rewards.

### 6.5 Other economy rules

- Starting coins on a fresh profile: 0. Coins are integers ≥ 0; purchases that would make the
  balance negative are rejected.
- Level-up reward: 50 coins per level gained (ref ID `level:<newLevel>`).
- Repair cost: `damage <= 0 ? null : ceil(damage) × 2` coins (0 damage → repair unavailable).
- Transactions: `{ id, type: 'award' | 'spend', amount, category, refId, balanceAfter, timestamp }`
  where `id` is unique, `type` is `'award'` or `'spend'`, `amount` is a positive integer,
  `balanceAfter` is the resulting balance, and `timestamp` is epoch milliseconds. Keep the
  latest 200 transactions in the save.
- Spend refId patterns (audit only, never added to `claimedRewards`):
  - vehicle purchase: `purchase:<vehicleId>`
  - upgrade: `upgrade:<vehicleId>:<category>:<newLevel>`
  - repair: `repair:<vehicleId>:<txId>`
- `claimedRewards` is a saved array of award/XP refIds only. It is append-only and never
  truncated. Every coin award, XP award, Time Trial first/best reward, level reward, and
  championship final reward checks and records its refId there so the same claim can never be
  granted twice.
- Coin transaction categories: awards `race-completion`, `race-lap`, `race-win`,
  `championship`, `time-trial`, `time-trial-best`, `level-up`; spends `purchase-vehicle`,
  `upgrade`, `repair`.
- XP breakdown categories (results display and events): `race-xp`, `championship-xp`,
  `time-trial-first`, `time-trial-completion`, `time-trial-best`.

## 7. Progression (`progression.js`)

- XP for next level: `xpForLevel(level) = 100 + (level − 1) × 50` (level ≥ 1). The cumulative
  XP needed to reach level `L` is `sum(xpForLevel(1..L−1))`: L2 = 100, L3 = 250, L4 = 450,
  L5 = 700, L6 = 1000, L7 = 1350, L8 = 1750, L9 = 2200.
- `player.xp` stores lifetime XP; `player.level` is derived from thresholds on load and after
  every XP award (multiple level-ups processed in one award). `player.totalRaces` increments by
  1 for each scored completed run in any mode; `player.totalWins` increments by 1 when the
  player finishes 1st in a scored Circuit Racing or Championship event. Time Trial never awards
  a win; unscored retries, abandoned attempts and invalid runs increment neither counter.
- Track unlock levels (derived from `TrackData.unlockLevel`):

| Track | Unlock level | Cumulative XP |
|-------|-------------:|--------------:|
| Industrial Circuit | 1 (free) | 0 |
| City Circuit | 2 | 100 |
| Desert Speedway | 4 | 450 |
| Night Circuit | 6 | 1000 |
| Technical Raceway | 8 | 1750 |

- Vehicle unlocked by level: Titan GT at level 3 (250 XP). On reaching a level, newly unlocked
  tracks/vehicles are added to `tracks.unlocked` / `garage.ownedCars` and reported in the
  level-up event. Coin-purchase vehicles stay locked until purchased.

## 8. AI difficulty, rivals and championship (`ai.js`, `economy.js`)

### 8.1 Difficulty presets

| Parameter | Easy | Normal | Hard |
|-----------|-----:|-------:|-----:|
| `speedFactor` | 0.76 | 0.86 | 0.95 |
| `corneringFactor` | 0.70 | 0.80 | 0.90 |
| `steeringGain` | 2.2 | 2.8 | 3.4 |
| `lookAheadFactor` | 1.4 | 1.2 | 1.0 |
| `avoidanceSkill` | 0.45 | 0.70 | 0.90 |
| `recoveryDelay` (s) | 2.0 | 1.4 | 0.9 |
| `mistakeRate` | 0.10 | 0.04 | 0.0 |

Shared AI constants: `waypointLookAheadBase: 90` units, `waypointReachRadius: 26` units,
`avoidanceRadius: 95` units, `avoidanceConeAngle: 0.6` rad, `stuckSpeedThreshold: 25` u/s,
`stuckTime: 1.5` s, `offRoadTime: 1.2` s, `respawnSpeed: 40` u/s. Default difficulty: `normal`.

### 8.2 Rivals (AI competitors for Circuit and Championship)

| Rival ID | Name | Vehicle |
|----------|------|---------|
| `rival-voss` | Kira Voss | `vortex` |
| `rival-reyes` | Marco Reyes | `starter-gt` |
| `rival-park` | Jin Park | `drifter` |
| `rival-stone` | Ava Stone | `titan` |
| `rival-turner` | Dex Turner | `phantom` |

Rivals use their vehicle's base statistics (no upgrades, no nitro). Their effective pace is
governed by the selected difficulty preset. Grid order: rivals in slots 1–5, player in slot 6
(Circuit/Championship); player in slot 1 for Time Trial.

### 8.3 Championship

| Key | Value |
|-----|-------|
| `id` | `nova-championship` |
| `name` | Nova Championship |
| `events` | `industrial-circuit`, `city-circuit`, `desert-speedway` (default 3 events) |
| `laps` | 5 per event |
| `defaultDifficulty` | `normal` |
| `points` | [10, 8, 6, 5, 4, 3] |
| `coinRewards` | [500, 300, 200, 120, 80, 60] |
| `xpRewards` | [150, 100, 75, 50, 40, 30] |

Championship events are not blocked by free-play track unlock requirements; the event track is
playable for that event. `Next Race` = next championship event in Championship mode; otherwise
the next unlocked track in track order (`industrial-circuit`, `city-circuit`,
`desert-speedway`, `night-circuit`, `technical-raceway`) for the same mode.

## 9. Tracks (`TrackData.js`)

| id | Name | Difficulty (1–5) | Unlock | Theme and identity |
|----|------|------------------|--------|--------------------|
| `industrial-circuit` | Industrial Circuit | 1 | Free | Dark industrial tiles, grey asphalt, white markings, red/white barriers, central industrial obstacles, checkered finish line — first track, closely matches the reference. |
| `city-circuit` | City Circuit | 2 | Level 2 | Night city streets with building blocks, sidewalks, street lights and red/white barriers. |
| `desert-speedway` | Desert Speedway | 3 | Level 4 | Sand terrain, rocks and cacti decorations, wide fast curves. |
| `night-circuit` | Night Circuit | 4 | Level 6 | Dark navy ground, neon accents and floodlight glow, glowing barriers. |
| `technical-raceway` | Technical Raceway | 5 | Level 8 | Tight corners and chicanes, kerbs, technical stop-and-go layout. |

Each track definition includes: `id`, `name`, `description`, `difficulty`, `unlockLevel`,
`theme` (background style, palette, surface colors, barrier colors), `world`, `roadWidth`,
`centerline` (closed-loop control points in 1600×1000), `checkpointCount` (default 8 intermediate
checkpoints plus finish gate), `obstacles` (collidable shapes with draw kinds, kept off the
road), `decorations` (non-colliding, layer-tagged) and optional `grid` overrides. Preview images
are rendered from the built track geometry by `TrackRenderer` and cached by `AssetLoader`.

## 10. Default settings (`settings.js`)

| Key | Default | Validation |
|-----|---------|------------|
| `masterVolume` | 0.8 | finite number clamped 0–1 |
| `musicVolume` | 0.7 | clamped 0–1 |
| `sfxVolume` | 0.8 | clamped 0–1 |
| `musicEnabled` | true | boolean |
| `sfxEnabled` | true | boolean |
| `difficulty` | `normal` | one of `easy`, `normal`, `hard`; last-selected/default difficulty written by Mode Selection and Track Selection (Circuit Racing) |

LocalStorage key: `top-down-racing.save`; starter vehicle `starter-gt`; starter track
`industrial-circuit`. Full persistence structure and validation rules are in
[save-data-contract.md](./save-data-contract.md) and [save-schema.json](./save-schema.json).
