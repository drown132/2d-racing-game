# Contract: Save Data and Persistence

**Feature**: `specs/001-top-down-racing-game` | **Version**: 1.0.0 | **Date**: 2026-12-16

Normative JSON shape: [save-schema.json](./save-schema.json). Entity definitions and
lifecycles: [data-model.md](../data-model.md). Config values and reward refIds:
[config-contract.md](./config-contract.md).

## 1. Storage Format

- **Key**: `top-down-racing.save` in browser LocalStorage. One document only.
- **Encoding**: UTF-8 JSON string representing the `SaveData` object with `"version": 1`.
- **Ownership**: `SaveManager` is the only module that reads or writes LocalStorage. All other
  managers mutate the normalized in-memory save through `SaveManager` methods/state and then
  request `save()`.
- **Never trust saved data**: loading always validates and normalizes the parsed payload
  against configuration before any manager uses it. No renderer, UI or game system reads raw
  LocalStorage directly.
- **No backend / no alternative storage**: no cookies, IndexedDB, sessionStorage or network
  sync. If LocalStorage is unavailable, the game runs with an in-memory fresh save and reports
  save failures without crashing.

## 2. Fresh Default Save

A fresh profile is created when the key is absent or the stored value is unreadable or
unrecoverable. It has zero coins, zero XP, level 1, the starter car owned and selected, the
Industrial Circuit unlocked, no records, no transactions, no claimed rewards and default
settings.

```json
{
  "version": 1,
  "player": {
    "coins": 0,
    "xp": 0,
    "level": 1,
    "totalRaces": 0,
    "totalWins": 0
  },
  "garage": {
    "ownedCars": ["starter-gt"],
    "selectedCar": "starter-gt",
    "upgrades": {
      "starter-gt": {
        "engine": 0,
        "tires": 0,
        "handling": 0,
        "brakes": 0,
        "nitro": 0,
        "boost": 0
      }
    },
    "damage": {
      "starter-gt": 0
    }
  },
  "tracks": {
    "unlocked": ["industrial-circuit"]
  },
  "championship": {
    "active": null,
    "lastCompleted": null
  },
  "records": {
    "bestLaps": {}
  },
  "transactions": [],
  "claimedRewards": [],
  "settings": {
    "masterVolume": 0.8,
    "musicVolume": 0.7,
    "sfxVolume": 0.8,
    "musicEnabled": true,
    "sfxEnabled": true,
    "difficulty": "normal"
  }
}
```

## 3. Top-Level Shape

| Property | Required | Type | Notes |
|----------|----------|------|-------|
| `version` | yes | `1` | Any other value triggers migration (if registered) or fresh defaults. |
| `player` | yes | object | `coins`, `xp`, `level`, `totalRaces`, `totalWins`. |
| `garage` | yes | object | `ownedCars`, `selectedCar`, `upgrades`, `damage`. |
| `tracks` | yes | object | `unlocked` array of valid track IDs. |
| `championship` | yes | object | `active` and `lastCompleted`, each a run or `null`; never both non-null. |
| `records` | yes | object | `bestLaps` map keyed by track ID. |
| `transactions` | yes | array | Latest at most 200 coin transactions in chronological order. |
| `claimedRewards` | yes | array | Unique award/XP refIds; never truncated. |
| `settings` | yes | object | Audio volumes/toggles and default difficulty. |

Unknown properties are rejected by the schema and dropped during normalization.

### 3.1 Example: completed championship run (stored in `championship.lastCompleted`)

