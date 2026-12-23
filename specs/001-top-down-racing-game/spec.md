# Feature Specification: 2D Top-Down Racing Game

**Feature Branch**: `001-top-down-racing-game`

**Created**: 2026-12-16

**Status**: Draft

**Input**: User description: "Complete browser-based 2D top-down racing game with a fixed top-down camera: professional main menu; playable racing with keyboard controls, smooth vehicle physics, collision response and AI opponents; Circuit Racing (6 vehicles, 5 laps by default), Time Trial and Championship modes; five original tracks led by the reference-style Industrial Circuit; garage with five collectible vehicles, purchases, six upgrade categories (Engine, Tires, Handling, Brakes, Nitro and Boost Capacity), nitro boost, collision damage and repairs; coin economy, XP/level progression and player profile; HUD, race countdown, results, audio and persistent save data with reset option; eleven functional screens; 60 FPS performance target; full gameplay, racing, economy, progression, garage and persistence acceptance tests."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Drive a Car on the Industrial Circuit (Priority: P1)

A player opens the game in a desktop browser and reaches the Industrial Circuit, the reference-style track: dark industrial tiled surroundings, grey asphalt, white inner and outer markings, red-and-white safety barriers and a checkered finish line, all visible from a fixed top-down camera. Using the keyboard, the player accelerates, brakes, reverses and steers a top-down racing car that carries momentum, turns progressively and less sharply at speed, and collides believably with barriers and central obstacles instead of passing through them.

**Why this priority**: Driving a car on a track is the core of the game; nothing else has value if the player cannot launch the game and drive a car that feels smooth and stays within the circuit.

**Independent Test**: Start a drivable session on the Industrial Circuit with one vehicle. Verify the entire circuit scales to the window, all six controls respond (including simultaneous key presses), the car accelerates, brakes, reverses and steers with momentum and speed-dependent handling, barrier and obstacle collisions prevent leaving the circuit, and held keys release when the window loses focus.

**Acceptance Scenarios**:

1. **Given** the Industrial Circuit is loaded, **When** the player holds W or the Up Arrow, **Then** the car accelerates smoothly up to its maximum speed and keeps momentum while steering.
2. **Given** the car is moving forward, **When** the player presses S or the Down Arrow, **Then** the car brakes; when stopped and the key keeps being held, the car reverses at a lower maximum speed.
3. **Given** the car is moving at speed, **When** the player steers with A or the Left Arrow and D or the Right Arrow, **Then** the car rotates progressively, with tighter turns at low speed and wider turns at high speed rather than an instant heading change.
4. **Given** the car is heading toward a barrier or a central obstacle, **When** contact occurs, **Then** the car cannot pass through and is slowed or deflected with a visible physical response.
5. **Given** the game is open at a common desktop window size, **When** the window is resized, **Then** the whole circuit, finish line and vehicles remain visible and usable without camera rotation.

---

### User Story 2 - Complete a Circuit Race Against AI Opponents (Priority: P2)

A player starts a Circuit Racing event on the Industrial Circuit and sees six cars (the player plus five AI opponents) lined up on a starting grid. A 3-2-1-GO countdown holds every car until GO, then the player races five laps while AI opponents follow the circuit, slow for corners, avoid nearby cars, recover from mistakes and complete laps. The HUD shows position, race timer, lap counter, nitro meter, speed and coin notifications; only laps that pass every checkpoint in order count. At the finish, the results screen shows final position, total time, each lap time, best lap, coins earned, XP earned and achievements, with Retry, Next Race and Return to Menu actions.

**Why this priority**: AI competition, lap validation, live positions and results turn the driving core into a real race and are required by every competitive mode.

**Independent Test**: Launch a default Circuit race from the menu and complete it. Verify the grid has 6 cars, every car is frozen through 3, 2, 1 and moves only after GO, the timer starts at GO, AI cars complete laps without getting stuck, a lap completed without all checkpoints is rejected, positions update, and finishing opens results with all listed data and actions.

**Acceptance Scenarios**:

1. **Given** a Circuit race is about to start, **When** the countdown displays 3, 2 and 1, **Then** no vehicle, including AI cars, can move or boost, and all vehicles release only after GO appears while the race timer starts from zero.
2. **Given** the race is in progress, **When** the player crosses the finish line after passing every checkpoint in order on the final lap, **Then** the race ends and the player's position and times are recorded.
3. **Given** the player crosses the finish line without passing a required checkpoint, **When** lap completion is evaluated, **Then** the lap and the race are not counted as complete.
4. **Given** the race is running, **When** the player checks the HUD, **Then** position is at top-left, race timer at top-center, lap counter at top-right and nitro meter at bottom-left, with a speed indicator and coin reward notifications that do not block the track view.
5. **Given** the player finishes the race, **When** the results screen appears, **Then** it shows final position, total race time, individual lap times, best lap, coins earned, XP earned and offers Retry, Next Race and Return to Menu.

