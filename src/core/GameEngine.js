// Composition root and flow controller (contracts/module-contracts.md §3).
// Owns the active state, navigation, systems, renderer, UI manager and game loop.
// Race, audio, garage and remaining screen modules are attached in later phases
// through the same injection points.

import defaultConfig from '../config/index.js';
import { EventBus } from './EventBus.js';
import { GameState, canTransition } from './GameState.js';
import { GameLoop } from './GameLoop.js';
import { Renderer } from './Renderer.js';
import { AssetLoader } from './AssetLoader.js';
import { InputManager } from '../input/InputManager.js';
import { SaveManager, deepClone } from '../systems/SaveManager.js';
import { EconomyManager } from '../systems/EconomyManager.js';
import { GarageManager } from '../systems/GarageManager.js';
import { ProgressionManager } from '../systems/ProgressionManager.js';
import { UpgradeManager } from '../systems/UpgradeManager.js';
import { TrackManager } from '../tracks/TrackManager.js';
import { TrackRenderer } from '../tracks/TrackRenderer.js';
import { PhysicsEngine } from '../physics/PhysicsEngine.js';
import { CollisionSystem } from '../physics/CollisionSystem.js';
import { AIController } from '../ai/AIController.js';
import { RaceManager } from '../racing/RaceManager.js';
import { TimeTrialManager } from '../racing/TimeTrialManager.js';
import { ChampionshipManager } from '../racing/ChampionshipManager.js';
import { NitroSystem } from '../systems/NitroSystem.js';
import { DamageSystem } from '../systems/DamageSystem.js';
import { EffectsSystem } from '../systems/EffectsSystem.js';
import { AudioManager } from '../systems/AudioManager.js';
import { UIManager } from '../ui/UIManager.js';
import { MainMenu } from '../ui/MainMenu.js';
import { ModeSelection } from '../ui/ModeSelection.js';
import { TrackSelection } from '../ui/TrackSelection.js';
import { RaceHUD } from '../ui/RaceHUD.js';
import { PauseMenu } from '../ui/PauseMenu.js';
import { ResultsScreen } from '../ui/ResultsScreen.js';
import { ChampionshipStandings } from '../ui/ChampionshipStandings.js';
import { PlayerProfile } from '../ui/PlayerProfile.js';
import { VehicleSelection } from '../ui/VehicleSelection.js';
import { GarageUI } from '../ui/GarageUI.js';
import { SettingsMenu } from '../ui/SettingsMenu.js';

const VALID_DIFFICULTIES = ['easy', 'normal', 'hard'];

function detectE2E() {
  try {
    if (typeof window === 'undefined' || !window.location) return false;
    return new URLSearchParams(window.location.search).get('e2e') === '1';
  } catch {
    return false;
  }
}

const VALID_TRACK_MODES = new Set(['circuit', 'time-trial']);