```json
{
  "runId": "champ-m8x2k1-1",
  "definitionId": "nova-championship",
  "difficulty": "normal",
  "status": "completed",
  "events": [
    {
      "index": 0,
      "trackId": "industrial-circuit",
      "laps": 5,
      "status": "completed",
      "classification": [
        { "competitorId": "player", "position": 1, "points": 10, "totalTimeMs": 312450 },
        { "competitorId": "rival-voss", "position": 2, "points": 8, "totalTimeMs": 314120 },
        { "competitorId": "rival-reyes", "position": 3, "points": 6, "totalTimeMs": 317800 },
        { "competitorId": "rival-park", "position": 4, "points": 5, "totalTimeMs": 319200 },
        { "competitorId": "rival-stone", "position": 5, "points": 4, "totalTimeMs": null },
        { "competitorId": "rival-turner", "position": 6, "points": 3, "totalTimeMs": null }
      ]
    },
    {
      "index": 1,
      "trackId": "city-circuit",
      "laps": 5,
      "status": "completed",
      "classification": [
        { "competitorId": "player", "position": 2, "points": 8, "totalTimeMs": 345600 },
        { "competitorId": "rival-voss", "position": 1, "points": 10, "totalTimeMs": 344900 },
        { "competitorId": "rival-reyes", "position": 3, "points": 6, "totalTimeMs": 348100 },
        { "competitorId": "rival-park", "position": 4, "points": 5, "totalTimeMs": 349500 },
        { "competitorId": "rival-stone", "position": 5, "points": 4, "totalTimeMs": 351000 },
        { "competitorId": "rival-turner", "position": 6, "points": 3, "totalTimeMs": 352300 }
      ]
    },
    {
      "index": 2,
      "trackId": "desert-speedway",
      "laps": 5,
      "status": "completed",
      "classification": [
        { "competitorId": "player", "position": 1, "points": 10, "totalTimeMs": 300200 },
        { "competitorId": "rival-voss", "position": 2, "points": 8, "totalTimeMs": 301800 },
        { "competitorId": "rival-reyes", "position": 3, "points": 6, "totalTimeMs": 303900 },
        { "competitorId": "rival-park", "position": 4, "points": 5, "totalTimeMs": 305100 },
        { "competitorId": "rival-stone", "position": 5, "points": 4, "totalTimeMs": null },
        { "competitorId": "rival-turner", "position": 6, "points": 3, "totalTimeMs": null }
      ]
    }
  ],
  "currentEventIndex": 3,
  "startedAt": 1797388800000,
  "completedAt": 1797420000000,
  "finalPosition": 1,
  "rewards": {
    "coins": 500,
    "xp": 150,
    "refIds": [
      "championship:champ-m8x2k1-1:final",
      "championship:champ-m8x2k1-1:final:xp"
    ]
  }
}
```

### 3.2 Example: record, reward refIds, and transactions

This excerpt shows a coherent ledger: a Normal 5-lap win (`race-m8x0aa-1`) awards 30 + 40 + 60
= 130 coins and 100 XP (reaching Level 2, +50 coins = 180); a 3-lap Time Trial
(`race-m8x0bb-2`) awards first-completion 50 coins, two qualifying best laps at 25 coins each
(coins 280), with the second lap setting the stored record at 57200 ms; an Engine level-1
upgrade then spends 120 coins, leaving 160.

```json
{
  "records": {
    "bestLaps": {
      "industrial-circuit": {
        "timeMs": 57200,
        "vehicleId": "starter-gt",
        "mode": "time-trial",
        "achievedAt": 1797395000000
      }
    }
  },
  "claimedRewards": [
    "race:race-m8x0aa-1:completion",
    "race:race-m8x0aa-1:laps",
    "race:race-m8x0aa-1:win",
    "race:race-m8x0aa-1:xp",
    "level:2",
    "tt-first:industrial-circuit",
    "tt-first:industrial-circuit:xp",
    "tt-complete:race-m8x0bb-2:xp",
    "tt-best:industrial-circuit:race-m8x0bb-2:L1",
    "tt-best:industrial-circuit:race-m8x0bb-2:L1:xp",
    "tt-best:industrial-circuit:race-m8x0bb-2:L2",
    "tt-best:industrial-circuit:race-m8x0bb-2:L2:xp"
  ],
  "transactions": [
    {
      "id": "tx-m8x0ab-1",
      "type": "award",
      "amount": 30,
      "category": "race-completion",
      "refId": "race:race-m8x0aa-1:completion",
      "balanceAfter": 30,
      "timestamp": 1797390000000
    },
    {
      "id": "tx-m8x0ab-2",
      "type": "award",
      "amount": 40,
      "category": "race-lap",
      "refId": "race:race-m8x0aa-1:laps",
      "balanceAfter": 70,
      "timestamp": 1797390000000
    },
    {
      "id": "tx-m8x0ab-3",
      "type": "award",
      "amount": 60,
      "category": "race-win",
      "refId": "race:race-m8x0aa-1:win",
      "balanceAfter": 130,
      "timestamp": 1797390000000
    },
    {
      "id": "tx-m8x0ab-4",
      "type": "award",
      "amount": 50,
      "category": "level-up",
      "refId": "level:2",
      "balanceAfter": 180,
      "timestamp": 1797390000000
    },
    {
      "id": "tx-m8x0ab-5",
      "type": "award",
      "amount": 50,
      "category": "time-trial",
      "refId": "tt-first:industrial-circuit",
      "balanceAfter": 230,
      "timestamp": 1797395000000
    },
    {
      "id": "tx-m8x0ab-6",
      "type": "award",
      "amount": 25,
      "category": "time-trial-best",
      "refId": "tt-best:industrial-circuit:race-m8x0bb-2:L1",
      "balanceAfter": 255,
      "timestamp": 1797395000000
    },
    {
      "id": "tx-m8x0ab-7",
      "type": "award",
      "amount": 25,
      "category": "time-trial-best",
      "refId": "tt-best:industrial-circuit:race-m8x0bb-2:L2",
      "balanceAfter": 280,
      "timestamp": 1797395000000
    },
    {
      "id": "tx-m8x0ab-8",
      "type": "spend",
      "amount": 120,
      "category": "upgrade",
      "refId": "upgrade:starter-gt:engine:1",
      "balanceAfter": 160,
      "timestamp": 1797398000000
    }
  ]
}
```

