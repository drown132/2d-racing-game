// Sole LocalStorage owner: save document creation, validation/normalization,
// load pipeline, save, and reset (contracts/save-data-contract.md).

import defaultConfig from '../config/index.js';
import { TRACK_LIST } from '../tracks/TrackData.js';

export const SAVE_KEY = 'top-down-racing.save';
export const SAVE_VERSION = 1;

const DEFAULT_UPGRADE_ORDER = ['engine', 'tires', 'handling', 'brakes', 'nitro', 'boost'];
const AWARD_CATEGORIES = new Set([
  'race-completion',
  'race-lap',
  'race-win',
  'championship',
  'time-trial',
  'time-trial-best',
  'level-up',
]);
const SPEND_CATEGORIES = new Set(['purchase-vehicle', 'upgrade', 'repair']);
const VALID_MODES = new Set(['circuit', 'time-trial', 'championship']);
const VALID_DIFFICULTIES = ['easy', 'normal', 'hard'];

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function deepClone(value) {
  if (Array.isArray(value)) return value.map(deepClone);
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value)) out[key] = deepClone(value[key]);
    return out;
  }
  return value;
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

function nonNegInt(value) {
  return Number.isInteger(value) && value >= 0 ? value : 0;
}

function upgradeOrder(cfg) {
  return Array.isArray(cfg.upgrades?.order) && cfg.upgrades.order.length > 0
    ? cfg.upgrades.order
    : DEFAULT_UPGRADE_ORDER;
}

function createZeroUpgrades(cfg) {
  const out = {};
  for (const cat of upgradeOrder(cfg)) out[cat] = 0;
  return out;
}

function defaultSettings(cfg) {
  const s = cfg.settings || {};
  const validDiffs = VALID_DIFFICULTIES;
  return {
    masterVolume: Number.isFinite(s.masterVolume) ? clamp(s.masterVolume, 0, 1) : 0.8,
    musicVolume: Number.isFinite(s.musicVolume) ? clamp(s.musicVolume, 0, 1) : 0.7,
    sfxVolume: Number.isFinite(s.sfxVolume) ? clamp(s.sfxVolume, 0, 1) : 0.8,
    musicEnabled: typeof s.musicEnabled === 'boolean' ? s.musicEnabled : true,
    sfxEnabled: typeof s.sfxEnabled === 'boolean' ? s.sfxEnabled : true,
    difficulty: validDiffs.includes(s.difficulty) ? s.difficulty : 'normal',
  };
}

export function createDefaultSave(cfg = defaultConfig) {
  const starterUpgrades = createZeroUpgrades(cfg);
  return {
    version: SAVE_VERSION,
    player: { coins: 0, xp: 0, level: 1, totalRaces: 0, totalWins: 0 },
    garage: {
      ownedCars: ['starter-gt'],
      selectedCar: 'starter-gt',
      upgrades: { 'starter-gt': starterUpgrades },
      damage: { 'starter-gt': 0 },
    },
    tracks: { unlocked: ['industrial-circuit'] },
    championship: { active: null, lastCompleted: null },
    records: { bestLaps: {} },
    transactions: [],
    claimedRewards: [],
    settings: defaultSettings(cfg),
  };
}

// ---- Progression helpers (mirror ProgressionManager formulas without importing it) ----

export function xpForLevel(level, cfg = defaultConfig) {
  const base = cfg.progression.levelBaseXp;
  const step = cfg.progression.levelStepXp;
  const l = Math.max(1, Math.trunc(level));
  return base + (l - 1) * step;
}

export function cumulativeXpForLevel(level, cfg = defaultConfig) {
  const l = Math.max(1, Math.trunc(level));
  if (l <= 1) return 0;
  let total = 0;
  for (let k = 1; k < l; k += 1) total += xpForLevel(k, cfg);
  return total;
}

export function levelForXp(xp, cfg = defaultConfig) {
  const value = Number.isFinite(xp) && xp > 0 ? Math.floor(xp) : 0;
  let level = 1;
  while (value >= cumulativeXpForLevel(level + 1, cfg)) level += 1;
  return level;
}

// ---- Normalization helpers ----

function validVehicleIds(cfg) {
  return new Set(Object.keys(cfg.vehicles));
}

function validTrackDefs() {
  return TRACK_LIST;
}

