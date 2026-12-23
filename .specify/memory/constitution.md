<!--
Sync Impact Report
==================
Version change: template scaffold (unratified) → 1.0.0
Rationale: First ratification. The resolved constitution-template scaffold contained only
placeholders; this amendment adopts the project's initial constitution from the supplied
project brief, so the version starts at 1.0.0 rather than incrementing a prior release.
Modified principles: template placeholders replaced by five defined principles
  - (slot 1) → I. Browser-Native, Offline-First Platform
  - (slot 2) → II. Reference-Faithful Visual Identity
  - (slot 3) → III. Complete, Functional Gameplay (NON-NEGOTIABLE)
  - (slot 4) → IV. Modular, Configurable Architecture
  - (slot 5) → V. Verified, Performant Incremental Delivery (NON-NEGOTIABLE)
Added sections:
  - Additional Constraints (Game Modes; Garage and Vehicles; Nitro, Economy, and Progression;
    AI, Tracks, and Collisions; Damage, Controls, and Race Flow; Audio and Persistence)
  - Development Workflow & Quality Gates (Spec Kit Plus Workflow; Required Test Coverage;
    Definition of Done)
Removed sections: none
Follow-up TODOs: none
-->

# 2D Top-Down Racing Game Constitution

## Core Principles

### I. Browser-Native, Offline-First Platform

The game MUST be a client-side web application built with HTML5 for structure, CSS3 for menus
and interfaces, JavaScript (ES6+) for game logic, and HTML5 Canvas for rendering the racing
environment. Sound effects and music MUST be produced with the Web Audio API, and persistent
player data MUST be stored in browser LocalStorage. The game MUST launch and run in a modern
desktop browser without a mandatory backend, a paid API, or a runtime network dependency.

Rationale: a self-contained browser game stays instantly playable and portable across sessions.

### II. Reference-Faithful Visual Identity

The visual design MUST closely follow the user's supplied reference image, and unnecessary
changes to its overall visual identity are prohibited. The environment MUST present a dark
industrial tiled background, detailed grey asphalt racing tracks, white inner and outer track
markings, red-and-white safety barriers, and industrial textures and decorative track elements
across multiple original circuit layouts. Cars MUST be detailed top-down 2D racing vehicles with
distinct colors and designs, visible wheels, windows, and body details, smooth steering and
rotation, and visual damage and nitro/boost effects. The HUD MUST use clean, readable racing
typography and MUST show position, race timer, lap counter, boost meter, speed indicator, race
countdown, coins, and player level.

Rationale: the reference art direction defines the product's identity, and the HUD is the
player's primary feedback channel during a race.

### III. Complete, Functional Gameplay (NON-NEGOTIABLE)

Every shipped feature MUST be genuinely functional. Placeholder implementations, fake buttons,
and non-functional menus presented as complete are prohibited. The game MUST include three
playable modes (Circuit Racing, Time Trial, Championship), a working garage with vehicle
selection, previews, purchases, upgrades, and repairs, nitro/boost, coin rewards, player
progression, AI opponents, vehicle damage, race countdown and results, and audio controls. A
player MUST be able to launch the game, select a car, start and finish a race in every mode,
earn coins and XP, upgrade and repair vehicles, and keep progress after a browser refresh.

Rationale: a racing game delivers value only when the full play–reward–upgrade loop works
end to end.

### IV. Modular, Configurable Architecture

Game logic MUST be split into small, focused ES modules with explicit interfaces and separate
responsibilities, including at minimum: Game Engine, Renderer, Input Manager, Physics Engine,
Collision System, Track Manager, Vehicle Manager, AI Controller, Race Manager, Lap and
Checkpoint Manager, Economy Manager, Garage and Upgrade Manager, Progression Manager, Audio
Manager, Save Manager, and UI Manager. The whole game MUST NOT live in a single JavaScript
file. All balance values (vehicle statistics, upgrade effects, reward amounts, XP thresholds,
nitro parameters, damage tuning, AI difficulty, and track data) MUST be centralized and
configurable; scattering hardcoded progression values across modules is prohibited. Code MUST
be readable, consistently named, and free of unnecessary duplication.

Rationale: modularity and centralized tuning keep the game testable, balanced, and maintainable
as content grows.

### V. Verified, Performant Incremental Delivery (NON-NEGOTIABLE)

The game MUST target a smooth 60 FPS on suitable desktop hardware using requestAnimationFrame
with delta-time-based updates. Gameplay code MUST avoid unnecessary object creation per frame,
optimize Canvas rendering, adapt to different browser window sizes, and stay responsive during
long races. Each major system MUST be tested independently, and critical errors MUST be fixed
before development moves to the next stage. After every major stage, the application MUST be
run, the implemented functionality tested, defects fixed, and previously working functionality
re-verified. The project MUST NOT be declared complete until every Definition of Done item is
satisfied.

Rationale: incremental verification prevents defect accumulation and protects frame rate and
playability throughout development.

## Additional Constraints

### Game Modes

- **Circuit Racing** MUST provide multiple AI opponents, live position tracking, multiple laps,
  a starting countdown, finish-line detection, race rewards, and final race results.
- **Time Trial** MUST be single-player and MUST provide a running lap timer, best-lap tracking,
  personal records, and clear track completion.
- **Championship** MUST run multiple races with points-based standings, championship
  progression, rewards, unlockable content, and final championship results.

### Garage and Vehicles