Spend refIds such as `upgrade:starter-gt:engine:1` are audit-only in `transactions` and never
appear in `claimedRewards`.

## 4. Cross-Field Invariants (enforced by SaveManager normalization and tests)

The JSON Schema validates structure, enumerations and numeric ranges. The following
cross-field invariants are additionally enforced by `SaveManager` normalization and asserted by
`tests/systems/saveManager.test.js`:

1. **Version**: `version === 1`. Missing, non-object, non-JSON, unknown/newer version or
   unrecoverable structure yields a fresh default save.
2. **Player**:
   - `coins`, `xp`, `totalRaces`, `totalWins` are non-negative integers (fractions are dropped to 0).
   - `totalWins <= totalRaces`.
   - `level` equals `levelForXp(xp)` using config progression thresholds.
3. **Garage**:
   - `ownedCars` contains only valid vehicle IDs, no duplicates, and always contains
     `starter-gt`; every vehicle whose unlock type is `level` with `unlock.level <= player.level`
     is added automatically.
   - `selectedCar` is in `ownedCars`; otherwise it becomes `starter-gt`.
   - `upgrades` keys equal `ownedCars` (unowned/unknown entries dropped, missing owned entries
     initialized to all zeros); each category is an integer `0..4` (non-numbers → 0, values
     clamped).
   - `damage` keys equal `ownedCars` (unowned/unknown entries dropped, missing owned entries
     initialized to 0); values are finite numbers clamped to `0..100` and rounded to two decimals
     (non-numbers → 0).
4. **Tracks**: `tracks.unlocked` contains only valid track IDs without duplicates, always
   contains `industrial-circuit`, and contains every track whose `unlockLevel <= player.level`.
5. **Championship**:
   - `active` (if non-null) has `status: "active"`, `completedAt: null`, `finalPosition: null`,
     `rewards: null`, `currentEventIndex < events.length`, and at least one `upcoming` event
     (an active run with every event completed is inconsistent and dropped);
     `lastCompleted` (if non-null) has `status: "completed"` with all fields populated. They are
     never both non-null.
   - `events` has 1–3 entries with sequential `index` values `0..n-1`; `trackId` is a valid
     track; `laps` is an integer `1..5`; `status` values form a contiguous prefix of
     `completed` events followed by `upcoming` events; `upcoming` events have
     `classification: null`; `completed` events have a non-empty classification (1–6 entries,
     unique competitor IDs, positions exactly `1..entryCount`, `player` present).
   - `currentEventIndex` equals the number of completed events (`events.length` when completed);
     for an active run this is the index of the next `upcoming` event.
   - Each classification's `points` is recomputed from the config points table by `position`;
     entries are ordered by `position` ascending.
   - For a `completed` run, every event is completed, `completedAt` is a non-negative integer,
     `finalPosition` is the player's 1-based rank in the derived standings (points desc, wins
     desc, best finish asc, config order), and `rewards` equals the config championship reward
     for that position with exact refIds `championship:<runId>:final` and
     `championship:<runId>:final:xp`.
   - An invalid or inconsistent run is dropped (`null`) with a console warning rather than
     being partially trusted.
6. **Records**: `records.bestLaps` keys are valid track IDs; each value has positive integer
   `timeMs`, valid `vehicleId`, mode in `circuit`/`time-trial`/`championship`, and non-negative
   integer `achievedAt`. Invalid entries are dropped.
7. **Transactions**:
   - At most 200 entries, chronological append order (oldest first). When normalization sees more
     than 200 valid entries, only the latest 200 are kept.
   - Each entry has non-empty `id`, positive integer `amount`, non-negative integer
     `balanceAfter` and `timestamp`, non-empty `refId`, and a `category` consistent with `type`:
     - `award` categories: `race-completion`, `race-lap`, `race-win`, `championship`,
       `time-trial`, `time-trial-best`, `level-up`.
     - `spend` categories: `purchase-vehicle`, `upgrade`, `repair`.
   - Invalid entries are dropped. During runtime every ledger mutation verifies
     `balanceAfter` equals the resulting `coins` value.