---

### User Story 3 - Set Lap Times in Time Trial (Priority: P3)

A player chooses Time Trial, picks an unlocked track and races alone with no AI opponents. A running lap timer and lap history track each lap, the best lap is highlighted, and personal records are stored per track. When the run is completed, results show lap times, the best lap, new records and any Time Trial coin rewards.

**Why this priority**: Time Trial reuses the driving and lap systems to deliver a complete single-player mode with a permanent record target.

**Independent Test**: Start a Time Trial on the Industrial Circuit. Verify no AI cars are present, complete the configured laps, and check that the lap timer, lap history, best lap, personal record, new-record notice and results update correctly and survive a game reload.

**Acceptance Scenarios**:

1. **Given** the player selects Time Trial, **When** the run starts on any unlocked track, **Then** the player is the only vehicle and the lap timer runs from GO.
2. **Given** the player completes a lap, **When** the lap ends, **Then** the lap time is added to the lap history and the best lap is updated if the new lap is faster.
3. **Given** the player finishes a lap faster than any previous session on that track, **When** the lap is validated, **Then** a new personal record is saved for that track and the eligible coin reward is granted once.
4. **Given** the Time Trial run is completed, **When** the results screen opens, **Then** it lists each lap time, the best lap, the record status and any coins and XP earned.

---

### User Story 4 - Compete in a Multi-Race Championship (Priority: P3)

A player enters a Championship made of multiple races. Each event awards points based on finishing position, the championship leaderboard shows standings after every race, and the player advances through the events in order. After the last required event, final standings, championship rewards and unlockable content are presented, and the outcome is saved so the season can be resumed or reviewed.

**Why this priority**: Championship adds the long-form goal that ties tracks, AI difficulty, rewards and progression together.

**Independent Test**: Start a new championship, complete every required event, and verify points are assigned by finishing position, the leaderboard updates after each event, progress is saved after each event, final standings appear only after all required events, and championship rewards are granted exactly once.

**Acceptance Scenarios**:

1. **Given** the player starts a championship, **When** an event finishes, **Then** every finisher receives points from a configured points table where higher finishes are worth at least as many points as lower finishes.
2. **Given** an event is completed, **When** the player returns to the championship standings, **Then** the leaderboard reflects all completed events and the next event is available.
3. **Given** the player has not completed every required event, **When** the player opens championship status, **Then** the championship is shown as in progress and final standings and rewards are not awarded.
4. **Given** the final required event is completed, **When** the championship concludes, **Then** final standings, championship rewards and any unlocks are presented and recorded once.
5. **Given** the player exits mid-championship, **When** the game is reopened, **Then** championship progress, points and the next event are restored.

---

### User Story 5 - Earn Coins, Gain XP and Level Up (Priority: P4)

A player earns coins for completing races, finishing laps, winning races, championship results, Time Trial achievements and progression rewards, and earns XP from racing that raises the player's level. Level-ups trigger a visible notification and may unlock vehicles, tracks or coin rewards. The profile shows current level, XP toward the next level, total races, total wins, best lap times and total coins. Every reward and balance is saved and cannot be claimed twice.

**Why this priority**: Rewards and progression give every race a purpose and fund the garage, upgrades and track unlocks.

**Independent Test**: With a fresh profile, complete a race and check that the results screen's coins and XP match the balance and profile totals exactly; reopen the results and retry to confirm no duplicate awards; add enough XP to cross a threshold and verify the level-up notification and unlock; reload and confirm all values persist.

**Acceptance Scenarios**:

1. **Given** a validated race is completed, **When** results are issued, **Then** coins for completion, laps, wins, championship results, Time Trial achievements and any level rewards are credited once and shown on the results screen.
2. **Given** results for a completion were already awarded, **When** the player reopens results, retries the race or reloads the game, **Then** the same completion does not grant coins or XP again.
3. **Given** the player's XP reaches the next threshold, **When** XP is awarded, **Then** the level increases, a level-up notification appears and any level reward or unlock is applied once.
4. **Given** any purchase is attempted, **When** the coin balance is lower than the cost, **Then** the purchase is refused, an explanation is shown and the balance never becomes negative.
5. **Given** the player opens the profile, **When** the profile loads, **Then** it shows level, current XP, XP required for the next level, total races, total wins, best lap times and total coins.

---

### User Story 6 - Use Nitro Boost and Manage Damage (Priority: P5)