function trackUnlockLevel(trackDef, cfg) {
  return cfg.progression?.trackUnlocks?.[trackDef.id] ?? trackDef.unlockLevel ?? 1;
}

function normalizeGarage(rawGarage, level, cfg) {
  const knownVehicles = validVehicleIds(cfg);
  const owned = [];
  const rawOwned = isPlainObject(rawGarage) && Array.isArray(rawGarage.ownedCars) ? rawGarage.ownedCars : [];
  for (const id of rawOwned) {
    if (typeof id === 'string' && knownVehicles.has(id) && !owned.includes(id)) owned.push(id);
  }
  if (!owned.includes('starter-gt')) owned.unshift('starter-gt');
  // Automatic level-based vehicle grants.
  for (const id of Object.keys(cfg.vehicles)) {
    const def = cfg.vehicles[id];
    if (def.unlock?.type === 'level' && level >= def.unlock.level && !owned.includes(id)) {
      owned.push(id);
    }
  }
  const selectedCar =
    isPlainObject(rawGarage) && typeof rawGarage.selectedCar === 'string' && owned.includes(rawGarage.selectedCar)
      ? rawGarage.selectedCar
      : 'starter-gt';
  const maxLevel = cfg.upgrades.maxLevel;
  const order = upgradeOrder(cfg);
  const rawUpgrades = isPlainObject(rawGarage) && isPlainObject(rawGarage.upgrades) ? rawGarage.upgrades : {};
  const upgrades = {};
  const rawDamage = isPlainObject(rawGarage) && isPlainObject(rawGarage.damage) ? rawGarage.damage : {};
  const damage = {};
  for (const id of owned) {
    const src = isPlainObject(rawUpgrades[id]) ? rawUpgrades[id] : {};
    const levels = {};
    for (const cat of order) {
      const v = src[cat];
      levels[cat] = Number.isInteger(v) ? clamp(v, 0, maxLevel) : 0;
    }
    upgrades[id] = levels;
    const d = rawDamage[id];
    damage[id] = Number.isFinite(d) ? Math.round(clamp(d, 0, 100) * 100) / 100 : 0;
  }
  return { ownedCars: owned, selectedCar, upgrades, damage };
}

function normalizeTracks(rawTracks, level, cfg) {
  const defs = validTrackDefs();
  const rawUnlocked = isPlainObject(rawTracks) && Array.isArray(rawTracks.unlocked) ? rawTracks.unlocked : [];
  const unlocked = new Set();
  const validIds = new Set(defs.map((d) => d.id));
  for (const id of rawUnlocked) {
    if (typeof id === 'string' && validIds.has(id)) unlocked.add(id);
  }
  unlocked.add('industrial-circuit');
  for (const def of defs) {
    if (level >= trackUnlockLevel(def, cfg)) unlocked.add(def.id);
  }
  // Stable track order.
  return { unlocked: defs.filter((d) => unlocked.has(d.id)).map((d) => d.id) };
}

function validCompetitorIds(cfg) {
  const ids = new Set(['player']);
  for (const rival of cfg.economy.rivals) ids.add(rival.id);
  return ids;
}

export function deriveChampionshipStandings(events, cfg = defaultConfig) {
  const rivalOrder = cfg.economy.rivals.map((r) => r.id);
  const fixedOrder = ['player', ...rivalOrder];
  const rows = new Map();
  const ensure = (id) => {
    if (!rows.has(id)) {
      const rival = cfg.economy.rivals.find((r) => r.id === id);
      rows.set(id, {
        competitorId: id,
        displayName: id === 'player' ? 'You' : rival ? rival.name : id,
        points: 0,
        positions: new Array(events.length).fill(null),
        wins: 0,
        bestFinish: null,
      });
    }
    return rows.get(id);
  };
  events.forEach((event, eventIndex) => {
    if (!event || !Array.isArray(event.classification)) return;
    for (const entry of event.classification) {
      const row = ensure(entry.competitorId);
      row.points += entry.points;
      if (eventIndex < row.positions.length) row.positions[eventIndex] = entry.position;
      if (entry.position === 1) row.wins += 1;
      if (row.bestFinish === null || entry.position < row.bestFinish) row.bestFinish = entry.position;
    }
  });
  const list = Array.from(rows.values());
  list.sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;
    if (b.wins !== a.wins) return b.wins - a.wins;
    const aBest = a.bestFinish ?? Number.MAX_SAFE_INTEGER;
    const bBest = b.bestFinish ?? Number.MAX_SAFE_INTEGER;
    if (aBest !== bBest) return aBest - bBest;
    return fixedOrder.indexOf(a.competitorId) - fixedOrder.indexOf(b.competitorId);
  });
  return list;
}