8. **Claimed rewards**: array of unique non-empty strings; duplicates removed preserving order;
   never truncated. Every award/XP refId granted in `EconomyManager`/`ProgressionManager` must
   be present after granting; spend refIds are never present.
9. **Settings**: volumes are finite numbers clamped `0..1` (non-finite → defaults); toggles are
   booleans (non-boolean → defaults); `difficulty` is `easy`/`normal`/`hard` (otherwise
   `normal`).
10. **Level-derived unlocks**: after normalization, a player at level 2+ has `city-circuit`
    unlocked, level 3+ owns `titan`, level 4+ has `desert-speedway` unlocked, level 6+ has
    `night-circuit` unlocked, and level 8+ has `technical-raceway` unlocked. Coin-purchase
    vehicles remain locked until purchased.

## 5. Load Pipeline and Recovery

`SaveManager.load()` runs the following steps in order and never throws to callers:

1. **Read**: obtain raw string from storage under `top-down-racing.save` inside a `try/catch`.
   Missing/empty value or unavailable storage → fresh default save.
2. **Parse**: `JSON.parse(raw)` inside `try/catch`. Syntax errors or any non-object/array/null
   result → fresh default save + `console.warn`.
3. **Version**: read `version`. If it is an integer lower than current and a registered
   migration chain exists, apply migrations sequentially. If it is missing, non-integer, newer
   than supported, or has no migration path → fresh default save + `console.warn`.
4. **Normalize**: run field-level sanitization/normalization per §4 against current
   configuration (unknown IDs filtered, defaults filled, values clamped, derived values and
   unlocks recomputed, invalid championship runs dropped).
5. **Adopt**: replace in-memory save with the normalized object. If normalization produced no
   usable root sections, a fresh default save is used instead.
6. Return a deep snapshot/copy for callers that must not mutate state directly.

| Input state | Result | Crash? |
|-------------|--------|--------|
| Key absent / empty | Fresh default save | No |
| Invalid JSON / truncated text | Fresh default save, warning | No |
| JSON array/number/string/null | Fresh default save, warning | No |
| Older supported version | Migrated then normalized | No |
| Unknown/newer version | Fresh default save, warning | No |
| Partial valid fields + invalid fields | Valid fields preserved; invalid fields recovered per §4 | No |
| Storage read throws (privacy/security) | In-memory fresh default save; later saves return `{ ok: false }` | No |

## 6. Save Triggers and Failure Handling

`SaveManager.save()` serializes the current in-memory save and writes it to
`top-down-racing.save` inside `try/catch`. It is called immediately after every persisted
mutation, including:

- starting a new championship, forfeiting an active championship, recording a championship
  event result, and concluding a championship;
- scored race settlement (single save after the full atomic batch: rewards, XP/levels/unlocks,
  records, stats, damage, championship updates);
- vehicle selection, vehicle purchase, upgrade purchase, repair;
- any settings change (audio volumes/toggles and difficulty);
- reset progress.

It is **not** called for per-frame simulation, abandoned/unfinished races, or unscored
championship retries; those leave the previously saved document intact. Settlement and all
purchase flows mutate the in-memory save and call `save()` once per user-visible action.
`save()` returns `{ ok: true }` on success and `{ ok: false, error }` on failure, emits
`save:failed` (UI may show a non-blocking warning) and keeps the in-memory session playable.

## 7. Reset Progress

- Only reachable from Settings via a Reset Progress button that opens the shared confirmation
  dialog. Cancelling leaves all in-memory and stored data unchanged.
- Confirming calls `SaveManager.resetProgress()`: builds a fresh default save, replaces the
  in-memory save, writes it to LocalStorage (or returns `{ ok: false }` if unwritable while
  keeping the fresh in-memory state), aborts any active race/championship, refreshes all
  managers and UI (coins, profile, garage, tracks, standings, settings), and navigates to
  Main Menu.
- Reset clears `transactions` and `claimedRewards` along with all progress; this is the only
  operation that removes claimed rewards.

## 8. Migrations and Versioning

- The schema version is the integer `version` field. Version `1` is the initial release;
  the migration registry is empty for v1.
- Future schema changes must increment `version`, add a migration function
  `migrate_vN_to_v(N+1)` registered in `SaveManager`, update `save-schema.json` and this
  contract, and add migration tests covering upgrade from the previous version and recovery
  from invalid migrated data.
- A save with a newer `version` than the running game supports is never partially parsed into
  the current model; it is replaced by fresh defaults for this session (writing later overwrites
  with the current version).