During a race the player activates nitro with Space for a temporary burst of acceleration while energy remains in the meter, sees boost effects and hears boost audio, and cannot boost when the meter is empty. Collisions add vehicle damage shown as a percentage or health indicator and changing car appearance; higher damage may reduce performance but never leaves the car unusable, and damage can be repaired in the garage for coins.

**Why this priority**: Nitro and damage add racing tactics and make collisions meaningful; both depend on the driving and garage systems.

**Independent Test**: On track, press Space with a full meter and confirm acceleration increases, energy drains, effects and sound play, and releasing stops the boost; drain the meter and confirm Space does nothing. Force collisions and confirm the damage indicator and visual state change, the car stays drivable, and the garage repairs it for the displayed cost.

**Acceptance Scenarios**:

1. **Given** the nitro meter has energy and the race is running, **When** the player presses Space, **Then** acceleration increases temporarily, energy drains while boosting, and visual and audio boost effects play.
2. **Given** the nitro meter is empty, **When** the player presses Space, **Then** no boost occurs.
3. **Given** nitro is not in use, **When** time passes, **Then** the meter recharges up to its capacity.
4. **Given** the car collides with a barrier, obstacle or another vehicle, **When** the impact is evaluated, **Then** damage increases, the damage indicator updates and the car's appearance shows damage while the car remains drivable.
5. **Given** the vehicle has damage and the player can afford the displayed repair cost, **When** repair is confirmed in the garage, **Then** coins are deducted, damage returns to zero and the undamaged appearance is restored.

---

### User Story 7 - Collect, Upgrade and Repair Vehicles in the Garage (Priority: P5)

A player opens the Garage to see at least five original vehicles with distinct maximum speed, acceleration, handling, braking and nitro capacity. The first vehicle is free; locked vehicles show their coin price or progression requirement and can be purchased when eligible. Owned vehicles can be selected, previewed, upgraded across six categories (Engine, Tires, Handling, Brakes, Nitro, Boost Capacity) with multiple levels and coin costs, and repaired. Current and upgraded statistics are shown before purchase.

**Why this priority**: Vehicle ownership and upgrades are the main coin sink and the primary way players improve performance.

**Independent Test**: From a fresh profile, confirm the starter vehicle is owned and selected; purchase or unlock another vehicle with sufficient coins; upgrade each category and verify the displayed statistic and on-track performance change; attempt purchases with insufficient coins; reload and confirm ownership, selection, upgrade levels and repair state persist.

**Acceptance Scenarios**:

1. **Given** a fresh profile, **When** the garage loads, **Then** the first vehicle is owned and selected at no cost, and at least four other locked vehicles show their unlock requirement.
2. **Given** a player can afford a locked vehicle, **When** the player purchases or unlocks it, **Then** the exact coin cost is deducted once, the vehicle becomes selectable and the change is saved.
3. **Given** an upgrade has an available next level, **When** the player confirms the upgrade, **Then** coins are deducted, the level increases by one, the vehicle's statistics improve measurably, and current and next-level statistics are shown.
4. **Given** an upgrade is at maximum level or coins are insufficient, **When** the player views it, **Then** purchase is unavailable and the reason is clear.
5. **Given** the player selects a different owned vehicle, **When** the selection is confirmed, **Then** that vehicle is used in subsequent races and remains selected after reload.

---

### User Story 8 - Navigate All Game Screens and Select Tracks (Priority: P6)

A player moves through a consistent, professional game interface: Main Menu, Mode Selection, Track Selection, Vehicle Selection, Garage, Racing Screen, Pause Menu, Race Results, Championship Standings, Player Profile and Settings. The Main Menu shows the logo, all mode and garage entries, player level and XP, and coin balance. Track Selection lists all five original circuits with preview, name, difficulty, unlock requirement and best time. Escape pauses a race.

**Why this priority**: Complete, working navigation makes every other capability reachable and is required before the game is accepted.

**Independent Test**: Walk every screen from the Main Menu using only visible controls; verify each button has an effect, player data matches saved data, all five tracks show preview, difficulty, requirement and best time, locked tracks cannot be started, Escape pauses and resumes, and returning to the menu works from pause and results.

**Acceptance Scenarios**:

1. **Given** a saved profile, **When** the Main Menu loads, **Then** the logo/title, Play, Garage, Car Selection, Championship, Time Trial, Track Selection, profile with level and XP, coin balance and Settings are shown and populated from saved data.
2. **Given** the player opens Track Selection, **When** the list appears, **Then** Industrial Circuit, City Circuit, Desert Speedway, Night Circuit and Technical Raceway each show a preview image, name, difficulty, unlock requirement and best time, with Industrial Circuit available from the start.
3. **Given** the player selects a locked track, **When** they try to start it, **Then** the start is blocked and the unlock requirement is shown.
4. **Given** a race is running, **When** the player presses Escape, **Then** the race pauses and a Pause Menu offers Resume, Restart and Return to Menu; resuming restores the exact race state.
5. **Given** any screen is open, **When** the player uses its navigation controls, **Then** navigation is consistent, no visible control is inert, and the player can always return to the Main Menu.