export class GameEngine {
  constructor({
    canvas = null,
    uiRoot = null,
    config: cfg = defaultConfig,
    eventBus = null,
    storage,
    clock,
    e2e,
    trackRenderer = null,
  } = {}) {
    this.config = cfg;
    this.eventBus = eventBus || new EventBus();
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.e2e = e2e === undefined ? detectE2E() : !!e2e;
    this.clock = typeof clock === 'function' ? clock : () => Date.now();

    this.state = GameState.LOADING;
    this.initialized = false;
    this.autopilotEnabled = false;
    this.lastResult = null;
    this.lastRaceState = null;
    this._finalUnlocks = null;
    this.raceManager = null;
    this.audioManager = null;
    this._pausedFromState = null;
    this._audioUnlockAttached = false;
    this._audioUnlockHandler = null;
    this._unsubscribers = [];

    // ---- Foundational rule systems (shared, single owners) ----
    this.saveManager = new SaveManager({
      storage,
      clock: this.clock,
      config: cfg,
      eventBus: this.eventBus,
    });
    this.economyManager = new EconomyManager({
      saveManager: this.saveManager,
      config: cfg,
      eventBus: this.eventBus,
      clock: this.clock,
    });
    this.garageManager = new GarageManager({
      saveManager: this.saveManager,
      economyManager: this.economyManager,
      eventBus: this.eventBus,
      config: cfg,
    });
    this.progressionManager = new ProgressionManager({
      saveManager: this.saveManager,
      eventBus: this.eventBus,
      garageManager: this.garageManager,
      economyManager: this.economyManager,
      config: cfg,
    });
    this.upgradeManager = new UpgradeManager({
      saveManager: this.saveManager,
      garageManager: this.garageManager,
      economyManager: this.economyManager,
      eventBus: this.eventBus,
      config: cfg,
    });
    this.championshipManager = new ChampionshipManager({
      saveManager: this.saveManager,
      economyManager: this.economyManager,
      progressionManager: this.progressionManager,
      eventBus: this.eventBus,
      config: cfg,
      clock: this.clock,
    });

    // ---- Tracks, assets, rendering ----
    this.trackManager = new TrackManager({ config: cfg });
    this.trackRenderer = trackRenderer || new TrackRenderer({ config: cfg });
    this.assetLoader = new AssetLoader({
      trackManager: this.trackManager,
      trackRenderer: this.trackRenderer,
      config: cfg,
    });
    this.renderer = new Renderer({
      canvas: this.canvas,
      config: cfg,
      getCarSprite: (vehicleId) => this.assetLoader.getCarSprite(vehicleId),
      getTrackLayer: (trackId) => this.assetLoader.getTrackLayer(trackId),
    });
    this.raceHUD = new RaceHUD({ config: cfg });
    this.physicsEngine = new PhysicsEngine({ config: cfg });
    this.collisionSystem = new CollisionSystem({ config: cfg });
    this.aiController = new AIController({ config: cfg, eventBus: this.eventBus });
    this.timeTrialManager = new TimeTrialManager({ config: cfg });
    this.nitroSystem = new NitroSystem({ config: cfg, eventBus: this.eventBus });
    this.damageSystem = new DamageSystem({ config: cfg, eventBus: this.eventBus });
    this.effects = new EffectsSystem({ config: cfg, eventBus: this.eventBus });
    this.audioManager = new AudioManager({ config: cfg, eventBus: this.eventBus });
    this.raceManager = new RaceManager({
      config: cfg,
      eventBus: this.eventBus,
      saveManager: this.saveManager,
      garageManager: this.garageManager,
      upgradeManager: this.upgradeManager,
      economyManager: this.economyManager,
      progressionManager: this.progressionManager,
      championshipManager: this.championshipManager,
      nitroSystem: this.nitroSystem,
      damageSystem: this.damageSystem,
      physicsEngine: this.physicsEngine,
      collisionSystem: this.collisionSystem,
      aiController: this.aiController,
      trackManager: this.trackManager,
      timeTrialManager: this.timeTrialManager,
      clock: this.clock,
    });

    // ---- UI and input ----
    this.ui = new UIManager({ root: this.uiRoot, eventBus: this.eventBus, config: cfg });
    this.ui.setEngine(this);
    this.input = new InputManager({
      eventBus: this.eventBus,
      isRacingContext: () => this.isRacingState(),
    });

    // ---- Navigation context ----
    this.trackSelection = {
      mode: 'circuit',
      backState: 'MODE_SELECTION',
      returnTrackId: null,
    };

    this.loop = new GameLoop({
      update: (dt) => this.update(dt),
      render: () => this.render(),
      fixedStep: cfg.gameplay.fixedStep,
      maxFrameDelta: cfg.gameplay.maxFrameDelta,
      maxStepsPerFrame: cfg.gameplay.maxStepsPerFrame,
    });

    this._registerScreens();
    this._wireEvents();
  }

  _registerScreens() {
    this.ui.registerScreen(GameState.MAIN_MENU, new MainMenu());
    this.ui.registerScreen(GameState.MODE_SELECTION, new ModeSelection());
    this.ui.registerScreen(GameState.TRACK_SELECTION, new TrackSelection());
    this.ui.registerScreen(GameState.CAR_SELECTION, new VehicleSelection());
    this.ui.registerScreen(GameState.GARAGE, new GarageUI());
    this.ui.registerScreen(GameState.PAUSED, new PauseMenu());
    this.ui.registerScreen(GameState.RESULTS, new ResultsScreen());
    this.ui.registerScreen(
      GameState.CHAMPIONSHIP_RESULTS,
      new ChampionshipStandings({ mode: 'final' }),
    );
    this.ui.registerOverlay(
      'championship-standings',
      new ChampionshipStandings({ mode: 'overlay' }),
    );
    this.ui.registerOverlay('player-profile', new PlayerProfile());
    this.ui.registerOverlay('settings', new SettingsMenu());
  }