function normalizeRun(rawRun, expectedStatus, cfg) {
  if (rawRun === null || rawRun === undefined) return null;
  if (!isPlainObject(rawRun)) {
    console.warn('[SaveManager] Dropping invalid championship run (not an object).');
    return null;
  }
  if (typeof rawRun.runId !== 'string' || rawRun.runId.length < 1 || rawRun.runId.length > 80) {
    console.warn('[SaveManager] Dropping championship run with invalid runId.');
    return null;
  }
  if (rawRun.definitionId !== cfg.economy.championship.id) {
    console.warn('[SaveManager] Dropping championship run with unknown definitionId.');
    return null;
  }
  if (!VALID_DIFFICULTIES.includes(rawRun.difficulty)) {
    console.warn('[SaveManager] Dropping championship run with invalid difficulty.');
    return null;
  }
  if (rawRun.status !== expectedStatus) {
    console.warn('[SaveManager] Dropping championship run with mismatched status.');
    return null;
  }
  if (!Array.isArray(rawRun.events) || rawRun.events.length < 1 || rawRun.events.length > 3) {
    console.warn('[SaveManager] Dropping championship run with invalid events.');
    return null;
  }
  const validTracks = new Set(validTrackDefs().map((t) => t.id));
  const validCompetitors = validCompetitorIds(cfg);
  const pointsTable = cfg.economy.championship.points;
  const events = [];
  let seenUpcoming = false;
  for (let i = 0; i < rawRun.events.length; i += 1) {
    const rawEvent = rawRun.events[i];
    if (!isPlainObject(rawEvent)) {
      console.warn('[SaveManager] Dropping championship run with invalid event.');
      return null;
    }
    if (rawEvent.index !== i) {
      console.warn('[SaveManager] Dropping championship run with non-sequential event index.');
      return null;
    }
    if (!validTracks.has(rawEvent.trackId)) {
      console.warn('[SaveManager] Dropping championship run with invalid event track.');
      return null;
    }
    if (!Number.isInteger(rawEvent.laps) || rawEvent.laps < 1 || rawEvent.laps > 5) {
      console.warn('[SaveManager] Dropping championship run with invalid event laps.');
      return null;
    }
    if (rawEvent.status !== 'upcoming' && rawEvent.status !== 'completed') {
      console.warn('[SaveManager] Dropping championship run with invalid event status.');
      return null;
    }
    if (rawEvent.status === 'completed' && seenUpcoming) {
      console.warn('[SaveManager] Dropping championship run with non-contiguous completed events.');
      return null;
    }
    if (rawEvent.status === 'upcoming') {
      seenUpcoming = true;
      events.push({ index: i, trackId: rawEvent.trackId, laps: rawEvent.laps, status: 'upcoming', classification: null });
      continue;
    }
    const rawClass = rawEvent.classification;
    if (!Array.isArray(rawClass) || rawClass.length < 1 || rawClass.length > 6) {
      console.warn('[SaveManager] Dropping championship run with invalid classification.');
      return null;
    }
    const seenCompetitors = new Set();
    const entries = [];
    for (const rawEntry of rawClass) {
      if (!isPlainObject(rawEntry)) return null;
      if (!validCompetitors.has(rawEntry.competitorId)) {
        console.warn('[SaveManager] Dropping championship run with unknown competitor.');
        return null;
      }
      if (seenCompetitors.has(rawEntry.competitorId)) {
        console.warn('[SaveManager] Dropping championship run with duplicate competitor.');
        return null;
      }
      seenCompetitors.add(rawEntry.competitorId);
      if (!Number.isInteger(rawEntry.position) || rawEntry.position < 1 || rawEntry.position > rawClass.length) {
        console.warn('[SaveManager] Dropping championship run with invalid classification position.');
        return null;
      }
      const totalTimeMs =
        rawEntry.totalTimeMs === null || rawEntry.totalTimeMs === undefined
          ? null
          : Number.isInteger(rawEntry.totalTimeMs) && rawEntry.totalTimeMs >= 1
            ? rawEntry.totalTimeMs
            : undefined;
      if (totalTimeMs === undefined) {
        console.warn('[SaveManager] Dropping championship run with invalid classification totalTimeMs.');
        return null;
      }
      const points = pointsTable[rawEntry.position - 1] ?? 0;
      entries.push({
        competitorId: rawEntry.competitorId,
        position: rawEntry.position,
        points,
        totalTimeMs,
      });
    }
    if (!seenCompetitors.has('player')) {
      console.warn('[SaveManager] Dropping championship run classification without player.');
      return null;
    }
    const positions = entries.map((e) => e.position).sort((a, b) => a - b);
    for (let p = 0; p < positions.length; p += 1) {
      if (positions[p] !== p + 1) {
        console.warn('[SaveManager] Dropping championship run classification with position gap.');
        return null;
      }
    }
    entries.sort((a, b) => a.position - b.position);
    events.push({ index: i, trackId: rawEvent.trackId, laps: rawEvent.laps, status: 'completed', classification: entries });
  }

  const completedCount = events.filter((e) => e.status === 'completed').length;
  const startedAt = nonNegInt(rawRun.startedAt);

  if (expectedStatus === 'active') {
    if (completedCount >= events.length) {
      console.warn('[SaveManager] Dropping active championship run with all events completed.');
      return null;
    }
    if (rawRun.completedAt !== null && rawRun.completedAt !== undefined) return null;
    if (rawRun.finalPosition !== null && rawRun.finalPosition !== undefined) return null;
    if (rawRun.rewards !== null && rawRun.rewards !== undefined) return null;
    return {
      runId: rawRun.runId,
      definitionId: cfg.economy.championship.id,
      difficulty: rawRun.difficulty,
      status: 'active',
      events,
      currentEventIndex: completedCount,
      startedAt,
      completedAt: null,
      finalPosition: null,
      rewards: null,
    };
  }

  // Completed run
  if (completedCount !== events.length) {
    console.warn('[SaveManager] Dropping completed championship run with upcoming events.');
    return null;
  }
  if (!Number.isInteger(rawRun.completedAt) || rawRun.completedAt < 0) {
    console.warn('[SaveManager] Dropping completed championship run with invalid completedAt.');
    return null;
  }
  const standings = deriveChampionshipStandings(events, cfg);
  const playerIndex = standings.findIndex((row) => row.competitorId === 'player');
  const finalPosition = playerIndex >= 0 ? playerIndex + 1 : null;
  if (finalPosition === null || finalPosition < 1 || finalPosition > 6) {
    console.warn('[SaveManager] Dropping completed championship run without valid final position.');
    return null;
  }
  const coinRewards = cfg.economy.championship.coinRewards;
  const xpRewards = cfg.economy.championship.xpRewards;
  const rewards = {
    coins: coinRewards[finalPosition - 1] ?? 0,
    xp: xpRewards[finalPosition - 1] ?? 0,
    refIds: [`championship:${rawRun.runId}:final`, `championship:${rawRun.runId}:final:xp`],
  };
  return {
    runId: rawRun.runId,
    definitionId: cfg.economy.championship.id,
    difficulty: rawRun.difficulty,
    status: 'completed',
    events,
    currentEventIndex: events.length,
    startedAt,
    completedAt: rawRun.completedAt,
    finalPosition,
    rewards,
  };
}