---

### User Story 9 - Control Audio and Settings (Priority: P6)

The player hears sound effects for engine, acceleration, braking, collision, nitro, countdown, race start and race completion, plus distinct music for the main menu, racing and championship. Settings provide master volume, music volume, sound-effects volume, a music toggle and a sound-effects toggle. Audio never starts before the player interacts with the page.

**Why this priority**: Audio is the final layer of racing feel and depends on working settings and persistence.

**Independent Test**: Open the game without any interaction and confirm silence, then interact and confirm menu music starts; adjust each volume control and toggle and verify only the intended sound changes; enter races and confirm the listed effects and racing music play; reload and verify settings persist.

**Acceptance Scenarios**:

1. **Given** the page has just loaded with no prior interaction, **When** the game starts, **Then** no audio plays until the player performs an interaction such as clicking or pressing a key.
2. **Given** audio is active, **When** the player changes master, music or sound-effect volume, **Then** only the affected audio changes immediately and the value persists after reload.
3. **Given** the music toggle or sound-effects toggle is off, **When** that audio category would play, **Then** it stays silent while the other category is unaffected.
4. **Given** a countdown, boost, collision, race start or race completion occurs, **When** the event happens, **Then** the matching sound effect plays, subject to current settings.

---

### User Story 10 - Save, Restore and Reset Progress (Priority: P6)

All player progress is saved automatically and restored when the game is reopened: coins, XP and level, owned and selected vehicles, upgrades, vehicle damage, unlocked tracks, best lap times, statistics, transaction records, championship progress and audio settings. Missing, invalid or corrupted saved data never crashes the game. A reset-progress option with a confirmation step returns the player to a fresh profile.

**Why this priority**: Persistent progress is what makes rewards, unlocks and records meaningful across sessions.

**Independent Test**: Play, purchase, upgrade, damage, set a record and change settings; close and reopen the game and compare everything. Blank or corrupt the saved data and confirm the game starts with safe defaults. Trigger reset and test both Cancel and Confirm.

**Acceptance Scenarios**:

1. **Given** the player has earned coins, gained XP and levels, bought or upgraded vehicles, unlocked tracks, set records, made championship progress and changed audio settings, **When** the game is reopened, **Then** all of this state is restored exactly.
2. **Given** saved data is missing, **When** the game starts, **Then** a valid fresh profile with the starter vehicle, Industrial Circuit and default settings is created without errors.
3. **Given** saved data is corrupted or contains invalid values, **When** the game starts, **Then** the game recovers to safe default values without crashing and remains playable.
4. **Given** the player chooses Reset Progress, **When** the confirmation is declined, **Then** nothing changes; **When** it is confirmed, **Then** all progress resets to a fresh profile and the reset is saved.
5. **Given** an in-progress race is abandoned by closing or refreshing the page, **When** the game reopens, **Then** no completion rewards from the unfinished race are granted and previous saved progress is intact.

---

### Edge Cases

- **Checkpoint cheating and reverse travel**: crossing the finish line backward, cutting across the infield, or skipping any checkpoint MUST NOT count as a lap or race completion; the driver must rejoin and pass checkpoints in order.
- **Duplicate rewards**: reopening results, retrying the same race, or reloading after finishing MUST NOT credit coins, XP, achievements or level rewards twice.
- **Insufficient funds**: any vehicle purchase, upgrade or repair whose cost exceeds the coin balance MUST be refused with a clear message and leave the balance unchanged and non-negative.
- **Empty nitro**: pressing Space with an empty meter, during the countdown, or while paused MUST NOT boost or consume energy.
- **Heavy damage**: damage is capped so the vehicle always remains drivable; a fully damaged vehicle can still finish and be repaired, never permanently unusable.
- **AI trouble**: an AI car that collides, is blocked or drifts off the racing line MUST recover and continue completing laps instead of stalling permanently.
- **AI finishing order**: AI cars that finish before the player keep their finishing order and times; when the player finishes, remaining cars receive positions based on finish order and course progress.
- **Leaving a race early**: quitting, restarting or refreshing mid-race MUST NOT award completion rewards or advance championship events; the unfinished race or event can be re-entered.
- **Window resize and focus loss**: resizing keeps the full circuit and HUD usable; losing browser focus releases all held keys so vehicles do not keep accelerating.
- **Audio restrictions**: no sound or music may play before the first user interaction; volume and toggle settings still persist while muted.
- **Locked content**: locked tracks and vehicles cannot be raced or upgraded until their unlock requirement is met; max-level upgrades cannot be purchased again.
- **Reset safety**: cancelling Reset Progress leaves every value untouched; only explicit confirmation resets the profile.
- **Unwritable save**: if progress cannot be saved, the game keeps running for the current session without crashing.

