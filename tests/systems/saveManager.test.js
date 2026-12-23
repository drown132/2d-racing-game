import { describe, it, expect, vi, afterEach } from 'vitest';
import { EventBus } from '../../src/core/EventBus.js';
import {
  SaveManager,
  SAVE_KEY,
  createDefaultSave,
  normalizeSaveData,
} from '../../src/systems/SaveManager.js';
import config from '../../src/config/index.js';
import { MemoryStorage } from '../helpers/testContext.js';

function makeCompletedRun(overrides = {}) {
  return {
    runId: 'champ-test-1',
    definitionId: 'nova-championship',
    difficulty: 'normal',
    status: 'completed',
    events: [
      {
        index: 0,
        trackId: 'industrial-circuit',
        laps: 5,
        status: 'completed',
        classification: [
          { competitorId: 'player', position: 1, points: 10, totalTimeMs: 300000 },
          { competitorId: 'rival-voss', position: 2, points: 8, totalTimeMs: 301000 },
          { competitorId: 'rival-reyes', position: 3, points: 6, totalTimeMs: 302000 },
          { competitorId: 'rival-park', position: 4, points: 5, totalTimeMs: 303000 },
          { competitorId: 'rival-stone', position: 5, points: 4, totalTimeMs: null },
          { competitorId: 'rival-turner', position: 6, points: 3, totalTimeMs: null },
        ],
      },
      {
        index: 1,
        trackId: 'city-circuit',
        laps: 5,
        status: 'completed',
        classification: [
          { competitorId: 'rival-voss', position: 1, points: 10, totalTimeMs: 310000 },
          { competitorId: 'player', position: 2, points: 8, totalTimeMs: 311000 },
          { competitorId: 'rival-reyes', position: 3, points: 6, totalTimeMs: 312000 },
          { competitorId: 'rival-park', position: 4, points: 5, totalTimeMs: 313000 },
          { competitorId: 'rival-stone', position: 5, points: 4, totalTimeMs: null },
          { competitorId: 'rival-turner', position: 6, points: 3, totalTimeMs: null },
        ],
      },
      {
        index: 2,
        trackId: 'desert-speedway',
        laps: 5,
        status: 'completed',
        classification: [
          { competitorId: 'player', position: 1, points: 10, totalTimeMs: 320000 },
          { competitorId: 'rival-voss', position: 2, points: 8, totalTimeMs: 321000 },
          { competitorId: 'rival-reyes', position: 3, points: 6, totalTimeMs: 322000 },
          { competitorId: 'rival-park', position: 4, points: 5, totalTimeMs: 323000 },
          { competitorId: 'rival-stone', position: 5, points: 4, totalTimeMs: null },
          { competitorId: 'rival-turner', position: 6, points: 3, totalTimeMs: null },
        ],
      },
    ],
    currentEventIndex: 3,
    startedAt: 1000,
    completedAt: 5000,
    finalPosition: 1,
    rewards: {
      coins: 500,
      xp: 150,
      refIds: ['championship:champ-test-1:final', 'championship:champ-test-1:final:xp'],
    },
    ...overrides,
  };
}

function makeActiveRun() {
  return {
    runId: 'champ-active-1',
    definitionId: 'nova-championship',
    difficulty: 'normal',
    status: 'active',
    events: [
      {
        index: 0,
        trackId: 'industrial-circuit',
        laps: 5,
        status: 'completed',
        classification: [
          { competitorId: 'player', position: 1, points: 10, totalTimeMs: 300000 },
          { competitorId: 'rival-voss', position: 2, points: 8, totalTimeMs: 301000 },
        ],
      },
      { index: 1, trackId: 'city-circuit', laps: 5, status: 'upcoming', classification: null },
      { index: 2, trackId: 'desert-speedway', laps: 5, status: 'upcoming', classification: null },
    ],
    currentEventIndex: 1,
    startedAt: 1000,
    completedAt: null,
    finalPosition: null,
    rewards: null,
  };
}

let warnSpy;
afterEach(() => {
  if (warnSpy) warnSpy.mockRestore();
  warnSpy = null;
});

function silenceWarn() {
  warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
}