  _wireEvents() {
    this._unsubscribers.push(
      this.eventBus.on('escape:requested', () => {
        this.handleEscape();
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('state:changed', ({ next } = {}) => {
        if (
          next !== GameState.COUNTDOWN &&
          next !== GameState.RACING &&
          next !== GameState.PAUSED
        ) {
          this._silenceEngineAudio();
        }
        this._syncMusicContext();
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('overlay:changed', () => {
        this._syncMusicContext();
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('countdown:tick', (payload) => {
        this.audioManager?.playCountdownTick?.(payload?.tick);
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('race:go', () => {
        this.audioManager?.playRaceGo?.();
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('collision', (payload) => {
        const events = Array.isArray(payload?.events) ? payload.events : [];
        let strongestImpact = 0;
        for (const event of events) {
          if (!event) continue;
          if (event.aId !== 'player' && event.bId !== 'player') continue;
          const impact = Number(event.impactSpeed) || 0;
          if (impact > strongestImpact) strongestImpact = impact;
        }
        if (strongestImpact > 0) this.audioManager?.playCollision?.(strongestImpact);
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('race:finished', () => {
        this.audioManager?.playRaceComplete?.();
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('nitro:start', (payload) => {
        if (payload?.vehicleId === 'player') this.audioManager?.setNitroActive?.(true);
      }),
    );
    const stopNitro = (payload) => {
      if (payload?.vehicleId === 'player') this.audioManager?.setNitroActive?.(false);
    };
    this._unsubscribers.push(this.eventBus.on('nitro:stop', stopNitro));
    this._unsubscribers.push(this.eventBus.on('nitro:empty', stopNitro));
    this._unsubscribers.push(
      this.eventBus.on('save:reset', (payload) => {
        const settings = payload?.save?.settings || this.saveManager.getSave()?.settings;
        this.audioManager?.applySettings?.(settings);
        this._syncMusicContext();
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('race:finished', (payload) => {
        const result = payload?.result;
        if (!result) return;
        this.lastResult = result;
        if (
          result.scored &&
          result.mode === 'championship' &&
          result.championship?.isFinalEvent &&
          result.championship?.runId
        ) {
          this._finalUnlocks = {
            runId: result.championship.runId,
            unlockedTracks: [...(result.unlocks?.tracks || [])],
            unlockedVehicles: [...(result.unlocks?.vehicles || [])],
          };
        }
        if (this.state === GameState.RACING) {
          this.changeState(GameState.RESULTS, { result });
        }
      }),
    );
  }

  // ---- Audio ----

  _attachAudioUnlock() {
    if (this._audioUnlockAttached) return;
    if (typeof window === 'undefined' || typeof window.addEventListener !== 'function') {
      return;
    }
    const handler = () => {
      this._detachAudioUnlock();
      if (!this.audioManager) return;
      const unlocked = this.audioManager.unlock();
      if (!unlocked) return;
      this.audioManager.applySettings(this.saveManager.getSave()?.settings);
      this._syncMusicContext();
    };
    this._audioUnlockHandler = handler;
    window.addEventListener('pointerdown', handler, { capture: true, passive: true });
    window.addEventListener('keydown', handler, { capture: true, passive: true });
    this._audioUnlockAttached = true;
  }

  _detachAudioUnlock() {
    if (!this._audioUnlockAttached || !this._audioUnlockHandler) return;
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('pointerdown', this._audioUnlockHandler, true);
      window.removeEventListener('keydown', this._audioUnlockHandler, true);
    }
    this._audioUnlockAttached = false;
    this._audioUnlockHandler = null;
  }

  _resolveMusicContext() {
    if (this.ui?.hasOverlay?.('championship-standings')) return 'championship';
    switch (this.state) {
      case GameState.MAIN_MENU:
      case GameState.MODE_SELECTION:
      case GameState.TRACK_SELECTION:
      case GameState.CAR_SELECTION:
      case GameState.GARAGE:
        return 'menu';
      case GameState.CHAMPIONSHIP_RESULTS:
        return 'championship';
      case GameState.RESULTS: {
        const mode = this.lastResult?.mode || this.raceManager?.getRaceState?.()?.mode;
        return mode === 'championship' ? 'championship' : 'menu';
      }
      case GameState.COUNTDOWN:
      case GameState.RACING:
      case GameState.PAUSED: {
        const mode = this.raceManager?.getRaceState?.()?.mode;
        return mode === 'championship' ? 'championship' : 'racing';
      }
      default:
        return 'menu';
    }
  }

  _syncMusicContext() {
    if (!this.audioManager) return;
    this.audioManager.setMusicContext(this._resolveMusicContext());
  }

  _silenceEngineAudio() {
    if (!this.audioManager) return;
    this.audioManager.setEngineState({ active: false, speedRatio: 0, throttle: 0, braking: 0 });
    this.audioManager.setNitroActive(false);
  }

  _syncEngineAudio() {
    if (!this.audioManager) return;
    if (this.state !== GameState.COUNTDOWN && this.state !== GameState.RACING) return;
    const race = this.raceManager?.getRaceState?.();
    if (!race) return;
    const vehicles = Array.isArray(race.vehicles) ? race.vehicles : [];
    const player =
      vehicles.find((vehicle) => vehicle?.isPlayer) ||
      vehicles.find((vehicle) => vehicle?.id === 'player');
    if (!player) return;
    const baseMax = Number(player.effectiveStats?.maxSpeed);
    const nitroMultiplier =
      player.nitro?.active && Number(player.nitro.maxSpeedMultiplier) > 0
        ? Number(player.nitro.maxSpeedMultiplier)
        : 1;
    const maxSpeed = (Number.isFinite(baseMax) && baseMax > 0 ? baseMax : 340) * nitroMultiplier;
    const speed = Math.abs(Number(player.speed) || 0);
    const speedRatio = maxSpeed > 0 ? Math.min(1, speed / maxSpeed) : 0;
    const racing = this.state === GameState.RACING;
    const controls = player.controls || {};
    const throttle = racing
      ? Math.max(0, Math.min(1, Number(controls.throttle) || 0))
      : 0;
    const brakeInput = racing
      ? Math.max(0, Math.min(1, Number(controls.brake) || 0))
      : 0;
    const braking = speed > 1 ? brakeInput : 0;
    this.audioManager.setEngineState({ active: true, speedRatio, throttle, braking });
    this.audioManager.setNitroActive(racing && !!player.nitro?.active);
  }

  // ---- Lifecycle ----

  async init() {
    if (this.initialized) return this;
    this.saveManager.load();
    this.progressionManager.normalizeLevel();
    this.assetLoader.loadAll(this.trackManager);
    this.renderer.attachResize();
    this.input.attach();
    this.audioManager?.applySettings?.(this.saveManager.getSave()?.settings);
    this._attachAudioUnlock();
    this.initialized = true;
    this.changeState(GameState.MAIN_MENU, { boot: true });
    this._syncMusicContext();
    this.renderer.render(null, null, null);
    return this;
  }

  start() {
    this.loop.start();
    return this;
  }

  stop() {
    this.loop.stop();
    return this;
  }

  dispose() {
    this.stop();
    this.input.detach();
    this.renderer.detachResize();
    this._detachAudioUnlock();
    this.effects?.dispose?.();
    this.audioManager?.dispose?.();
    for (const unsubscribe of this._unsubscribers) {
      try {
        unsubscribe();
      } catch {
        /* ignore */
      }
    }
    this._unsubscribers = [];
    this.ui.dispose();
  }

  isRacingState() {
    return (
      this.state === GameState.COUNTDOWN ||
      this.state === GameState.RACING ||
      this.state === GameState.PAUSED
    );
  }

  // ---- State ----

  getState() {
    return this.state;
  }

  changeState(next, payload = {}) {
    if (!canTransition(this.state, next)) {
      console.error(`[GameEngine] Illegal state transition: ${this.state} -> ${next}`);
      return false;
    }
    const previous = this.state;
    this.state = next;
    this.eventBus.emit('state:changed', { previous, next, payload });
    this.ui.showScreen(next, payload);
    return true;
  }

  getSnapshot() {
    const raceSnapshot = this.raceManager?.getSnapshot ? this.raceManager.getSnapshot() : null;
    return deepClone({
      state: this.state,
      overlays: this.ui.getOverlayStack(),
      race: raceSnapshot,
      save: this.saveManager.getSnapshot(),
      lastResult: this.lastResult,
      nextRace: this.lastResult?.nextRace ?? null,
      autopilot: this.autopilotEnabled,
    });
  }

  // ---- Navigation ----

  goToMainMenu() {
    if (this.state === GameState.MAIN_MENU) {
      this.ui.refreshActive();
      return true;
    }
    if (this.state === GameState.RESULTS) {
      this.raceManager?.abort?.();
      this.input.reset();
      this._pausedFromState = null;
    }
    return this.changeState(GameState.MAIN_MENU, {});
  }

  openModeSelection({ focus = null } = {}) {
    if (this.state === GameState.MODE_SELECTION) {
      this.ui.showScreen(GameState.MODE_SELECTION, { focus });
      return true;
    }
    return this.changeState(GameState.MODE_SELECTION, { focus });
  }

  openTrackSelection({ mode = 'circuit', backState = 'MODE_SELECTION' } = {}) {
    if (!VALID_TRACK_MODES.has(mode)) {
      console.error(`[GameEngine] Unknown track selection mode: ${mode}`);
      return false;
    }
    if (backState !== GameState.MODE_SELECTION && backState !== GameState.MAIN_MENU) {
      console.error(`[GameEngine] Invalid track selection back state: ${backState}`);
      return false;
    }
    this.trackSelection = {
      mode,
      backState,
      returnTrackId: this.trackSelection.returnTrackId ?? null,
    };
    return this.changeState(GameState.TRACK_SELECTION, { mode, backState });
  }

  goBackFromTrackSelection() {
    const backState = this.trackSelection.backState || GameState.MODE_SELECTION;
    if (backState === GameState.MAIN_MENU) return this.changeState(GameState.MAIN_MENU, {});
    return this.changeState(GameState.MODE_SELECTION, { focus: 'circuit' });
  }

  openGarage() {
    return this._openScreenIfAvailable(GameState.GARAGE, {});
  }

  openCarSelection() {
    return this._openScreenIfAvailable(GameState.CAR_SELECTION, {});
  }

  _openScreenIfAvailable(state, payload) {
    if (!this.ui.hasScreen(state)) return false;
    if (this.state === state) {
      this.ui.refreshActive();
      return true;
    }
    return this.changeState(state, payload);
  }

  // ---- Race flows ----

  _launchRace(setup, payload = {}) {
    try {
      this.raceManager.startRace({
        ...setup,
        ...(this.autopilotEnabled ? { playerAutopilot: true } : {}),
      });
    } catch (error) {
      console.error('[GameEngine] Failed to start race', error);
      return false;
    }
    this.input.reset();
    this._pausedFromState = null;
    const changed = this.changeState(GameState.COUNTDOWN, {
      raceId: this.raceManager.getRaceState()?.raceId,
      trackId: setup.trackId,
      ...payload,
    });
    if (!changed) this.raceManager.abort();
    return changed;
  }

  _rivalCountFor(result) {
    if (!result || result.mode === 'time-trial') return 0;
    const total = Array.isArray(result.standings) ? result.standings.length : 0;
    return Math.max(0, Math.min(5, total - 1));
  }

  setDifficulty(difficulty) {
    if (!['easy', 'normal', 'hard'].includes(difficulty)) return false;
    const save = this.saveManager.getSave();
    if (save.settings.difficulty === difficulty) return true;
    save.settings.difficulty = difficulty;
    this.saveManager.save();
    return true;
  }

  startCircuitRace({ trackId = null, difficulty = null, ...rest } = {}) {
    if (this.state !== GameState.TRACK_SELECTION) return false;
    const save = this.saveManager.getSave();
    const resolvedTrackId = trackId || this.trackSelection.returnTrackId || null;
    if (!resolvedTrackId || !this.trackManager.getDefinition(resolvedTrackId)) return false;
    if (!save.tracks.unlocked.includes(resolvedTrackId)) return false;
    const resolvedDifficulty = ['easy', 'normal', 'hard'].includes(difficulty)
      ? difficulty
      : save.settings.difficulty || 'normal';
    const laps =
      Number.isInteger(rest.laps) && rest.laps > 0
        ? rest.laps
        : this.config.gameplay.race.laps;
    const aiCount =
      Number.isInteger(rest.aiCount) && rest.aiCount >= 0
        ? rest.aiCount
        : this.config.gameplay.race.aiCount;
    return this._launchRace({
      mode: 'circuit',
      trackId: resolvedTrackId,
      difficulty: resolvedDifficulty,
      laps,
      aiCount,
      ...(rest.unscoredRetry ? { unscoredRetry: true } : {}),
    });
  }

  startTimeTrial({ trackId = null } = {}) {
    if (this.state !== GameState.TRACK_SELECTION) return false;
    const save = this.saveManager.getSave();
    const resolvedTrackId = trackId || this.trackSelection.returnTrackId || null;
    if (!resolvedTrackId || !this.trackManager.getDefinition(resolvedTrackId)) return false;
    if (!save.tracks.unlocked.includes(resolvedTrackId)) return false;
    return this._launchRace({
      mode: 'time-trial',
      trackId: resolvedTrackId,
      difficulty: save.settings.difficulty || 'normal',
      laps: this.config.gameplay.timeTrial.laps,
      aiCount: 0,
    });
  }

  _resolveChampionshipDifficulty(difficulty) {
    if (VALID_DIFFICULTIES.includes(difficulty)) return difficulty;
    const save = this.saveManager.getSave();
    const stored = save.settings?.difficulty;
    if (VALID_DIFFICULTIES.includes(stored)) return stored;
    const fallback = this.config.economy.championship.defaultDifficulty;
    return VALID_DIFFICULTIES.includes(fallback) ? fallback : 'normal';
  }

  _launchChampionshipEvent(run, event) {
    if (!run || !event) return false;
    if (!this.trackManager.getDefinition(event.trackId)) return false;
    const eventIndex = Number.isInteger(event.index) ? event.index : 0;
    const events = Array.isArray(run.events) ? run.events : [];
    return this._launchRace({
      mode: 'championship',
      trackId: event.trackId,
      difficulty: run.difficulty,
      laps: event.laps,
      aiCount: this.config.gameplay.race.aiCount,
      championship: {
        runId: run.runId,
        eventIndex,
        isFinalEvent: eventIndex === events.length - 1,
      },
    });
  }

  _resumeActiveChampionship(stateGuard = null) {
    if (stateGuard !== null && this.state !== stateGuard) return false;
    const run = this.championshipManager.getActiveRun();
    if (!run) return false;
    const event = this.championshipManager.getNextEvent(run);
    if (!event) return false;
    return this._launchChampionshipEvent(run, event);
  }

  startChampionship({ difficulty = null, confirmForfeit = false } = {}) {
    if (this.state !== GameState.MODE_SELECTION) return false;
    const resolvedDifficulty = this._resolveChampionshipDifficulty(difficulty);
    const started = this.championshipManager.startNewChampionship({
      difficulty: resolvedDifficulty,
      confirmForfeit: !!confirmForfeit,
    });
    if (!started?.ok || !started.run) return false;
    const event = this.championshipManager.getNextEvent(started.run);
    if (!event) return false;
    return this._launchChampionshipEvent(started.run, event);
  }

  resumeChampionship() {
    return this._resumeActiveChampionship(GameState.MODE_SELECTION);
  }

  resumeChampionshipFromResults() {
    return this._resumeActiveChampionship(GameState.RESULTS);
  }

  pauseRace() {
    if (this.state !== GameState.COUNTDOWN && this.state !== GameState.RACING) return false;
    if (!this.raceManager?.getRaceState?.()) return false;
    const from = this.state;
    const changed = this.changeState(GameState.PAUSED, { from });
    if (!changed) return false;
    this._pausedFromState = from;
    this.input.reset();
    this.eventBus.emit('race:paused', {});
    return true;
  }

  resumeRace() {
    if (this.state !== GameState.PAUSED) return false;
    if (!this.raceManager?.getRaceState?.()) return false;
    const target =
      this._pausedFromState ||
      (this.raceManager.getRaceState().status === 'countdown'
        ? GameState.COUNTDOWN
        : GameState.RACING);
    const changed = this.changeState(target, { resumed: true });
    if (changed) {
      this._pausedFromState = null;
      this.eventBus.emit('race:resumed', {});
    }
    return changed;
  }

  restartRace() {
    if (this.state !== GameState.PAUSED) return false;
    const nextState = this.raceManager?.restart?.();
    if (!nextState) return false;
    this.input.reset();
    this._pausedFromState = null;
    const changed = this.changeState(GameState.COUNTDOWN, {
      raceId: nextState.raceId,
      restarted: true,
    });
    if (!changed) this.raceManager.abort();
    return changed;
  }

  abandonRaceToMenu() {
    if (this.state !== GameState.PAUSED) return false;
    this.raceManager?.abort?.();
    this.input.reset();
    this._pausedFromState = null;
    return this.changeState(GameState.MAIN_MENU, {});
  }

  retryFromResults() {
    if (this.state !== GameState.RESULTS) return false;
    const result = this.lastResult;
    if (!result) return false;
    if (result.mode === 'championship') {
      // Championship retries are unscored practice attempts of the same event.
      return this._launchRace({
        mode: 'championship',
        trackId: result.trackId,
        difficulty: result.difficulty,
        laps: result.laps,
        aiCount: this._rivalCountFor(result),
        unscoredRetry: true,
        championship: result.championship ? { ...result.championship } : null,
      });
    }
    if (result.mode === 'time-trial') {
      return this._launchRace({
        mode: 'time-trial',
        trackId: result.trackId,
        laps: result.laps,
        aiCount: 0,
      });
    }
    return this._launchRace({
      mode: 'circuit',
      trackId: result.trackId,
      difficulty: result.difficulty,
      laps: result.laps,
      aiCount: this._rivalCountFor(result),
    });
  }

  nextRaceFromResults() {
    if (this.state !== GameState.RESULTS) return false;
    const result = this.lastResult;
    const next = result?.nextRace;
    if (!next || !next.available) return false;
    if (next.mode === 'championship') {
      if (!next.trackId || next.label === 'Final Standings') {
        return this.openFinalStandings();
      }
      // Next official championship event of the active run.
      return this._resumeActiveChampionship(GameState.RESULTS);
    }
    if (next.mode === 'time-trial') {
      if (!this.trackManager.getDefinition(next.trackId)) return false;
      return this._launchRace({
        mode: 'time-trial',
        trackId: next.trackId,
        laps: this.config.gameplay.timeTrial.laps,
        aiCount: 0,
      });
    }
    const save = this.saveManager.getSave();
    if (!next.trackId || !this.trackManager.getDefinition(next.trackId)) return false;
    if (!save.tracks.unlocked.includes(next.trackId)) return false;
    return this._launchRace({
      mode: 'circuit',
      trackId: next.trackId,
      difficulty: next.difficulty || result.difficulty,
      laps: this.config.gameplay.race.laps,
      aiCount: this.config.gameplay.race.aiCount,
    });
  }

  openFinalStandings() {
    if (this.state !== GameState.RESULTS) return false;
    if (!this.lastResult || this.lastResult.mode !== 'championship') return false;
    return this.changeState(GameState.CHAMPIONSHIP_RESULTS, {
      result: this.lastResult,
    });
  }

  startNewChampionshipFromResults() {
    if (this.state !== GameState.CHAMPIONSHIP_RESULTS) return false;
    const save = this.saveManager.getSave();
    const difficulty = this._resolveChampionshipDifficulty(save.settings?.difficulty);
    const started = this.championshipManager.startNewChampionship({
      difficulty,
      confirmForfeit: false,
    });
    if (!started?.ok || !started.run) return false;
    const event = this.championshipManager.getNextEvent(started.run);
    if (!event) return false;
    return this._launchChampionshipEvent(started.run, event);
  }

  getFinalUnlocks(runId) {
    if (this._finalUnlocks && this._finalUnlocks.runId === runId) {
      return {
        tracks: this._finalUnlocks.unlockedTracks.slice(),
        vehicles: this._finalUnlocks.unlockedVehicles.slice(),
      };
    }
    return (
      this.championshipManager?.getFinalUnlocks?.(runId) || {
        tracks: [],
        vehicles: [],
      }
    );
  }

  // ---- Overlays, dialogs, escape ----

  openOverlay(view, props = {}) {
    if (!this.ui.hasRegisteredOverlay(view)) return false;
    this.ui.openOverlay(view, props);
    return true;
  }

  closeOverlay() {
    const closed = this.ui.closeOverlay();
    return closed !== null && closed !== undefined;
  }

  confirm(options) {
    return this.ui.confirm(options);
  }

  handleEscape() {
    if (this.ui.hasConfirm()) {
      this.ui.cancelConfirm();
      return true;
    }
    if (this.ui.hasOverlay()) {
      this.ui.closeOverlay();
      return true;
    }
    if (this.state === GameState.COUNTDOWN || this.state === GameState.RACING) {
      this.pauseRace();
      return true;
    }
    if (this.state === GameState.PAUSED) {
      this.resumeRace();
      return true;
    }
    return false;
  }

  resetProgress() {
    if (this.ui.hasConfirm()) this.ui.cancelConfirm();
    this.ui.closeAllOverlays();
    if (this.raceManager?.abort) {
      try {
        this.raceManager.abort();
      } catch (error) {
        console.error('[GameEngine] Failed to abort race during reset', error);
      }
    }
    this.lastResult = null;
    this.lastRaceState = null;
    this._finalUnlocks = null;
    this._pausedFromState = null;
    this.championshipManager?.clearRuntimeState?.();
    this.input.reset();
    const result = this.saveManager.resetProgress();
    if (this.state !== GameState.MAIN_MENU) {
      const previous = this.state;
      this.state = GameState.MAIN_MENU;
      this.eventBus.emit('state:changed', {
        previous,
        next: GameState.MAIN_MENU,
        payload: { reset: true },
      });
      this.ui.showScreen(GameState.MAIN_MENU, { reset: true });
    } else {
      this.ui.refreshActive();
    }
    this.ui.toast('Progress reset to a fresh profile.', 'success');
    return result;
  }

  // ---- E2E test hooks ----

  setPlayerAutopilot(enabled) {
    if (!this.e2e) return false;
    this.autopilotEnabled = !!enabled;
    this.raceManager?.setPlayerAutopilot?.(this.autopilotEnabled);
    return true;
  }

  getPerfSample(frameCount = 120) {
    const count = Math.max(1, Math.min(2000, Math.floor(Number(frameCount)) || 120));
    return new Promise((resolve) => {
      if (typeof requestAnimationFrame !== 'function') {
        resolve({ frames: 0, averageMs: 0, p95Ms: 0, fps: 0 });
        return;
      }
      const deltas = [];
      let last = null;
      const step = (timestamp) => {
        if (last !== null) deltas.push(timestamp - last);
        last = timestamp;
        if (deltas.length < count) {
          requestAnimationFrame(step);
          return;
        }
        const sorted = deltas.slice().sort((a, b) => a - b);
        const sum = deltas.reduce((acc, value) => acc + value, 0);
        const averageMs = sum / deltas.length;
        const p95Index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(0.95 * sorted.length) - 1));
        const p95Ms = sorted[p95Index];
        resolve({
          frames: deltas.length,
          averageMs,
          p95Ms,
          fps: averageMs > 0 ? 1000 / averageMs : 0,
        });
      };
      requestAnimationFrame(step);
    });
  }

  createDebugApi() {
    return {
      getState: () => this.getState(),
      getSnapshot: () => this.getSnapshot(),
      test: {
        setPlayerAutopilot: (enabled) => this.setPlayerAutopilot(enabled),
        getPerfSample: (frameCount = 120) => this.getPerfSample(frameCount),
      },
    };
  }

  // ---- Simulation & rendering ----

  update(dt) {
    if (this.state === GameState.COUNTDOWN || this.state === GameState.RACING) {
      if (!this.raceManager?.getRaceState?.()) return;
      const result = this.raceManager.update(dt, this.input.getControls());
      this._syncEngineAudio();
      this.effects?.update?.(dt, this.raceManager.getRaceState());
      if (result && result.go && this.state === GameState.COUNTDOWN) {
        this.changeState(GameState.RACING, {
          raceId: this.raceManager.getRaceState()?.raceId,
        });
      }
      if (result && result.status === 'finished' && this.state === GameState.RACING) {
        const finishedResult = result.result || this.raceManager.getRaceState()?.result;
        if (finishedResult) {
          this.lastResult = finishedResult;
          this.changeState(GameState.RESULTS, { result: finishedResult });
        }
      }
      return;
    }
    // No race simulation runs outside COUNTDOWN/RACING (including PAUSED and RESULTS).
  }

  render() {
    const inRace =
      this.state === GameState.COUNTDOWN ||
      this.state === GameState.RACING ||
      this.state === GameState.PAUSED;
    const raceState = inRace
      ? this.raceManager?.getRaceState?.() || null
      : null;
    const hudState = raceState
      ? { hud: this.raceHUD, race: raceState, save: this.saveManager.getSave() }
      : null;
    this.renderer.render(raceState, hudState, raceState ? this.effects : null);
  }
}

export default GameEngine;