- The garage MUST provide a car selection screen, car previews, per-vehicle statistics, multiple
  unlockable vehicles, purchases paid with coins, an upgrade interface, damage repair, and
  persistent vehicle ownership and selected-vehicle state.
- Each vehicle MUST define configurable maximum speed, acceleration, handling, braking, and
  nitro capacity, and these statistics MUST be visible to the player.
- Upgrade categories MUST be Engine, Tires, Handling, Brakes, Nitro, and Boost Capacity.
  Upgrades MUST be purchased with in-game coins, MUST persist, and MUST have measurable effects
  on vehicle performance.

### Nitro, Economy, and Progression

- Nitro MUST provide an energy meter, boost activation, increased acceleration, limited boost
  duration, recharge or refill mechanics, visual boost effects, and audio feedback. Boost MUST
  be balanced so that it never makes normal racing mechanics irrelevant.
- Coins MUST be earned for completing races, finishing laps, winning races, completing
  championships, setting time-trial records, and completing progression objectives. Reward
  amounts MUST be calculated consistently, saved, and guarded against accidental duplicate
  claims.
- Player progression MUST track XP and level with defined experience thresholds, emit level-up
  notifications, unlock new cars and tracks, grant progression rewards, and persist across
  sessions.

### AI, Tracks, and Collisions

- AI opponents MUST follow circuit routes, navigate corners, maintain reasonable racing speeds,
  detect other vehicles, avoid track boundaries, compete against the player, complete laps, and
  hold accurate race positions. AI behavior MUST be configurable per difficulty level, and AI
  cars MUST obey the same fundamental track rules as the player.
- The game MUST ship multiple original circuit layouts. Each track MUST define track boundaries,
  drivable road detection, collision geometry, checkpoints, a finish line, an AI racing route,
  and track-specific starting positions.
- Lap validation MUST require all required checkpoints in order; a lap that skips checkpoints
  MUST NOT count. Finish-line detection MUST rely on validated checkpoints.

### Damage, Controls, and Race Flow

- Collisions MUST inflict damage. Damage MUST be communicated through visual damage states and
  indicators, MAY affect performance where appropriate, and MUST be repairable in the garage.
  Damage MUST be clear to the player without making the game unnecessarily frustrating.
- Default keyboard controls MUST be: W / Up Arrow accelerate; S / Down Arrow brake and reverse;
  A / Left Arrow steer left; D / Right Arrow steer right; Space nitro/boost; Escape pause.
  Simultaneous key presses MUST be supported, and held keys MUST be released when the browser
  loses focus.
- Every race MUST begin with a starting countdown that holds vehicles at their starting
  positions and starts the race when the countdown ends. Results MUST show final position,
  completion time, lap times, earned coins, and earned XP, and MUST offer retry and menu
  options.

### Audio and Persistence

- Audio MUST include engine sounds, acceleration and braking sounds, collision sounds, nitro
  activation sounds, countdown sounds, race completion sounds, and background music. Sound
  effects and music MUST have independent volume controls, and audio playback MUST respect
  browser autoplay restrictions.
- LocalStorage persistence MUST save coins, XP and level, unlocked vehicles, purchased upgrades,
  selected vehicle, unlocked tracks, championship progress, best lap times, and game settings.
  Save data MUST be validated on load with safe defaults, and missing, corrupted, or invalid
  save data MUST be handled gracefully.

## Development Workflow & Quality Gates

### Spec Kit Plus Workflow

All feature work MUST follow the Spec Kit Plus sequence: Constitution → Specify → Clarify →
Plan → Tasks → Analyze → Implement. Full implementation MUST NOT begin before requirements and
architecture are sufficiently defined. Work MUST proceed incrementally, running, testing, and
fixing the application and verifying earlier functionality after every major stage.

### Required Test Coverage

Each major system MUST be tested independently for at least: vehicle movement; steering and
physics; track collisions; AI navigation; checkpoint validation; lap counting; race completion;
coin rewards; vehicle purchases; upgrades; nitro; damage; player progression; save and load;
and audio controls.

### Definition of Done

The project MUST NOT be considered complete until all of the following are verified:

- The game launches successfully in a browser and the main menu works.
- Cars can be selected, and races can be started and completed.
- AI opponents race correctly and all three game modes work.
- Multiple tracks are playable, and lap and checkpoint systems work correctly.
- Nitro and upgrades measurably affect gameplay.
- Coins, rewards, player progression, damage, and repairs work correctly.
- Race results are displayed and audio controls work.
- Progress persists after refreshing the browser.
- No critical errors remain.

## Governance

This constitution supersedes conflicting practices and informal conventions. Every
specification, plan, task list, and implementation change MUST comply with it; any deviation
MUST be explicitly justified and approved before merge.

**Amendment procedure**: Amendments MUST be proposed in writing, state the motivation and
affected principles or sections, and be recorded with a Sync Impact Report and an updated
version line. Amendments take effect once approved by the project owner.

**Versioning policy**: The constitution follows semantic versioning. MAJOR increments cover
backward-incompatible governance changes, such as removing or redefining a principle. MINOR
increments cover new principles or sections, or materially expanded guidance. PATCH increments
cover clarifications, wording fixes, and other non-semantic refinements.

**Compliance review**: Every specification, plan, and review MUST verify compliance with the
Core Principles and Additional Constraints, and the Definition of Done is the release gate.
Unjustified complexity or violations MUST be removed before work is accepted.

**Version**: 1.0.0 | **Ratified**: 2026-12-16 | **Last Amended**: 2026-12-16