function normalizeChampionship(rawChamp, cfg) {
  const state = { active: null, lastCompleted: null };
  if (!isPlainObject(rawChamp)) return state;
  const rawActive = rawChamp.active;
  const rawLast = rawChamp.lastCompleted;
  const activeNonNull = rawActive !== null && rawActive !== undefined;
  const lastNonNull = rawLast !== null && rawLast !== undefined;
  if (activeNonNull && lastNonNull) {
    console.warn('[SaveManager] Dropping championship state with both active and lastCompleted set.');
    return state;
  }
  if (activeNonNull) state.active = normalizeRun(rawActive, 'active', cfg);
  if (lastNonNull) state.lastCompleted = normalizeRun(rawLast, 'completed', cfg);
  return state;
}

function normalizeRecords(rawRecords, cfg) {
  const out = { bestLaps: {} };
  if (!isPlainObject(rawRecords) || !isPlainObject(rawRecords.bestLaps)) return out;
  const validTracks = new Set(validTrackDefs().map((t) => t.id));
  const validVehicles = validVehicleIds(cfg);
  for (const trackId of Object.keys(rawRecords.bestLaps)) {
    if (!validTracks.has(trackId)) continue;
    const rec = rawRecords.bestLaps[trackId];
    if (!isPlainObject(rec)) continue;
    if (!Number.isInteger(rec.timeMs) || rec.timeMs < 1) continue;
    if (typeof rec.vehicleId !== 'string' || !validVehicles.has(rec.vehicleId)) continue;
    if (!VALID_MODES.has(rec.mode)) continue;
    if (!Number.isInteger(rec.achievedAt) || rec.achievedAt < 0) continue;
    out.bestLaps[trackId] = {
      timeMs: rec.timeMs,
      vehicleId: rec.vehicleId,
      mode: rec.mode,
      achievedAt: rec.achievedAt,
    };
  }
  return out;
}

