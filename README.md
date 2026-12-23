# Top-Down Racing — Circuit Championship

A browser-native 2D top-down arcade racing game built with vanilla ES2022 modules, Canvas 2D,
Web Audio and LocalStorage. The whole game is procedural: there are no image, font, audio or
script downloads at runtime and no backend service.

## Features

- **Three game modes**: Circuit Racing (6 cars, 5 laps by default), Time Trial (solo, 3 laps) and
  Nova Championship (3 events with points, standings and final rewards).
- **Five vehicles and five tracks**, unlocked through coins or player level.
- **Six independent upgrade categories** per vehicle: Engine, Tires, Handling, Brakes, Nitro
  (increases nitro energy capacity and boost duration) and Boost Capacity (increases boost
  power/strength).
- **Nitro boost, collision damage and garage repair**, with persisted damage and a cost of
  `ceil(damage) × 2` coins to repair.
- **Automatic saving** of coins, XP/level, vehicles, upgrades, damage, records, championship
  progress, statistics, transactions and audio settings.
- **Keyboard controls, responsive canvas scaling** from 1280×720 up to 2560×1440, synthesized
  audio with separate master/music/SFX controls, and pause/results/overlay navigation.

## Prerequisites

- [Node.js](https://nodejs.org/) 18 or newer and npm (for development, tests and building).
- A desktop Chromium-based browser (or any modern browser with Canvas 2D, Web Audio and
  LocalStorage) to play.
- For end-to-end tests: Playwright's Chromium browser (`npx playwright install chromium`).

## Setup

```bash
npm install
npm run dev
```

Open the URL printed by Vite (by default `http://localhost:5173`). Audio unlocks after the first
click or key press, as required by browser autoplay rules.

To build and serve the optimized static build:

```bash
npm run build
npm run preview
```

`vite.config.js` sets `base: './'`, so the `dist/` folder can be served from any static path.

## Controls

| Input | Action |
|-------|--------|
| `W` / `Up Arrow` | Accelerate |
| `S` / `Down Arrow` | Brake, then reverse once stopped |
| `A` / `Left Arrow` | Steer left |
| `D` / `Right Arrow` | Steer right |
| `Space` | Nitro boost (while the meter has energy and the race is running) |
| `Escape` | Pause during a race; resume from Pause; close overlays or dialogs |

Simultaneous inputs are supported, and held driving keys are released when the window loses
focus. Menus and dialogs are fully operable by mouse and keyboard (`Tab`, `Shift+Tab`, `Enter`,
`Space`, `Escape`).

## Scripts

| Command | Purpose |
|---------|---------|
| `npm run dev` | Start the Vite development server with hot reload |
| `npm run build` | Build the production bundle into `dist/` |
| `npm run preview` | Serve the built `dist/` bundle locally |
| `npm test` | Run the Vitest unit/integration suite in Node |
| `npm run test:e2e` | Run the Playwright browser suite against the Vite dev server |

### Test commands

```bash
npm test
npx vitest run tests/core/core.test.js
npm run test:e2e
npx playwright test tests/browser/performance.spec.js
```

The Playwright configuration starts the Vite dev server on `127.0.0.1:4173` and loads it with
`?e2e=1`. That query flag enables test-only hooks: whitelisted config overrides via
`window.__RACE_TEST_OVERRIDES__` and a small `window.__racingGame` debug API
(`getState`, `getSnapshot`, `test.setPlayerAutopilot`, `test.getPerfSample`). Normal sessions
without `?e2e=1` expose none of these and ignore any overrides.

## Architecture

The game is organized into small, single-responsibility ES modules with zero runtime
dependencies:

- **`src/core/`** — `GameEngine` (application orchestration and state transitions),
  `GameLoop` (fixed-timestep loop), `GameState` (the eleven-state enum and transition rules),
  `EventBus`, `Renderer` (Canvas 2D world/vehicle/HUD layering, DPR-capped backing store) and
  `AssetLoader` (cached procedural car sprites, track layers and previews).
- **`src/config/`** — all balance data: vehicles, upgrades, economy/rewards, progression,
  AI presets, gameplay/physics constants and audio settings. Config is deeply frozen at startup.
- **`src/entities/`** — runtime `Vehicle`, `PlayerCar`, `AICar` and `TrackObject` models.
- **`src/physics/`** — `VehiclePhysics` (movement, steering, grip, nitro multipliers),
  `CollisionSystem` (broad-phase wall/obstacle/car collision response and damage events) and
  `PhysicsEngine`.
- **`src/tracks/`** — `TrackData` (five data-only track definitions), `TrackManager` (track
  building and validation), `TrackRenderer` (themes, static layers, previews and barriers),
  `TrackCollision` (spatial-grid wall/obstacle queries) and `CheckpointManager`.
- **`src/racing/`** — `RaceManager` (race lifecycle, physics/AI/collision pipeline and
  settlement), `CountdownManager`, `LapManager`, `PositionManager`, `TimeTrialManager` and
  `ChampionshipManager` (events, points, standings, forfeit/resume and final rewards).
- **`src/ai/`** — `WaypointSystem`, `RacingBehavior` and `AIController` (route following, corner
  speed, avoidance, recovery and difficulty presets, plus the deterministic autopilot seam).
- **`src/systems/`** — rule and service owners: `SaveManager` (the sole LocalStorage owner;
  schema validation, normalization, migrations and recovery), `EconomyManager` (rewards,
  idempotent claims and the transaction ledger), `ProgressionManager`, `GarageManager`,
  `UpgradeManager`, `NitroSystem`, `DamageSystem`, `EffectsSystem` (pooled particles) and
  `AudioManager` (synthesized SFX and sequenced music contexts).
- **`src/input/`** — `InputManager` (keyboard state, simultaneous keys and blur release).
- **`src/ui/`** — `UIManager` (screen registry, overlays, confirm dialogs, toasts, focus/inert
  handling), the screen modules (Main Menu, Mode Selection, Track Selection, Vehicle Selection,
  Garage, Pause Menu, Results, Championship Standings, Player Profile, Settings), the Canvas
  `RaceHUD` and procedural garage/selection previews.
- **`src/styles/main.css`** — the dark industrial theme and entrance transitions, with a
  reduced-motion path.

Gameplay state flows through `GameEngine` and the rule managers above; UI screens only render
state and dispatch intents. Save data lives under the single LocalStorage key
`top-down-racing.save` and is always normalized on load, so missing, corrupt or partially
invalid data starts safely.

## Verification

Release criteria, the Definition-of-Done checklist, automated test maps and manual validation
scenarios are documented in
[`specs/001-top-down-racing-game/quickstart.md`](specs/001-top-down-racing-game/quickstart.md).
See **§6 Release / Definition-of-Done Checklist** for the full verification checklist and **§4
Manual Validation Scenarios** for the step-by-step walkthrough, including the timed SC-001
launch-to-first-movement check and the complete SC-015 progression loop.