## Requirements *(mandatory)*

### Functional Requirements

#### Platform, Visuals, and Adaptation

- **FR-001**: The game MUST run entirely in a desktop web browser without installation, accounts, a backend service, or a network connection during play.
- **FR-002**: The racing environment MUST reproduce the reference identity: fixed top-down camera without rotation, dark industrial tiled background, grey asphalt circuit, white inner and outer road markings, red-and-white safety barriers, a checkered finish line, central obstacles and decorative industrial elements.
- **FR-003**: The full racing circuit MUST remain visible from the fixed top-down view and scale to fit different desktop browser window sizes and window resizing, including the HUD and all vehicles.
- **FR-004**: The race view MUST remain smooth and responsive with a target of 60 frames per second during full races on suitable desktop hardware.

#### Driving, Physics, and Collisions

- **FR-005**: The player MUST control the vehicle with the keyboard: W or Up Arrow accelerate, S or Down Arrow brake then reverse, A or Left Arrow steer left, D or Right Arrow steer right, Space nitro/boost, Escape pause. Simultaneous key presses MUST be supported.
- **FR-006**: Held driving inputs MUST be released when the browser window loses focus so the vehicle does not continue driving by itself.
- **FR-007**: Vehicle motion MUST include acceleration, maximum speed, braking, reverse, steering, friction, momentum, speed-dependent handling and collision response; the car MUST rotate progressively and never change direction instantaneously, and handling MUST feel smooth and responsive.
- **FR-008**: Barriers, track boundaries, central obstacles and other vehicles MUST collide with the vehicle: cars MUST NOT pass through them, MUST be slowed or deflected on impact, and MUST NOT cross outside the drivable circuit.

#### Tracks and Track Selection

- **FR-009**: The game MUST provide five original circuits: Industrial Circuit, City Circuit, Desert Speedway, Night Circuit and Technical Raceway. Each track MUST define valid collision boundaries, an AI racing route, checkpoints, a finish line, starting grid positions and a visible preview.
- **FR-010**: The Industrial Circuit MUST be available from a fresh profile and MUST closely resemble the reference image; the other tracks MUST be unlockable.
- **FR-011**: Track Selection MUST show each track's preview image, name, difficulty rating, unlock requirement, track-specific best time and availability, and MUST let the player select an unlocked track while blocking locked tracks with their requirement shown.

#### AI Opponents and Difficulty

- **FR-012**: Circuit races and championship events MUST include AI opponents: 5 AI cars plus the player (6 total) by default. The default number of vehicles and laps MUST be adjustable without redesigning the modes.
- **FR-013**: AI cars MUST follow the circuit's racing route and waypoints, steer smoothly through corners, adjust speed for upcoming corners, detect nearby vehicles and avoid collisions where possible, recover from minor navigation errors, complete laps and compete for race positions.
- **FR-014**: AI difficulty MUST offer Easy, Normal and Hard levels that change opponent performance and behavior (for example pace, cornering confidence and mistake frequency). Difficulty MUST be selectable for Circuit Racing and Championship, with Normal as the default.
- **FR-015**: AI cars MUST wait for the countdown, obey the same checkpoints, lap validation, boundaries, collisions and finish-line rules as the player, and be classified in the same standings.

#### Race Flow, HUD, and Results

- **FR-016**: Circuit Racing MUST support multiple competitors on a starting grid, a starting countdown, multiple laps (5 by default), live position tracking, checkpoint validation, finish-line detection, a race timer, final results and race rewards.
- **FR-017**: Each race MUST start with all vehicles positioned on the starting grid and held during a countdown showing 3, then 2, then 1, then GO. No vehicle, including AI cars, may move or boost before GO, and the race timer MUST begin at GO.
- **FR-018**: Lap counting MUST require passing all track checkpoints in order and then crossing the finish line; skipping checkpoints, cutting the course or crossing the line backward MUST NOT count as a lap or finish.
- **FR-019**: Race positions MUST update accurately for every vehicle based on validated lap and checkpoint progress and finishing order.
- **FR-020**: The in-race HUD MUST display current race position at top-left, race timer at top-center, lap counter at top-right and nitro/boost meter at bottom-left, plus a speed indicator and coin reward notifications. It MUST use readable racing typography, clear visual hierarchy and consistent industrial styling, and MUST NOT unnecessarily obstruct the circuit.
- **FR-021**: After a race, the results screen MUST display final position, total race time, each lap time, best lap, coins earned, XP earned and any rewards or achievements, and MUST offer Retry, Next Race and Return to Menu actions. Next Race MUST advance to the next championship event in Championship mode or the next available race in the same mode otherwise, and MUST be clearly unavailable with an explanation when no following race exists.
- **FR-022**: Only completed races that pass checkpoint and finish validation, and that have not already been claimed, MUST award coins (including completion, lap and win bonuses), XP or achievements; abandoned, invalid or restarted races MUST award nothing.
- **FR-023**: Pressing Escape during a race MUST pause the race (vehicle motion, timers and nitro energy frozen) and show a Pause Menu with Resume, Restart and Return to Menu.