describe('SaveManager defaults and core', () => {
  it('produces the fresh default save with all six upgrade keys', () => {
    const save = createDefaultSave(config);
    expect(save).toEqual({
      version: 1,
      player: { coins: 0, xp: 0, level: 1, totalRaces: 0, totalWins: 0 },
      garage: {
        ownedCars: ['starter-gt'],
        selectedCar: 'starter-gt',
        upgrades: {
          'starter-gt': { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 },
        },
        damage: { 'starter-gt': 0 },
      },
      tracks: { unlocked: ['industrial-circuit'] },
      championship: { active: null, lastCompleted: null },
      records: { bestLaps: {} },
      transactions: [],
      claimedRewards: [],
      settings: {
        masterVolume: 0.8,
        musicVolume: 0.7,
        sfxVolume: 0.8,
        musicEnabled: true,
        sfxEnabled: true,
        difficulty: 'normal',
      },
    });
  });

  it('loads fresh defaults when storage is empty and saves JSON under top-down-racing.save', () => {
    const storage = new MemoryStorage();
    const manager = new SaveManager({ storage });
    const loaded = manager.load();
    expect(loaded.version).toBe(1);
    expect(manager.getSave().player.coins).toBe(0);
    manager.getSave().player.coins = 77;
    const result = manager.save();
    expect(result).toEqual({ ok: true });
    expect(JSON.parse(storage.getItem(SAVE_KEY)).player.coins).toBe(77);
  });

  it('getSnapshot is a deep copy isolated from live state', () => {
    const manager = new SaveManager({ storage: new MemoryStorage() });
    manager.load();
    const snap = manager.getSnapshot();
    snap.player.coins = 999;
    snap.garage.upgrades['starter-gt'].engine = 4;
    snap.tracks.unlocked.push('night-circuit');
    expect(manager.getSave().player.coins).toBe(0);
    expect(manager.getSave().garage.upgrades['starter-gt'].engine).toBe(0);
    expect(manager.getSave().tracks.unlocked).toEqual(['industrial-circuit']);
  });

  it('reloads a stored normalized save via injected storage', () => {
    const storage = new MemoryStorage();
    const first = new SaveManager({ storage });
    first.load();
    first.getSave().player.coins = 450;
    first.getSave().player.xp = 100;
    first.getSave().player.level = 2;
    first.getSave().garage.selectedCar = 'starter-gt';
    first.save();

    const second = new SaveManager({ storage });
    const loaded = second.load();
    expect(loaded.player.coins).toBe(450);
    expect(loaded.player.level).toBe(2);
    expect(loaded.tracks.unlocked).toContain('city-circuit');
  });
});