function normalizeTransactions(rawTransactions, cfg) {
  if (!Array.isArray(rawTransactions)) return [];
  const valid = [];
  for (const tx of rawTransactions) {
    if (!isPlainObject(tx)) continue;
    if (typeof tx.id !== 'string' || tx.id.length < 1) continue;
    if (tx.type !== 'award' && tx.type !== 'spend') continue;
    if (!Number.isInteger(tx.amount) || tx.amount < 1) continue;
    if (typeof tx.refId !== 'string' || tx.refId.length < 1) continue;
    if (!Number.isInteger(tx.balanceAfter) || tx.balanceAfter < 0) continue;
    if (!Number.isInteger(tx.timestamp) || tx.timestamp < 0) continue;
    if (tx.type === 'award' && !AWARD_CATEGORIES.has(tx.category)) continue;
    if (tx.type === 'spend' && !SPEND_CATEGORIES.has(tx.category)) continue;
    valid.push({
      id: tx.id,
      type: tx.type,
      amount: tx.amount,
      category: tx.category,
      refId: tx.refId,
      balanceAfter: tx.balanceAfter,
      timestamp: tx.timestamp,
    });
  }
  const limit = cfg.economy.transaction?.maxEntries ?? 200;
  return valid.length > limit ? valid.slice(valid.length - limit) : valid;
}

function normalizeClaimedRewards(rawClaimed) {
  if (!Array.isArray(rawClaimed)) return [];
  const seen = new Set();
  const out = [];
  for (const item of rawClaimed) {
    if (typeof item !== 'string' || item.length === 0) continue;
    if (seen.has(item)) continue;
    seen.add(item);
    out.push(item);
  }
  return out;
}

function normalizeSettings(rawSettings, cfg) {
  const defaults = defaultSettings(cfg);
  if (!isPlainObject(rawSettings)) return defaults;
  const volume = (value, fallback) => (Number.isFinite(value) ? clamp(value, 0, 1) : fallback);
  const bool = (value, fallback) => (typeof value === 'boolean' ? value : fallback);
  return {
    masterVolume: volume(rawSettings.masterVolume, defaults.masterVolume),
    musicVolume: volume(rawSettings.musicVolume, defaults.musicVolume),
    sfxVolume: volume(rawSettings.sfxVolume, defaults.sfxVolume),
    musicEnabled: bool(rawSettings.musicEnabled, defaults.musicEnabled),
    sfxEnabled: bool(rawSettings.sfxEnabled, defaults.sfxEnabled),
    difficulty: VALID_DIFFICULTIES.includes(rawSettings.difficulty) ? rawSettings.difficulty : defaults.difficulty,
  };
}

export function normalizeSaveData(raw, cfg = defaultConfig) {
  if (!isPlainObject(raw)) return createDefaultSave(cfg);
  const rawPlayer = isPlainObject(raw.player) ? raw.player : {};
  const xp = nonNegInt(rawPlayer.xp);
  const level = levelForXp(xp, cfg);
  const totalRaces = nonNegInt(rawPlayer.totalRaces);
  const totalWins = Math.min(nonNegInt(rawPlayer.totalWins), totalRaces);
  const player = {
    coins: nonNegInt(rawPlayer.coins),
    xp,
    level,
    totalRaces,
    totalWins,
  };
  const garage = normalizeGarage(raw.garage, level, cfg);
  const tracks = normalizeTracks(raw.tracks, level, cfg);
  const championship = normalizeChampionship(raw.championship, cfg);
  const records = normalizeRecords(raw.records, cfg);
  const transactions = normalizeTransactions(raw.transactions, cfg);
  const claimedRewards = normalizeClaimedRewards(raw.claimedRewards);
  const settings = normalizeSettings(raw.settings, cfg);
  return {
    version: SAVE_VERSION,
    player,
    garage,
    tracks,
    championship,
    records,
    transactions,
    claimedRewards,
    settings,
  };
}