#### Game Modes

- **FR-024**: Circuit Racing MUST let the player choose an unlocked track and difficulty, then compete against AI opponents under the race flow in FR-016 to FR-023.
- **FR-025**: Time Trial MUST be single-player with no AI opponents, providing a running lap timer, per-lap times, lap history, best-lap tracking, track-specific personal records and results at completion.
- **FR-026**: Championship MUST consist of multiple races (default 3 events) completed in sequence against AI opponents. Finishing positions MUST award points using a configured table in which higher positions earn at least as many points as lower positions. A championship leaderboard MUST update after every event, progress MUST be saved after every event, and the championship MUST conclude only after all required events are completed, presenting final standings, championship rewards and any unlockable content. A new championship MUST be startable at any time (restarting an active championship requires confirmation and forfeits its unfinished progress), and an in-progress championship MUST be resumable.
- **FR-027**: Championship races MUST use the selected AI difficulty (default Normal) and follow the same countdown, lap validation, results and reward rules as Circuit Racing. Championship events are not blocked by free-play track unlock requirements, and any track an event uses MUST be playable for the duration of that event.

#### Coins, Economy, and Progression

- **FR-028**: Coins MUST be awarded for completing races, completing laps, winning races, championship results, Time Trial achievements (track completion and new personal-best laps) and progression rewards. Reward amounts MUST come from configurable reward values.
- **FR-029**: The coin balance MUST be displayed on the Main Menu and on any screen where coins are earned or spent, and coin earnings MUST be reported on the results screen.
- **FR-030**: Every coin award and purchase MUST be saved as a transaction record; purchases MUST validate cost and balance, deduct the exact cost once, refuse insufficient funds with a clear message, and never allow a negative balance.
- **FR-031**: Any reward tied to a specific completed race, championship, level or Time Trial result MUST be granted at most once, even if results are reopened, the race is retried or the game is reloaded.
- **FR-032**: The player MUST earn XP from races (at minimum for participation, finishing position and wins, as configured). Reaching an XP threshold MUST raise the player's level, trigger a visible level-up notification and grant any configured level reward or unlock exactly once.
- **FR-033**: Vehicles and tracks beyond the starter content MUST be unlockable through coin purchase or player progression (level/XP) as specified per item, and each unlock requirement MUST be visible before purchase or selection.
- **FR-034**: The Player Profile MUST display current level, current XP, XP required for the next level, total races, total wins, best lap times and total coins.

#### Garage, Vehicles, and Upgrades

- **FR-035**: The game MUST include at least five original vehicles with distinct performance characteristics. Each vehicle MUST define maximum speed, acceleration, handling, braking and nitro capacity, and these statistics MUST be visible in the garage and selection screens.
- **FR-036**: The first vehicle MUST be available from a fresh profile at no cost. Other vehicles MUST be locked until their coin price or progression requirement is met.
- **FR-037**: The garage MUST display all available vehicles with ownership state, a preview of appearance, statistics and upgrade levels; it MUST allow selecting an owned vehicle, purchasing an unlockable vehicle with coin validation, and saving ownership and selection.
- **FR-038**: Upgrades MUST cover six separate categories: Engine, Tires, Handling, Brakes, Nitro and Boost Capacity. Each vehicle MUST have its own upgrade levels per category; Nitro and Boost Capacity MUST remain distinct upgrades.
- **FR-039**: Each upgrade category MUST have multiple levels with a coin cost per level and a measurable effect on the related vehicle performance. The garage MUST show current and next-level statistics before purchase, deduct coins once with validation, refuse purchases with insufficient coins, and persist all upgrades.
- **FR-040**: The vehicle selected in the garage MUST be the vehicle used in all race modes and MUST remain selected after reloading the game.

#### Nitro and Boost

- **FR-041**: Nitro MUST provide an energy meter, activation with Space, a temporary acceleration increase, limited energy capacity, energy drain while active and a recharge system when not active. Nitro MUST NOT activate when the meter is empty or while the race is paused or counting down.
- **FR-042**: Boost MUST produce visible effects and audio feedback. The Nitro upgrade MUST measurably increase nitro energy capacity, and the separate Boost Capacity upgrade MUST measurably improve boost performance (boost power).