describe('SaveManager load pipeline and recovery', () => {
  it.each([
    ['invalid JSON', '{not json'],
    ['empty string', ''],
    ['JSON array', '[1,2,3]'],
    ['JSON number', '42'],
    ['JSON null', 'null'],
    ['JSON string', '"hello"'],
  ])('falls back to fresh defaults on %s', (_label, raw) => {
    silenceWarn();
    const storage = new MemoryStorage({ [SAVE_KEY]: raw });
    const manager = new SaveManager({ storage });
    const loaded = manager.load();
    expect(loaded).toEqual(createDefaultSave(config));
  });

  it.each([
    ['missing version', { player: { coins: 50 } }],
    ['newer version', { version: 2, player: { coins: 50 } }],
    ['zero version', { version: 0, player: { coins: 50 } }],
    ['string version', { version: '1', player: { coins: 50 } }],
  ])('version guard replaces %s with fresh defaults', (_label, obj) => {
    silenceWarn();
    const storage = new MemoryStorage({ [SAVE_KEY]: JSON.stringify(obj) });
    const manager = new SaveManager({ storage });
    const loaded = manager.load();
    expect(loaded).toEqual(createDefaultSave(config));
    expect(loaded.player.coins).toBe(0);
  });

  it('survives storage read errors and returns save failures safely', () => {
    silenceWarn();
    const storage = new MemoryStorage();
    storage.failReads = true;
    storage.failWrites = true;
    const eventBus = new EventBus();
    const failed = [];
    eventBus.on('save:failed', (p) => failed.push(p));
    const manager = new SaveManager({ storage, eventBus });
    const loaded = manager.load();
    expect(loaded).toEqual(createDefaultSave(config));
    manager.getSave().player.coins = 12;
    const result = manager.save();
    expect(result.ok).toBe(false);
    expect(result.error).toBeInstanceOf(Error);
    expect(failed).toHaveLength(1);
    // In-memory state stays usable for the session.
    expect(manager.getSave().player.coins).toBe(12);
  });

  it('keeps failing saves after a read failure even if writes would succeed', () => {
    silenceWarn();
    const storage = new MemoryStorage();
    storage.failReads = true;
    const eventBus = new EventBus();
    const failed = [];
    eventBus.on('save:failed', (p) => failed.push(p));
    const manager = new SaveManager({ storage, eventBus });
    expect(manager.load()).toEqual(createDefaultSave(config));
    manager.getSave().player.coins = 25;
    const result = manager.save();
    expect(result.ok).toBe(false);
    expect(result.error).toBeInstanceOf(Error);
    expect(failed).toHaveLength(1);
    storage.failReads = false;
    expect(storage.getItem(SAVE_KEY)).toBeNull();
    expect(storage.setCalls).toBe(0);
    expect(manager.getSave().player.coins).toBe(25);
  });

  it('handles missing storage without throwing', () => {
    silenceWarn();
    const eventBus = new EventBus();
    let failures = 0;
    eventBus.on('save:failed', () => {
      failures += 1;
    });
    const manager = new SaveManager({ storage: null, eventBus });
    expect(() => manager.load()).not.toThrow();
    const result = manager.save();
    expect(result.ok).toBe(false);
    expect(failures).toBe(1);
  });

  it('normalizes player fields and recomputes level/derived unlocks', () => {
    silenceWarn();
    const raw = {
      version: 1,
      player: { coins: -5, xp: 350, level: 1, totalRaces: 2, totalWins: 10 },
      garage: {
        ownedCars: ['drifter', 'bogus', 'drifter', 'starter-gt', 42],
        selectedCar: 'bogus',
        upgrades: {
          'starter-gt': { engine: 9, tires: -2, nitro: 'x', boost: 2.7 },
          drifter: { engine: 2 },
          phantom: { engine: 4 },
        },
        damage: {
          'starter-gt': 150,
          drifter: 12.3456,
          phantom: 50,
        },
      },
      tracks: {
        unlocked: ['night-circuit', 'bogus', 'industrial-circuit', 'night-circuit'],
      },
      championship: { active: null, lastCompleted: null },
      records: { bestLaps: {} },
      transactions: [],
      claimedRewards: ['a', 'a', '', 5, 'b'],
      settings: {
        masterVolume: 5,
        musicVolume: -1,
        sfxVolume: 'loud',
        musicEnabled: 'yes',
        sfxEnabled: false,
        difficulty: 'insane',
      },
      unknownRootKey: true,
    };
    const save = normalizeSaveData(raw, config);
    expect(save.player.coins).toBe(0);
    expect(save.player.xp).toBe(350);
    expect(save.player.level).toBe(3); // 350 XP => level 3
    expect(save.player.totalRaces).toBe(2);
    expect(save.player.totalWins).toBe(2);
    expect(save.garage.ownedCars).toEqual(['drifter', 'starter-gt', 'titan']);
    expect(save.garage.selectedCar).toBe('starter-gt');
    expect(Object.keys(save.garage.upgrades).sort()).toEqual(['drifter', 'starter-gt', 'titan']);
    expect(save.garage.upgrades['starter-gt']).toEqual({
      engine: 4,
      tires: 0,
      handling: 0,
      brakes: 0,
      nitro: 0,
      boost: 0,
    });
    expect(save.garage.upgrades.drifter.engine).toBe(2);
    expect(save.garage.upgrades.drifter.boost).toBe(0);
    expect(save.garage.upgrades.titan).toEqual({
      engine: 0,
      tires: 0,
      handling: 0,
      brakes: 0,
      nitro: 0,
      boost: 0,
    });
    expect(save.garage.upgrades.phantom).toBeUndefined();
    expect(save.garage.damage).toEqual({ 'starter-gt': 100, drifter: 12.35, titan: 0 });
    expect(save.tracks.unlocked).toEqual([
      'industrial-circuit',
      'city-circuit',
      'night-circuit',
    ]);
    expect(save.claimedRewards).toEqual(['a', 'b']);
    expect(save.settings).toEqual({
      masterVolume: 1,
      musicVolume: 0,
      sfxVolume: 0.8,
      musicEnabled: true,
      sfxEnabled: false,
      difficulty: 'normal',
    });
    expect(save.unknownRootKey).toBeUndefined();
    expect(Object.keys(save).sort()).toEqual([
      'championship',
      'claimedRewards',
      'garage',
      'player',
      'records',
      'settings',
      'tracks',
      'transactions',
      'version',
    ]);
  });

  it('normalizes records, transactions, and claimedRewards', () => {
    silenceWarn();
    const validTx = (i, overrides = {}) => ({
      id: `tx-${i}`,
      type: 'award',
      amount: 5,
      category: 'race-completion',
      refId: `ref-${i}`,
      balanceAfter: 10,
      timestamp: 1000 + i,
      ...overrides,
    });
    const txs = [
      validTx(1),
      { ...validTx(2), id: '' },
      { ...validTx(3), type: 'spend', category: 'race-completion' }, // category incompatible with spend
      { ...validTx(4), category: 'upgrade' }, // award with spend category
      { ...validTx(5), amount: 0 },
      { ...validTx(6), amount: -3 },
      { ...validTx(7), balanceAfter: -1 },
      { ...validTx(8), timestamp: -1 },
      { ...validTx(9), category: 'purchase-vehicle' },
      ...Array.from({ length: 205 }, (_, i) => validTx(100 + i)),
    ];
    const raw = {
      version: 1,
      records: {
        bestLaps: {
          'industrial-circuit': { timeMs: 61234, vehicleId: 'starter-gt', mode: 'time-trial', achievedAt: 500 },
          'city-circuit': { timeMs: 0, vehicleId: 'starter-gt', mode: 'circuit', achievedAt: 500 },
          'desert-speedway': { timeMs: 50000, vehicleId: 'nope', mode: 'circuit', achievedAt: 500 },
          'night-circuit': { timeMs: 50000, vehicleId: 'drifter', mode: 'bogus', achievedAt: 500 },
          'technical-raceway': { timeMs: 50000, vehicleId: 'drifter', mode: 'championship', achievedAt: -2 },
          'bogus-track': { timeMs: 40000, vehicleId: 'drifter', mode: 'circuit', achievedAt: 5 },
          'desert-speedway': null,
        },
      },
      transactions: txs,
      claimedRewards: ['x', 5, 'x', '', null, 'y'],
    };
    const save = normalizeSaveData(raw, config);
    expect(save.records.bestLaps).toEqual({
      'industrial-circuit': { timeMs: 61234, vehicleId: 'starter-gt', mode: 'time-trial', achievedAt: 500 },
    });
    expect(save.transactions).toHaveLength(200);
    expect(save.transactions[0].id).toBe('tx-105');
    expect(save.transactions[199].id).toBe('tx-304');
    expect(save.transactions.every((t) => t.category === 'race-completion' && t.type === 'award')).toBe(true);
    expect(save.claimedRewards).toEqual(['x', 'y']);
  });

  it('accepts a completed championship run and recomputes standings-derived fields', () => {
    silenceWarn();
    const run = makeCompletedRun();
    // Corrupt points and rewards; normalization recomputes from positions/config.
    run.events[0].classification[0].points = 999;
    run.rewards = { coins: 1, xp: 1, refIds: ['wrong'] };
    run.finalPosition = null;
    const save = normalizeSaveData(
      { version: 1, championship: { active: null, lastCompleted: run } },
      config,
    );
    const last = save.championship.lastCompleted;
    expect(last).not.toBeNull();
    expect(last.finalPosition).toBe(1);
    // Player: 10 + 8 + 10 = 28; Voss: 8 + 10 + 8 = 26.
    expect(last.events[0].classification[0].points).toBe(10);
    expect(last.rewards).toEqual({
      coins: 500,
      xp: 150,
      refIds: ['championship:champ-test-1:final', 'championship:champ-test-1:final:xp'],
    });
    expect(last.currentEventIndex).toBe(3);
    expect(save.championship.active).toBeNull();
  });

  it('derives second-place championship rewards from standings', () => {
    silenceWarn();
    const run = makeCompletedRun();
    // Swap so Voss scores more points overall.
    run.events[0].classification[0].position = 2;
    run.events[0].classification[1].position = 1;
    run.events[2].classification[0].position = 2;
    run.events[2].classification[1].position = 1;
    const save = normalizeSaveData({ version: 1, championship: { lastCompleted: run } }, config);
    const last = save.championship.lastCompleted;
    expect(last.finalPosition).toBe(2);
    expect(last.rewards.coins).toBe(300);
    expect(last.rewards.xp).toBe(100);
    // Points recomputed from position table, ordered by position.
    expect(last.events[0].classification.map((e) => [e.competitorId, e.points])).toEqual([
      ['rival-voss', 10],
      ['player', 8],
      ['rival-reyes', 6],
      ['rival-park', 5],
      ['rival-stone', 4],
      ['rival-turner', 3],
    ]);
  });

  it('accepts a valid active championship run', () => {
    silenceWarn();
    const run = makeActiveRun();
    run.currentEventIndex = 99; // recomputed to completed count
    const save = normalizeSaveData({ version: 1, championship: { active: run } }, config);
    expect(save.championship.active).not.toBeNull();
    expect(save.championship.active.currentEventIndex).toBe(1);
    expect(save.championship.active.events[1].status).toBe('upcoming');
    expect(save.championship.active.events[1].classification).toBeNull();
  });

  it('drops invalid championship states rather than trusting them', () => {
    silenceWarn();
    // Both non-null -> both dropped.
    let save = normalizeSaveData(
      { version: 1, championship: { active: makeActiveRun(), lastCompleted: makeCompletedRun() } },
      config,
    );
    expect(save.championship).toEqual({ active: null, lastCompleted: null });

    // Active with all events completed -> dropped.
    const allDone = makeActiveRun();
    allDone.events[1] = {
      index: 1,
      trackId: 'city-circuit',
      laps: 5,
      status: 'completed',
      classification: [{ competitorId: 'player', position: 1, points: 10, totalTimeMs: 1000 }],
    };
    allDone.events[2] = {
      index: 2,
      trackId: 'desert-speedway',
      laps: 5,
      status: 'completed',
      classification: [{ competitorId: 'player', position: 1, points: 10, totalTimeMs: 1000 }],
    };
    save = normalizeSaveData({ version: 1, championship: { active: allDone } }, config);
    expect(save.championship.active).toBeNull();

    // Completed with an upcoming event -> dropped.
    const partialCompleted = makeCompletedRun();
    partialCompleted.events[2] = {
      index: 2,
      trackId: 'desert-speedway',
      laps: 5,
      status: 'upcoming',
      classification: null,
    };
    save = normalizeSaveData({ version: 1, championship: { lastCompleted: partialCompleted } }, config);
    expect(save.championship.lastCompleted).toBeNull();

    // Completed with gap in positions -> dropped.
    const gap = makeCompletedRun();
    gap.events[0].classification[5].position = 7;
    save = normalizeSaveData({ version: 1, championship: { lastCompleted: gap } }, config);
    expect(save.championship.lastCompleted).toBeNull();

    // Classification missing player -> dropped.
    const noPlayer = makeCompletedRun();
    noPlayer.events[0].classification[0].competitorId = 'rival-turner';
    save = normalizeSaveData({ version: 1, championship: { lastCompleted: noPlayer } }, config);
    expect(save.championship.lastCompleted).toBeNull();

    // Non-contiguous statuses (completed, upcoming, completed) -> dropped.
    const badOrder = makeActiveRun();
    badOrder.events[2] = {
      index: 2,
      trackId: 'desert-speedway',
      laps: 5,
      status: 'completed',
      classification: [
        { competitorId: 'player', position: 1, points: 10, totalTimeMs: 300000 },
        { competitorId: 'rival-voss', position: 2, points: 8, totalTimeMs: 301000 },
      ],
    };
    save = normalizeSaveData({ version: 1, championship: { active: badOrder } }, config);
    expect(save.championship.active).toBeNull();

    // Wrong status for slot -> dropped.
    save = normalizeSaveData(
      { version: 1, championship: { active: makeCompletedRun() } },
      config,
    );
    expect(save.championship.active).toBeNull();
  });

  it('resets progress to a fresh save and emits save:reset', () => {
    const storage = new MemoryStorage();
    const eventBus = new EventBus();
    const resets = [];
    eventBus.on('save:reset', (p) => resets.push(p));
    const manager = new SaveManager({ storage, eventBus });
    manager.load();
    manager.getSave().player.coins = 500;
    manager.getSave().claimedRewards.push('race:x:win');
    manager.getSave().garage.ownedCars.push('drifter');
    manager.save();

    const result = manager.resetProgress();
    expect(result.ok).toBe(true);
    expect(resets).toHaveLength(1);
    expect(resets[0].save.player.coins).toBe(0);
    expect(manager.getSave()).toEqual(createDefaultSave(config));
    expect(JSON.parse(storage.getItem(SAVE_KEY))).toEqual(createDefaultSave(config));
  });
});