function resolveDefaultStorage() {
  try {
    if (typeof globalThis !== 'undefined' && 'localStorage' in globalThis) {
      return globalThis.localStorage || null;
    }
  } catch {
    return null;
  }
  return null;
}

export class SaveManager {
  constructor({ storage, clock, config: cfg = defaultConfig, eventBus = null, migrations = {} } = {}) {
    this.config = cfg;
    this.storage = storage !== undefined ? storage : resolveDefaultStorage();
    this.clock = typeof clock === 'function' ? clock : () => Date.now();
    this.eventBus = eventBus;
    this.migrations = migrations || {};
    this.data = createDefaultSave(cfg);
    this.loaded = false;
    this._storageReadFailed = false;
  }

  _warn(message, error) {
    if (error) console.warn(`[SaveManager] ${message}`, error);
    else console.warn(`[SaveManager] ${message}`);
  }

  load() {
    let rawString = null;
    let readFailed = false;
    try {
      if (this.storage && typeof this.storage.getItem === 'function') {
        rawString = this.storage.getItem(SAVE_KEY);
      } else {
        readFailed = true;
      }
    } catch (error) {
      readFailed = true;
      this._warn('Storage read failed; using an in-memory fresh save.', error);
    }
    // Storage that cannot be read is treated as unavailable for the rest of
    // the session: later saves report failure instead of silently trusting it.
    this._storageReadFailed = readFailed;

    if (readFailed || rawString === null || rawString === undefined || rawString === '') {
      this.data = createDefaultSave(this.config);
      this.loaded = true;
      return deepClone(this.data);
    }

    let parsed;
    try {
      parsed = JSON.parse(rawString);
    } catch (error) {
      this._warn('Stored save is not valid JSON; starting from a fresh profile.', error);
      this.data = createDefaultSave(this.config);
      this.loaded = true;
      return deepClone(this.data);
    }

    if (!isPlainObject(parsed)) {
      this._warn('Stored save is not an object; starting from a fresh profile.');
      this.data = createDefaultSave(this.config);
      this.loaded = true;
      return deepClone(this.data);
    }

    let candidate = parsed;
    if (parsed.version !== SAVE_VERSION) {
      if (Number.isInteger(parsed.version) && parsed.version < SAVE_VERSION && typeof this.migrations[parsed.version] === 'function') {
        try {
          let version = parsed.version;
          let data = parsed;
          while (version < SAVE_VERSION) {
            const migrate = this.migrations[version];
            if (typeof migrate !== 'function') throw new Error(`Missing migration from version ${version}`);
            data = migrate(deepClone(data));
            version += 1;
          }
          candidate = data;
        } catch (error) {
          this._warn('Save migration failed; starting from a fresh profile.', error);
          this.data = createDefaultSave(this.config);
          this.loaded = true;
          return deepClone(this.data);
        }
      } else {
        this._warn(`Unsupported or missing save version (${String(parsed.version)}); starting from a fresh profile.`);
        this.data = createDefaultSave(this.config);
        this.loaded = true;
        return deepClone(this.data);
      }
    }

    this.data = normalizeSaveData(candidate, this.config);
    this.loaded = true;
    return deepClone(this.data);
  }

  save() {
    try {
      if (this._storageReadFailed) {
        throw new Error('Storage is unavailable');
      }
      if (!this.storage || typeof this.storage.setItem !== 'function') {
        throw new Error('Storage is unavailable');
      }
      const payload = JSON.stringify(this.data);
      this.storage.setItem(SAVE_KEY, payload);
      return { ok: true };
    } catch (error) {
      this.eventBus?.emit('save:failed', { error });
      return { ok: false, error };
    }
  }

  resetProgress() {
    this.data = createDefaultSave(this.config);
    const result = this.save();
    this.eventBus?.emit('save:reset', { save: deepClone(this.data) });
    return result;
  }

  getSave() {
    return this.data;
  }

  getSnapshot() {
    return deepClone(this.data);
  }

  getNow() {
    return this.clock();
  }
}

export default SaveManager;