#### Damage and Repair

- **FR-043**: Collisions MUST inflict vehicle damage shown as a percentage or health value with a HUD damage indicator and distinct visual damage states on the car. Damage MUST NOT make a vehicle permanently unusable and MUST be capped below that point.
- **FR-044**: Higher damage levels MUST apply a moderate handling or speed penalty that grows with damage and is clearly communicated; the penalty MUST never make the vehicle uncontrollable or unable to finish.
- **FR-045**: The garage MUST offer vehicle repair with a displayed coin cost based on the damage amount; confirmed repairs MUST deduct coins with validation and restore the vehicle to undamaged condition. Vehicle damage MUST persist across sessions until repaired.

#### Screens and Navigation

- **FR-046**: The application MUST provide eleven functional, visually consistent screens: Main Menu, Mode Selection, Track Selection, Vehicle Selection, Garage, Racing Screen, Pause Menu, Race Results, Championship Standings, Player Profile and Settings.
- **FR-047**: The Main Menu MUST show the game logo/title, Play, Garage, Car Selection, Championship, Time Trial, Track Selection, player profile summary with level and XP, coin balance and Settings; all entries MUST work and player information MUST load from saved data.
- **FR-048**: The Mode Selection screen MUST offer Circuit Racing, Time Trial and Championship with their available options (track and difficulty where applicable) and lead to the related flow.
- **FR-049**: The Vehicle Selection screen MUST show selectable owned vehicles with previews and statistics, show locked vehicles with unlock requirements, and allow changing the selected vehicle.
- **FR-050**: The Championship Standings screen MUST show the championship leaderboard, points per competitor, completed and upcoming events, and final standings when the championship concludes. It MUST be reachable whenever a championship is active or completed.
- **FR-051**: Navigation MUST be consistent across screens, every visible button and control MUST perform its stated action, and every non-race screen MUST offer a way back to the Main Menu.

#### Audio

- **FR-052**: Sound effects MUST cover engine, acceleration, braking, collision, nitro, countdown, race start and race completion events.
- **FR-053**: Background music MUST include distinct main menu, racing and championship music that switches to match the current context.
- **FR-054**: Settings MUST provide master volume, music volume, sound-effects volume, a music toggle and a sound-effects toggle; each MUST independently affect its intended audio and persist. No audio may start before the first user interaction with the page.

#### Persistence and Recovery

- **FR-055**: The game MUST automatically save and restore on startup: coin balance, XP and level, owned vehicles, selected vehicle, upgrade levels, vehicle damage, unlocked tracks, championship progress, best lap times, statistics (total races, wins), transaction records and audio settings.
- **FR-056**: Missing saved data MUST produce a valid fresh profile with the starter vehicle, Industrial Circuit and default settings. Corrupted or invalid saved data MUST be detected and recovered to safe defaults without crashing; if progress cannot be saved, the game MUST remain playable for the current session.
- **FR-057**: Settings MUST include a Reset Progress option that requires explicit confirmation, leaves all data unchanged when cancelled, and restores fresh-profile defaults when confirmed.

### Key Entities *(include if feature involves data)*