describe('SaveManager recovery rows (data-model §6.1)', () => {
  it('recovers missing or non-object root payloads into fresh defaults', () => {
    silenceWarn();
    for (const raw of [null, undefined, [], 'text', 42, true]) {
      expect(normalizeSaveData(raw, config)).toEqual(createDefaultSave(config));
    }
    // A valid version with every section missing is equivalent to a fresh profile.
    expect(normalizeSaveData({ version: 1 }, config)).toEqual(createDefaultSave(config));
  });

  it('drops fractional and negative player counters, clamps wins, and recomputes level', () => {
    silenceWarn();
    let save = normalizeSaveData(
      { version: 1, player: { coins: 10.5, xp: 100.9, level: 9, totalRaces: 4.2, totalWins: 3.9 } },
      config,
    );
    expect(save.player).toEqual({ coins: 0, xp: 0, level: 1, totalRaces: 0, totalWins: 0 });
    save = normalizeSaveData(
      { version: 1, player: { coins: 250, xp: -50, level: 9, totalRaces: 5, totalWins: 9 } },
      config,
    );
    expect(save.player).toEqual({ coins: 250, xp: 0, level: 1, totalRaces: 5, totalWins: 5 });
    save = normalizeSaveData(
      { version: 1, player: { coins: 0, xp: 100, level: 1, totalRaces: 1, totalWins: 1 } },
      config,
    );
    expect(save.player.level).toBe(2);
  });

  it('normalizes partial garage data, fills missing owned vehicles, and clamps upgrade/damage values', () => {
    silenceWarn();
    const save = normalizeSaveData(
      {
        version: 1,
        player: { xp: 450 }, // Level 4
        garage: {
          ownedCars: ['drifter', 'starter-gt', 'drifter'],
          selectedCar: 'drifter',
          upgrades: {
            drifter: { engine: 4.9, tires: 3, handling: -2, brakes: 1, nitro: 5, boost: 4 },
            phantom: { engine: 4 },
          },
          damage: { drifter: 'bad', 'starter-gt': 55, phantom: 40 },
        },
      },
      config,
    );
    expect(save.player.level).toBe(4);
    expect(save.garage.ownedCars).toEqual(['drifter', 'starter-gt', 'titan']);
    expect(save.garage.selectedCar).toBe('drifter');
    expect(save.garage.upgrades.drifter).toEqual({
      engine: 0,
      tires: 3,
      handling: 0,
      brakes: 1,
      nitro: 4,
      boost: 4,
    });
    expect(save.garage.upgrades['starter-gt']).toEqual({
      engine: 0,
      tires: 0,
      handling: 0,
      brakes: 0,
      nitro: 0,
      boost: 0,
    });
    expect(save.garage.upgrades.titan).toEqual({
      engine: 0,
      tires: 0,
      handling: 0,
      brakes: 0,
      nitro: 0,
      boost: 0,
    });
    expect(save.garage.upgrades.phantom).toBeUndefined();
    expect(save.garage.damage).toEqual({ drifter: 0, 'starter-gt': 55, titan: 0 });
    // Missing garage entirely falls back to the starter car only.
    const empty = normalizeSaveData({ version: 1, garage: null }, config);
    expect(empty.garage).toEqual(createDefaultSave(config).garage);
  });

  it('adds every level-derived vehicle and track unlock across thresholds', () => {
    silenceWarn();
    const atLevel = (xp) => normalizeSaveData({ version: 1, player: { xp } }, config);
    let save = atLevel(100); // Level 2
    expect(save.player.level).toBe(2);
    expect(save.garage.ownedCars).toEqual(['starter-gt']);
    expect(save.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    save = atLevel(250); // Level 3
    expect(save.player.level).toBe(3);
    expect(save.garage.ownedCars).toEqual(['starter-gt', 'titan']);
    save = atLevel(450); // Level 4
    expect(save.player.level).toBe(4);
    expect(save.tracks.unlocked).toEqual([
      'industrial-circuit',
      'city-circuit',
      'desert-speedway',
    ]);
    save = atLevel(1000); // Level 6
    expect(save.player.level).toBe(6);
    expect(save.tracks.unlocked).toEqual([
      'industrial-circuit',
      'city-circuit',
      'desert-speedway',
      'night-circuit',
    ]);
    save = atLevel(1750); // Level 8
    expect(save.player.level).toBe(8);
    expect(save.tracks.unlocked).toEqual([
      'industrial-circuit',
      'city-circuit',
      'desert-speedway',
      'night-circuit',
      'technical-raceway',
    ]);
    expect(save.garage.ownedCars).toEqual(['starter-gt', 'titan']);
  });

  it('drops malformed records containers and entries', () => {
    silenceWarn();
    for (const records of [null, [], 'x', { bestLaps: [] }, { bestLaps: null }]) {
      expect(normalizeSaveData({ version: 1, records }, config).records).toEqual({ bestLaps: {} });
    }
    const save = normalizeSaveData(
      {
        version: 1,
        records: {
          bestLaps: {
            'industrial-circuit': {
              timeMs: 50000,
              vehicleId: 'drifter',
              mode: 'circuit',
              achievedAt: 0,
            },
            'city-circuit': null,
            'desert-speedway': { timeMs: 50000, vehicleId: 'drifter', mode: 'circuit' },
            'night-circuit': {
              timeMs: 50000.5,
              vehicleId: 'drifter',
              mode: 'circuit',
              achievedAt: 5,
            },
          },
        },
      },
      config,
    );
    expect(save.records.bestLaps).toEqual({
      'industrial-circuit': { timeMs: 50000, vehicleId: 'drifter', mode: 'circuit', achievedAt: 0 },
    });
  });

  it('returns an empty ledger for non-array transactions and drops malformed entries', () => {
    silenceWarn();
    for (const transactions of [null, {}, 'x', 5]) {
      expect(normalizeSaveData({ version: 1, transactions }, config).transactions).toEqual([]);
    }
    expect(normalizeSaveData({ version: 1, claimedRewards: 'x' }, config).claimedRewards).toEqual(
      [],
    );
    const save = normalizeSaveData(
      {
        version: 1,
        transactions: [
          null,
          'tx',
          {
            id: '',
            type: 'award',
            amount: 5,
            category: 'race-win',
            refId: 'r',
            balanceAfter: 5,
            timestamp: 1,
          },
          {
            id: 'ok-1',
            type: 'spend',
            amount: 20,
            category: 'upgrade',
            refId: 'upgrade:x',
            balanceAfter: 30,
            timestamp: 10,
          },
          {
            id: 'ok-2',
            type: 'spend',
            amount: 1.5,
            category: 'repair',
            refId: 'repair:x',
            balanceAfter: 29,
            timestamp: 11,
          },
          {
            id: 'ok-3',
            type: 'award',
            amount: 5,
            category: 'race-win',
            refId: '',
            balanceAfter: 30,
            timestamp: 12,
          },
          {
            id: 'ok-4',
            type: 'award',
            amount: 5,
            category: 'race-win',
            refId: 'r',
            balanceAfter: 30,
            timestamp: 1.5,
          },
          {
            id: 'ok-5',
            type: 'transfer',
            amount: 5,
            category: 'race-win',
            refId: 'r',
            balanceAfter: 30,
            timestamp: 13,
          },
          {
            id: 'ok-6',
            type: 'award',
            amount: 5,
            category: 'unknown',
            refId: 'r',
            balanceAfter: 30,
            timestamp: 14,
          },
        ],
      },
      config,
    );
    expect(save.transactions).toEqual([
      {
        id: 'ok-1',
        type: 'spend',
        amount: 20,
        category: 'upgrade',
        refId: 'upgrade:x',
        balanceAfter: 30,
        timestamp: 10,
      },
    ]);
  });

  it('recovers missing/non-object settings and invalid setting fields', () => {
    const defaults = createDefaultSave(config).settings;
    for (const settings of [undefined, null, 'x', [], 4]) {
      expect(normalizeSaveData({ version: 1, settings }, config).settings).toEqual(defaults);
    }
    const save = normalizeSaveData(
      {
        version: 1,
        settings: {
          masterVolume: NaN,
          musicVolume: 2.5,
          sfxVolume: -3,
          musicEnabled: 0,
          sfxEnabled: true,
          difficulty: 'hard',
        },
      },
      config,
    );
    expect(save.settings).toEqual({
      masterVolume: defaults.masterVolume,
      musicVolume: 1,
      sfxVolume: 0,
      musicEnabled: defaults.musicEnabled,
      sfxEnabled: true,
      difficulty: 'hard',
    });
  });

  it('drops championship runs with invalid run, event, or classification fields', () => {
    silenceWarn();
    const dropActive = (mutate) => {
      const run = makeActiveRun();
      mutate(run);
      const save = normalizeSaveData({ version: 1, championship: { active: run } }, config);
      return save.championship.active === null;
    };
    const dropCompleted = (mutate) => {
      const run = makeCompletedRun();
      mutate(run);
      const save = normalizeSaveData({ version: 1, championship: { lastCompleted: run } }, config);
      return save.championship.lastCompleted === null;
    };

    const activeMutations = [
      ['non-string runId', (r) => { r.runId = 42; }],
      ['empty runId', (r) => { r.runId = ''; }],
      ['unknown definition', (r) => { r.definitionId = 'other'; }],
      ['invalid difficulty', (r) => { r.difficulty = 'insane'; }],
      ['mismatched status', (r) => { r.status = 'completed'; }],
      ['non-array events', (r) => { r.events = {}; }],
      ['empty events', (r) => { r.events = []; }],
      ['too many events', (r) => { r.events.push({ ...r.events[2], index: 3 }); }],
      ['non-object event', (r) => { r.events[1] = null; }],
      ['non-sequential event index', (r) => { r.events[1].index = 2; }],
      ['invalid event track', (r) => { r.events[1].trackId = 'moon-base'; }],
      ['event laps out of range', (r) => { r.events[1].laps = 6; }],
      ['fractional event laps', (r) => { r.events[1].laps = 2.5; }],
      ['invalid event status', (r) => { r.events[1].status = 'pending'; }],
      ['active with completedAt', (r) => { r.completedAt = 2000; }],
      ['active with finalPosition', (r) => { r.finalPosition = 1; }],
      ['active with rewards', (r) => { r.rewards = { coins: 1, xp: 1, refIds: ['a', 'b'] }; }],
      ['non-object classification entry', (r) => { r.events[0].classification[0] = null; }],
      ['unknown competitor', (r) => { r.events[0].classification[0].competitorId = 'rival-ghost'; }],
      ['duplicate competitor', (r) => { r.events[0].classification[1].competitorId = 'player'; }],
      ['classification position zero', (r) => { r.events[0].classification[0].position = 0; }],
      ['classification position exceeds count', (r) => { r.events[0].classification[0].position = 3; }],
      ['classification duplicate positions', (r) => { r.events[0].classification[1].position = 1; }],
      ['classification totalTimeMs zero', (r) => { r.events[0].classification[0].totalTimeMs = 0; }],
      ['classification totalTimeMs fractional', (r) => { r.events[0].classification[0].totalTimeMs = 10.5; }],
      ['classification totalTimeMs negative', (r) => { r.events[0].classification[0].totalTimeMs = -1; }],
      ['classification missing player', (r) => { r.events[0].classification[0].competitorId = 'rival-voss'; }],
      ['classification empty', (r) => { r.events[0].classification = []; }],
      ['classification too large', (r) => { for (let i = 0; i < 5; i += 1) r.events[0].classification.push({ ...r.events[0].classification[0] }); }],
    ];
    for (const [label, mutate] of activeMutations) {
      expect(dropActive(mutate), `active run should be dropped: ${label}`).toBe(true);
    }

    const completedMutations = [
      ['missing completedAt', (r) => { r.completedAt = null; }],
      ['negative completedAt', (r) => { r.completedAt = -1; }],
      ['fractional completedAt', (r) => { r.completedAt = 5.5; }],
      ['mismatched status', (r) => { r.status = 'active'; }],
      ['upcoming event in completed run', (r) => { r.events[2] = { index: 2, trackId: 'desert-speedway', laps: 5, status: 'upcoming', classification: null }; }],
      ['invalid completed event track', (r) => { r.events[1].trackId = 'moon-base'; }],
      ['invalid completed classification entry', (r) => { r.events[1].classification[1] = 'bad'; }],
    ];
    for (const [label, mutate] of completedMutations) {
      expect(dropCompleted(mutate), `completed run should be dropped: ${label}`).toBe(true);
    }
  });

  it('normalizes active runs with upcoming classification, invalid startedAt, and recomputed index', () => {
    silenceWarn();
    const run = makeActiveRun();
    run.events[1].classification = [
      { competitorId: 'player', position: 1, points: 10, totalTimeMs: 10 },
    ];
    run.startedAt = -50;
    run.currentEventIndex = 7;
    const save = normalizeSaveData({ version: 1, championship: { active: run } }, config);
    expect(save.championship.active).not.toBeNull();
    expect(save.championship.active.events[1].classification).toBeNull();
    expect(save.championship.active.startedAt).toBe(0);
    expect(save.championship.active.currentEventIndex).toBe(1);
    expect(save.championship.active.events[0].classification.map((e) => e.competitorId)).toEqual([
      'player',
      'rival-voss',
    ]);
  });

  it('normalizes classification times and derives config rewards for every final position', () => {
    silenceWarn();
    const run = makeCompletedRun();
    run.events[0].classification[0].totalTimeMs = undefined;
    run.events[0].classification[1].totalTimeMs = 301000;
    const save = normalizeSaveData({ version: 1, championship: { lastCompleted: run } }, config);
    const last = save.championship.lastCompleted;
    expect(last.events[0].classification[0].totalTimeMs).toBeNull();
    expect(last.events[0].classification[1].totalTimeMs).toBe(301000);

    const rivalIds = config.economy.rivals.map((rival) => rival.id);
    for (let target = 1; target <= 6; target += 1) {
      const candidate = makeCompletedRun();
      for (const event of candidate.events) {
        const others = [1, 2, 3, 4, 5, 6].filter((position) => position !== target);
        const entries = [
          { competitorId: 'player', position: target, points: 999, totalTimeMs: 300000 },
        ];
        rivalIds.forEach((id, index) => {
          entries.push({
            competitorId: id,
            position: others[index],
            points: 0,
            totalTimeMs: 300000 + index,
          });
        });
        // Deliberately unsorted; normalization must sort by position.
        event.classification = entries;
      }
      const normalized = normalizeSaveData(
        { version: 1, championship: { lastCompleted: candidate } },
        config,
      ).championship.lastCompleted;
      expect(normalized).not.toBeNull();
      expect(normalized.finalPosition).toBe(target);
      expect(normalized.currentEventIndex).toBe(3);
      expect(normalized.rewards).toEqual({
        coins: config.economy.championship.coinRewards[target - 1],
        xp: config.economy.championship.xpRewards[target - 1],
        refIds: ['championship:champ-test-1:final', 'championship:champ-test-1:final:xp'],
      });
      for (const event of normalized.events) {
        expect(event.classification.map((entry) => entry.position)).toEqual([1, 2, 3, 4, 5, 6]);
        expect(event.classification.map((entry) => entry.points)).toEqual(
          config.economy.championship.points,
        );
      }
    }
  });
});

describe('SaveManager migrations, failure handling, and isolation', () => {
  it('applies a registered migration from an older version before normalizing', () => {
    silenceWarn();
    const storage = new MemoryStorage({
      [SAVE_KEY]: JSON.stringify({ version: 0, player: { coins: 5 }, legacyFlag: true }),
    });
    const calls = [];
    const manager = new SaveManager({
      storage,
      migrations: {
        0: (data) => {
          calls.push(data);
          return {
            ...data,
            version: 1,
            player: { ...data.player, coins: data.player.coins + 245 },
          };
        },
      },
    });
    const loaded = manager.load();
    expect(calls).toHaveLength(1);
    expect(calls[0].version).toBe(0);
    expect(loaded.version).toBe(1);
    expect(loaded.player.coins).toBe(250);
    expect(loaded.garage).toEqual(createDefaultSave(config).garage);
    expect(loaded.legacyFlag).toBeUndefined();
    // The raw stored document is not mutated by migration.
    expect(JSON.parse(storage.getItem(SAVE_KEY)).version).toBe(0);
  });

  it('recovers from a migration that throws or returns malformed data', () => {
    silenceWarn();
    const throwing = new MemoryStorage({ [SAVE_KEY]: JSON.stringify({ version: 0 }) });
    const failing = new SaveManager({
      storage: throwing,
      migrations: {
        0: () => {
          throw new Error('boom');
        },
      },
    });
    expect(failing.load()).toEqual(createDefaultSave(config));
    expect(failing.getSave()).toEqual(createDefaultSave(config));

    const malformed = new MemoryStorage({
      [SAVE_KEY]: JSON.stringify({ version: 0, player: { coins: 7 } }),
    });
    const recovering = new SaveManager({
      storage: malformed,
      migrations: {
        0: () => ({
          version: 1,
          player: { coins: -9, xp: 100 },
          garage: { ownedCars: ['bogus'] },
          settings: { difficulty: 'hard' },
        }),
      },
    });
    const loaded = recovering.load();
    expect(loaded.version).toBe(1);
    expect(loaded.player.coins).toBe(0);
    expect(loaded.player.level).toBe(2);
    expect(loaded.garage.ownedCars).toEqual(['starter-gt']);
    expect(loaded.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(loaded.settings.difficulty).toBe('hard');
    expect(loaded.settings.masterVolume).toBe(0.8);
  });

  it('falls back to fresh defaults when an older version has no migration path', () => {
    silenceWarn();
    const storage = new MemoryStorage({
      [SAVE_KEY]: JSON.stringify({ version: 0, player: { coins: 99 } }),
    });
    const manager = new SaveManager({ storage });
    expect(manager.load()).toEqual(createDefaultSave(config));
  });

  it('returns deep copies from load(), getSnapshot() and save:reset payloads', () => {
    const storage = new MemoryStorage();
    const eventBus = new EventBus();
    const resets = [];
    eventBus.on('save:reset', (p) => resets.push(p));
    const manager = new SaveManager({ storage, eventBus });
    const loaded = manager.load();
    loaded.player.coins = 500;
    loaded.garage.upgrades['starter-gt'].engine = 4;
    loaded.garage.ownedCars.push('drifter');
    loaded.garage.damage['starter-gt'] = 80;
    loaded.tracks.unlocked.push('city-circuit');
    loaded.settings.masterVolume = 0.1;
    loaded.transactions.push({ id: 'x' });
    loaded.claimedRewards.push('x');
    expect(manager.getSave()).toEqual(createDefaultSave(config));

    manager.getSave().player.coins = 500;
    manager.resetProgress();
    expect(resets).toHaveLength(1);
    resets[0].save.player.coins = 999;
    resets[0].save.garage.ownedCars.push('phantom');
    resets[0].save.settings.musicEnabled = false;
    expect(manager.getSave()).toEqual(createDefaultSave(config));
  });

  it('keeps fresh in-memory state and reports failure when reset cannot be written', () => {
    silenceWarn();
    const storage = new MemoryStorage();
    const eventBus = new EventBus();
    const failed = [];
    const resets = [];
    eventBus.on('save:failed', (p) => failed.push(p));
    eventBus.on('save:reset', (p) => resets.push(p));
    const manager = new SaveManager({ storage, eventBus });
    manager.load();
    manager.getSave().player.coins = 500;
    manager.getSave().claimedRewards.push('race:x:win');
    expect(manager.save()).toEqual({ ok: true });
    const rawBefore = storage.getItem(SAVE_KEY);
    storage.failWrites = true;
    const result = manager.resetProgress();
    expect(result.ok).toBe(false);
    expect(result.error).toBeInstanceOf(Error);
    expect(failed).toHaveLength(1);
    expect(resets).toHaveLength(1);
    expect(resets[0].save).toEqual(createDefaultSave(config));
    expect(manager.getSave()).toEqual(createDefaultSave(config));
    expect(storage.getItem(SAVE_KEY)).toBe(rawBefore);
  });
});