- **Player Profile**: The player's persistent progress: level, current XP, XP required for the next level, coin balance, total races, total wins, best lap times per track, owned vehicles, selected vehicle, unlocked tracks, and references to championships, transaction records and settings.
- **Vehicle**: An original racing car with a name, visual design and colors, unlock requirement (free, coin price or level), ownership state, base statistics (maximum speed, acceleration, handling, braking, nitro capacity), per-category upgrade levels, damage state and selected state.
- **Upgrade**: One of six categories (Engine, Tires, Handling, Brakes, Nitro, Boost Capacity) for a specific vehicle, with current level, maximum level, coin cost per level and the statistic improvement per level.
- **Track**: An original circuit (Industrial Circuit, City Circuit, Desert Speedway, Night Circuit, Technical Raceway) with its layout, difficulty, preview, unlock requirement, starting grid, checkpoints, racing route, finish line and track-specific best-lap records.
- **Race Result**: The validated outcome of a race: mode, track, difficulty, finishing position, total time, lap times, best lap, coins earned, XP earned, achievements and reward-claim state.
- **Championship**: A multi-event series with its event list (track, laps, difficulty), points table, current event, per-competitor standings, completion state and championship rewards.
- **Coin Transaction**: A record of a coin award or expenditure with amount, source or purpose, timestamp and resulting balance, used to prevent duplicate claims and audit balance changes.
- **Player Settings**: Master volume, music volume, sound-effects volume, music toggle and sound-effects toggle.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A new player can go from launching the game to moving on the Industrial Circuit in under 30 seconds, with the entire circuit visible at desktop window sizes from 1280×720 through 2560×1440.
- **SC-002**: All three game modes (Circuit Racing, Time Trial, Championship) can each be started from the Main Menu and completed end-to-end, with results shown at the end of every completed race, run or championship.
- **SC-003**: A default Circuit race runs with 6 vehicles including the player for 5 laps, and all 5 AI opponents complete the race without getting permanently stuck in every acceptance run across Easy, Normal and Hard.
- **SC-004**: 100% of laps completed without passing every checkpoint in order are rejected, and 100% of valid final laps end the race.
- **SC-005**: In every tested race, the displayed position of each car matches its actual order by validated lap and checkpoint progress and finish time.
- **SC-006**: Across a session and after reload, the coin balance equals the sum of all awarded coins minus all purchases, never drops below zero, and repeating a results view or retry never increases rewards.
- **SC-007**: Every XP award, level-threshold crossing, level-up notification and unlock matches the configured progression values, and a level-up occurs at most once per threshold crossing.
- **SC-008**: All five vehicles and all six upgrade categories work: the starter vehicle is free, every other vehicle is obtainable, and every upgrade level produces a measurable improvement in its associated statistic (Nitro capacity for Nitro; boost power for Boost Capacity).
- **SC-009**: Nitro activates only when energy is available, increases acceleration while active, drains energy while boosting, recharges when inactive, and has no effect when empty.
- **SC-010**: Collisions always increase the damage indicator; a fully damaged vehicle remains drivable; a confirmed repair reduces damage to zero and deducts the displayed cost.
- **SC-011**: 100% of progress categories (coins, XP/level, owned and selected vehicles, upgrades, damage, unlocked tracks, championship progress, best lap times, statistics, audio settings) survive closing and reopening the game; missing, corrupted or invalid saved data always starts safely; a cancelled reset changes nothing while a confirmed reset clears everything.
- **SC-012**: All 11 screens are reachable, an acceptance walkthrough finds zero inert controls, and main menu, track selection, garage, profile and championship displays always match saved state.
- **SC-013**: All 8 sound-effect events and 3 music contexts play when triggered, audio starts only after the first user interaction, and each volume control and toggle changes only its own category and persists after reload.
- **SC-014**: A full 5-lap race with 6 cars holds the 60 frames-per-second target on suitable desktop hardware, stays responsive after window resizing, and completes without crashes or freezes.
- **SC-015**: From a fresh profile, a tester can complete the full loop — play a race, earn coins and XP, level up, buy a vehicle, buy an upgrade, repair damage, set a Time Trial record and finish a championship — without encountering a blocking defect.

## Assumptions

- Target users play on desktop browsers with a keyboard; touch controls, gamepads and mobile layouts are out of scope.
- The player profile is local to the browser and device; there are no user accounts, cloud sync or multiplayer.
- Default race settings are 6 vehicles total (player plus 5 AI) and 5 laps for Circuit Racing and Championship events; Time Trial defaults to 3 timed laps; a championship defaults to 3 events. These defaults are adjustable without changing the requirements.
- Championship events use their own fixed track sequence (default three events on different tracks) and are not blocked by free-play track locks; track unlock requirements still apply when starting Circuit Racing or Time Trial on a locked track.
- Vehicle names, designs, prices, unlock levels, reward amounts, XP thresholds, upgrade costs, points tables and AI tuning are balance and content decisions to be defined using configurable values, within the minimum counts and rules stated in the requirements (at least five vehicles, six upgrade categories with multiple levels, five tracks).
- Upgrade categories are aligned with the project constitution's six separate categories: Engine, Tires, Handling, Brakes, Nitro and Boost Capacity. Nitro upgrades increase nitro energy capacity; Boost Capacity upgrades increase boost power; neither upgrade combines the other's effect.
- Vehicle damage persists between sessions until repaired, repair cost scales with the damage amount, and the vehicle remains usable at maximum damage.
- A race ends for the player when they finish the final lap; AI cars that have already finished keep their order and times, and remaining cars are ranked by course progress at that moment.
- "Next Race" advances to the next championship event in Championship mode, or the next available race in the same mode otherwise; when no following race exists, it is shown as unavailable with an explanation.
- Pausing via Escape freezes the race state; Restart restarts the same race with no rewards for the abandoned attempt.
- Time Trial coin rewards are granted for first track completion and for each new personal-best lap (once per qualifying result), and XP is granted for completed Time Trial runs.
- Default settings are: AI difficulty Normal, music and sound effects enabled at a moderate volume, and a fresh profile containing the starter vehicle, the Industrial Circuit and zero coins/XP.
- Clearing browser storage or using a different browser starts a fresh profile; saved data is not expected to transfer between devices.
