import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { ChampionshipManager } from '../../src/racing/ChampionshipManager.js';
import { createTestContext, SAVE_KEY, MemoryStorage } from '../helpers/testContext.js';

const START_TIME = 1_700_000_000_000;
const RIVALS = config.economy.rivals.map((rival) => rival.id);
const ALL_COMPETITORS = ['player', ...RIVALS];
const CHAMP = config.economy.championship;

function cloneConfig() {
  return JSON.parse(JSON.stringify(config));
}

function makeManager(ctx, options = {}) {
  return new ChampionshipManager({
    saveManager: ctx.saveManager,
    economyManager: ctx.economyManager,
    progressionManager: ctx.progressionManager,
    eventBus: ctx.eventBus,
    config: options.cfg || ctx.cfg,
    clock: ctx.clock,
    idGenerator: options.idGenerator || null,
  });
}

function championshipEvents(ctx) {
  return ctx.events.filter((entry) => entry.event === 'championship:updated');
}

// Builds a RaceResult-shaped payload with standings rows ordered by the given
// competitors (first = 1st place, with ascending points from the config table).
function raceResult(order, { times = {}, unsorted = false, viaClassification = false } = {}) {
  const rows = order.map((competitorId, index) => ({
    competitorId,
    position: index + 1,
    totalTimeMs: Object.prototype.hasOwnProperty.call(times, competitorId)
      ? times[competitorId]
      : competitorId === 'player'
        ? 60000 + index * 1000
        : null,
  }));
  const source = unsorted ? rows.slice().reverse() : rows;
  return viaClassification
    ? { raceId: 'race-test', classification: source }
    : { raceId: 'race-test', standings: source };
}

function classification(entries) {
  // entries: [competitorId, position, points]
  return entries.map(([competitorId, position, points]) => ({
    competitorId,
    position,
    points,
    totalTimeMs: competitorId === 'player' ? 60000 : null,
  }));
}

describe('ChampionshipManager start, resume and forfeit', () => {
  it('starts a fresh Nova Championship, persists it, and exposes the first upcoming event', () => {
    const ctx = createTestContext();
    const manager = makeManager(ctx);
    expect(manager.getActiveRun()).toBeNull();
    expect(manager.getLastCompletedRun()).toBeNull();
    expect(manager.getCurrentStandings()).toEqual([]);
    expect(manager.getNextEvent()).toBeNull();

    ctx.setNow(START_TIME + 1234);
    const started = manager.startNewChampionship({ difficulty: 'hard' });

    expect(started.ok).toBe(true);
    const run = started.run;
    expect(run.runId).toMatch(/^champ-[0-9a-z]+-1$/);
    expect(run.definitionId).toBe('nova-championship');
    expect(run.difficulty).toBe('hard');
    expect(run.status).toBe('active');
    expect(run.currentEventIndex).toBe(0);
    expect(run.startedAt).toBe(START_TIME + 1234);
    expect(run.completedAt).toBeNull();
    expect(run.finalPosition).toBeNull();
    expect(run.rewards).toBeNull();
    expect(run.events).toEqual(
      CHAMP.events.map((trackId, index) => ({
        index,
        trackId,
        laps: CHAMP.laps,
        status: 'upcoming',
        classification: null,
      })),
    );

    const save = ctx.saveManager.getSave();
    expect(save.championship.active).toEqual(run);
    expect(save.championship.lastCompleted).toBeNull();
    expect(ctx.storage.setCalls).toBe(1);
    const persisted = JSON.parse(ctx.storage.getItem(SAVE_KEY));
    expect(persisted.championship.active).toMatchObject({
      runId: run.runId,
      definitionId: 'nova-championship',
      difficulty: 'hard',
      status: 'active',
      currentEventIndex: 0,
      startedAt: START_TIME + 1234,
    });
    expect(persisted.championship.active.events).toHaveLength(3);

    expect(manager.getActiveRun()).toEqual(run);
    expect(manager.getLastCompletedRun()).toBeNull();
    expect(manager.getNextEvent()).toEqual(run.events[0]);
    expect(manager.getNextEvent(run)).toEqual(run.events[0]);

    const updates = championshipEvents(ctx);
    expect(updates).toHaveLength(1);
    expect(updates[0].payload).toEqual({ active: run, lastCompleted: null });
    // Emitted payloads and returned runs are defensive copies.
    expect(updates[0].payload.active).not.toBe(run);

    // Starting again while a run is active requires confirmation and changes nothing.
    ctx.setNow(START_TIME + 2000);
    const refused = manager.startNewChampionship({ difficulty: 'easy' });
    expect(refused).toEqual({ ok: false, run: null, reason: 'CHAMPIONSHIP_ACTIVE' });
    expect(ctx.storage.setCalls).toBe(1);
    expect(championshipEvents(ctx)).toHaveLength(1);
    expect(manager.getActiveRun()).toEqual(run);
    expect(save.championship.active).toEqual(run);

    // Confirmed forfeit replaces the active run with a fresh unique runId and awards nothing.
    const replacement = manager.startNewChampionship({
      difficulty: 'easy',
      confirmForfeit: true,
    });
    expect(replacement.ok).toBe(true);
    expect(replacement.run.runId).not.toBe(run.runId);
    expect(replacement.run.runId).toMatch(/^champ-[0-9a-z]+-2$/);
    expect(replacement.run.difficulty).toBe('easy');
    expect(replacement.run.currentEventIndex).toBe(0);
    expect(replacement.run.events.every((event) => event.status === 'upcoming')).toBe(true);
    expect(replacement.run.startedAt).toBe(START_TIME + 2000);
    expect(save.championship.active).toEqual(replacement.run);
    expect(save.championship.lastCompleted).toBeNull();
    expect(save.player.coins).toBe(0);
    expect(save.player.xp).toBe(0);
    expect(save.player.level).toBe(1);
    expect(ctx.storage.setCalls).toBe(2);
    const after = championshipEvents(ctx);
    expect(after).toHaveLength(2);
    expect(after[1].payload).toEqual({
      active: replacement.run,
      lastCompleted: null,
    });
    expect(manager.getActiveRun().runId).toBe(replacement.run.runId);
    // The forfeited run's id has no final rewards or completed record.
    expect(manager.getLastCompletedRun()).toBeNull();
    expect(save.claimedRewards).toEqual([]);
  });

  it('defaults difficulty from settings or the configured default and accepts custom event lists and laps', () => {
    const cfg = cloneConfig();
    cfg.economy.championship.events = ['industrial-circuit', 'desert-speedway'];
    cfg.economy.championship.laps = 2;
    cfg.economy.championship.defaultDifficulty = 'easy';
    const ctx = createTestContext({ cfg });
    const manager = makeManager(ctx, { cfg });
    ctx.saveManager.getSave().settings.difficulty = 'normal';

    const started = manager.startNewChampionship({ difficulty: 'not-a-difficulty' });
    expect(started.ok).toBe(true);
    expect(started.run.difficulty).toBe('normal');
    expect(started.run.events).toEqual([
      {
        index: 0,
        trackId: 'industrial-circuit',
        laps: 2,
        status: 'upcoming',
        classification: null,
      },
      {
        index: 1,
        trackId: 'desert-speedway',
        laps: 2,
        status: 'upcoming',
        classification: null,
      },
    ]);
    expect(ctx.saveManager.getSave().championship.active.events).toHaveLength(2);

    // Omitting difficulty uses settings.difficulty when valid.
    ctx.saveManager.getSave().settings.difficulty = 'hard';
    const second = manager.startNewChampionship({ confirmForfeit: true });
    expect(second.ok).toBe(true);
    expect(second.run.difficulty).toBe('hard');

    // An invalid stored difficulty falls back to the configured default.
    ctx.saveManager.getSave().settings.difficulty = 'bogus';
    const third = manager.startNewChampionship({
      difficulty: undefined,
      confirmForfeit: true,
    });
    expect(third.ok).toBe(true);
    expect(third.run.difficulty).toBe('easy');
  });

  it('clears a completed run without confirmation when starting a new championship', () => {
    const cfg = cloneConfig();
    cfg.economy.championship.events = ['industrial-circuit'];
    const ctx = createTestContext({ cfg });
    const manager = makeManager(ctx, { cfg });
    const started = manager.startNewChampionship({ difficulty: 'normal' });
    const finished = manager.recordEventResult({
      runId: started.run.runId,
      eventIndex: 0,
      raceResult: raceResult(ALL_COMPETITORS),
    });
    expect(finished.concluded).toBe(true);
    expect(ctx.saveManager.getSave().championship.active).toBeNull();
    const completed = manager.getLastCompletedRun();
    expect(completed.status).toBe('completed');
    expect(completed.events[0].status).toBe('completed');
    const coinsAfterFinal = ctx.saveManager.getSave().player.coins;
    expect(coinsAfterFinal).toBeGreaterThan(0);
    const callsBefore = ctx.storage.setCalls;

    // No active run exists, so no confirmation is required.
    const next = manager.startNewChampionship({ difficulty: 'normal', confirmForfeit: false });
    expect(next.ok).toBe(true);
    expect(next.run.runId).not.toBe(started.run.runId);
    expect(next.run.runId).toMatch(/-2$/);
    expect(next.run.status).toBe('active');
    expect(next.run.currentEventIndex).toBe(0);
    expect(next.run.events[0].status).toBe('upcoming');
    expect(next.run.events[0].classification).toBeNull();
    const save = ctx.saveManager.getSave();
    expect(save.championship.active).toEqual(next.run);
    expect(save.championship.lastCompleted).toBeNull();
    expect(manager.getLastCompletedRun()).toBeNull();
    expect(manager.getActiveRun()).toEqual(next.run);
    // Starting clears the completed record without re-awarding or removing coins/xp.
    expect(ctx.storage.setCalls).toBe(callsBefore + 1);
    expect(save.player.coins).toBe(coinsAfterFinal);
    expect(manager.getFinalUnlocks(completed.runId)).toEqual({ tracks: [], vehicles: [] });
  });
});

describe('ChampionshipManager event recording, standings and final rewards', () => {
  it('records non-final events, advances the next event, emits updates and never saves by itself', () => {
    const ctx = createTestContext();
    const manager = makeManager(ctx);
    const { run } = manager.startNewChampionship({ difficulty: 'normal' });
    expect(ctx.storage.setCalls).toBe(1);
    const updatesBefore = championshipEvents(ctx).length;

    const result = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 0,
      raceResult: raceResult(ALL_COMPETITORS, {
        unsorted: true,
        times: { player: 61500, 'rival-voss': 62345, 'rival-park': 0 },
      }),
    });

    expect(result.concluded).toBe(false);
    expect(result.finalPosition).toBeNull();
    expect(result.rewards).toEqual({ coins: [], xp: [] });
    expect(result.levelUps).toEqual([]);
    expect(result.unlockedTracks).toEqual([]);
    expect(result.unlockedVehicles).toEqual([]);
    expect(result.alreadyRecorded).toBeUndefined();

    const updated = result.run;
    expect(updated.currentEventIndex).toBe(1);
    expect(updated.status).toBe('active');
    expect(updated.events[0].status).toBe('completed');
    expect(updated.events[0].classification).toEqual([
      { competitorId: 'player', position: 1, points: 10, totalTimeMs: 61500 },
      { competitorId: 'rival-voss', position: 2, points: 8, totalTimeMs: 62345 },
      { competitorId: 'rival-reyes', position: 3, points: 6, totalTimeMs: null },
      { competitorId: 'rival-park', position: 4, points: 5, totalTimeMs: null },
      { competitorId: 'rival-stone', position: 5, points: 4, totalTimeMs: null },
      { competitorId: 'rival-turner', position: 6, points: 3, totalTimeMs: null },
    ]);
    expect(updated.events.slice(1).every((event) => event.status === 'upcoming')).toBe(true);

    const save = ctx.saveManager.getSave();
    expect(save.championship.active).toEqual(updated);
    expect(save.championship.lastCompleted).toBeNull();
    expect(save.player.coins).toBe(0);
    expect(save.player.xp).toBe(0);
    // recordEventResult must not persist; the caller owns the single settlement save.
    expect(ctx.storage.setCalls).toBe(1);
    expect(championshipEvents(ctx)).toHaveLength(updatesBefore + 1);
    expect(championshipEvents(ctx).at(-1).payload).toEqual({
      active: updated,
      lastCompleted: null,
    });

    expect(manager.getNextEvent(updated)).toEqual(updated.events[1]);

    const standings = manager.getCurrentStandings(updated);
    expect(standings.map((row) => [row.competitorId, row.points])).toEqual([
      ['player', 10],
      ['rival-voss', 8],
      ['rival-reyes', 6],
      ['rival-park', 5],
      ['rival-stone', 4],
      ['rival-turner', 3],
    ]);
    expect(standings[0]).toEqual({
      competitorId: 'player',
      displayName: 'You',
      points: 10,
      positions: [1, null, null],
      wins: 1,
      bestFinish: 1,
    });
    expect(standings[1].displayName).toBe('Kira Voss');
    expect(standings[1].positions).toEqual([2, null, null]);
    expect(standings[1].wins).toBe(0);
    expect(standings[1].bestFinish).toBe(2);

    // Replaying the same completed event is a no-op.
    const replay = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 0,
      raceResult: raceResult(ALL_COMPETITORS),
    });
    expect(replay.alreadyRecorded).toBe(true);
    expect(replay.concluded).toBe(false);
    expect(replay.finalPosition).toBeNull();
    expect(replay.rewards).toEqual({ coins: [], xp: [] });
    expect(replay.run.currentEventIndex).toBe(1);
    expect(replay.run.events[0].classification[0].competitorId).toBe('player');
    expect(ctx.saveManager.getSave().championship.active).toEqual(updated);
    expect(ctx.storage.setCalls).toBe(1);
    expect(championshipEvents(ctx)).toHaveLength(updatesBefore + 1);
  });

  it('rejects unknown runs, skipped events, missing players and empty classifications without mutating state', () => {
    const ctx = createTestContext();
    const manager = makeManager(ctx);
    const { run } = manager.startNewChampionship({ difficulty: 'normal' });
    const snapshotBefore = JSON.stringify(ctx.saveManager.getSave());
    const callsBefore = ctx.storage.setCalls;
    const updatesBefore = championshipEvents(ctx).length;

    const unknown = manager.recordEventResult({
      runId: 'missing-run',
      eventIndex: 0,
      raceResult: raceResult(ALL_COMPETITORS),
    });
    expect(unknown.run).toBeNull();
    expect(unknown.concluded).toBe(false);
    expect(unknown.finalPosition).toBeNull();
    expect(unknown.rewards).toEqual({ coins: [], xp: [] });

    const skipped = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 1,
      raceResult: raceResult(ALL_COMPETITORS),
    });
    expect(skipped.concluded).toBe(false);
    expect(skipped.run.currentEventIndex).toBe(0);

    for (const badIndex of [-1, 3, 1.5, '0', null, undefined]) {
      const invalid = manager.recordEventResult({
        runId: run.runId,
        eventIndex: badIndex,
        raceResult: raceResult(ALL_COMPETITORS),
      });
      expect(invalid.concluded).toBe(false);
      expect(invalid.run.currentEventIndex).toBe(0);
    }

    const noPlayer = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 0,
      raceResult: raceResult(RIVALS),
    });
    expect(noPlayer.concluded).toBe(false);
    expect(noPlayer.rewards).toEqual({ coins: [], xp: [] });
    expect(noPlayer.run.events[0].status).toBe('upcoming');

    const empty = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 0,
      raceResult: { standings: [] },
    });
    expect(empty.run.events[0].status).toBe('upcoming');

    expect(JSON.stringify(ctx.saveManager.getSave())).toBe(snapshotBefore);
    expect(ctx.storage.setCalls).toBe(callsBefore);
    expect(championshipEvents(ctx)).toHaveLength(updatesBefore);
  });

  it('accepts classification payloads, de-duplicates competitors and assigns points by finishing position', () => {
    const ctx = createTestContext();
    const manager = makeManager(ctx);
    const { run } = manager.startNewChampionship({ difficulty: 'normal' });
    const result = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 0,
      raceResult: {
        raceId: 'race-classification',
        classification: [
          { competitorId: 'rival-reyes', position: 4, totalTimeMs: null },
          { competitorId: 'player', position: 2, totalTimeMs: 72000 },
          { competitorId: 'rival-voss', position: 1, totalTimeMs: 70000 },
          { competitorId: 'rival-voss', position: 1, totalTimeMs: 70000 },
          { competitorId: 'rival-park', position: 3, totalTimeMs: null },
        ],
      },
    });
    expect(result.concluded).toBe(false);
    expect(result.run.events[0].classification).toEqual([
      { competitorId: 'rival-voss', position: 1, points: 10, totalTimeMs: 70000 },
      { competitorId: 'player', position: 2, points: 8, totalTimeMs: 72000 },
      { competitorId: 'rival-park', position: 3, points: 6, totalTimeMs: null },
      { competitorId: 'rival-reyes', position: 4, points: 5, totalTimeMs: null },
    ]);
  });

  it('derives standings ordered by points, wins, best finish and fixed config order', () => {
    const ctx = createTestContext();
    const manager = makeManager(ctx);

    // Points tie + wins tie + bestFinish tie: player precedes voss by fixed order.
    const fixedOrderRun = {
      events: [
        {
          classification: classification([
            ['player', 1, 10],
            ['rival-voss', 2, 8],
            ['rival-reyes', 3, 6],
          ]),
        },
        {
          classification: classification([
            ['rival-voss', 1, 10],
            ['player', 2, 8],
            ['rival-reyes', 3, 6],
          ]),
        },
      ],
    };
    expect(
      manager
        .getCurrentStandings(fixedOrderRun)
        .map((row) => [row.competitorId, row.points, row.wins, row.bestFinish]),
    ).toEqual([
      ['player', 18, 1, 1],
      ['rival-voss', 18, 1, 1],
      ['rival-reyes', 12, 0, 3],
    ]);

    // Equal points: more wins ranks first, then fixed order breaks voss/reyes ties.
    const winsRun = {
      events: [
        {
          classification: classification([
            ['rival-voss', 1, 10],
            ['player', 2, 8],
            ['rival-reyes', 3, 6],
          ]),
        },
        {
          classification: classification([
            ['rival-reyes', 1, 10],
            ['player', 2, 8],
            ['rival-voss', 3, 6],
          ]),
        },
      ],
    };
    const winsRows = manager.getCurrentStandings(winsRun);
    expect(winsRows.map((row) => [row.competitorId, row.points, row.wins, row.bestFinish])).toEqual([
      ['rival-voss', 16, 1, 1],
      ['rival-reyes', 16, 1, 1],
      ['player', 16, 0, 2],
    ]);
    expect(winsRows[2].positions).toEqual([2, 2]);
    expect(winsRows.every((row) => row.positions.length === 2)).toBe(true);

    // Equal points and wins: better (smaller) best finish outranks config order,
    // and rivals absent from every classification are excluded with null positions.
    const bestFinishRun = {
      events: [
        {
          classification: classification([
            ['rival-voss', 1, 10],
            ['rival-park', 2, 8],
            ['rival-reyes', 3, 6],
            ['rival-turner', 4, 5],
          ]),
        },
        {
          classification: classification([
            ['rival-voss', 1, 10],
            ['rival-stone', 2, 8],
            ['rival-reyes', 3, 6],
            ['rival-park', 4, 5],
          ]),
        },
        {
          classification: classification([
            ['rival-voss', 1, 10],
            ['rival-stone', 2, 8],
            ['rival-reyes', 3, 6],
            ['rival-park', 4, 5],
          ]),
        },
      ],
    };
    const bestFinishRows = manager.getCurrentStandings(bestFinishRun);
    expect(
      bestFinishRows.map((row) => [row.competitorId, row.points, row.wins, row.bestFinish]),
    ).toEqual([
      ['rival-voss', 30, 3, 1],
      ['rival-park', 18, 0, 2],
      ['rival-reyes', 18, 0, 3],
      ['rival-stone', 16, 0, 2],
      ['rival-turner', 5, 0, 4],
    ]);
    expect(bestFinishRows.find((row) => row.competitorId === 'rival-park').positions).toEqual([
      2, 4, 4,
    ]);
    expect(bestFinishRows.find((row) => row.competitorId === 'rival-stone').positions).toEqual([
      null, 2, 2,
    ]);
    expect(bestFinishRows.find((row) => row.competitorId === 'rival-stone').displayName).toBe(
      'Ava Stone',
    );
  });

  it('completes a three-event championship with points, final position, exactly-once rewards and unlocks', () => {
    const ctx = createTestContext();
    const manager = makeManager(ctx);
    const { run } = manager.startNewChampionship({ difficulty: 'normal' });
    const save = ctx.saveManager.getSave();

    const eventOne = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 0,
      raceResult: raceResult(ALL_COMPETITORS),
    });
    expect(eventOne.concluded).toBe(false);
    expect(eventOne.finalPosition).toBeNull();
    expect(save.championship.active.currentEventIndex).toBe(1);
    expect(save.championship.lastCompleted).toBeNull();
    expect(save.player.coins).toBe(0);

    const eventTwoOrder = ['rival-voss', 'player', 'rival-reyes', 'rival-park', 'rival-stone', 'rival-turner'];
    const eventTwo = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 1,
      raceResult: raceResult(eventTwoOrder),
    });
    expect(eventTwo.concluded).toBe(false);
    expect(eventTwo.finalPosition).toBeNull();
    expect(save.championship.active.currentEventIndex).toBe(2);
    // Player and Voss are tied on 18 points and 1 win; fixed order puts player first.
    const midway = manager.getCurrentStandings(eventTwo.run);
    expect(midway.map((row) => [row.competitorId, row.points, row.wins])).toEqual([
      ['player', 18, 1],
      ['rival-voss', 18, 1],
      ['rival-reyes', 12, 0],
      ['rival-park', 10, 0],
      ['rival-stone', 8, 0],
      ['rival-turner', 6, 0],
    ]);
    expect(save.player.coins).toBe(0);
    expect(save.claimedRewards).toEqual([]);
    expect(ctx.storage.setCalls).toBe(1);

    ctx.setNow(START_TIME + 90000);
    const finalOrder = ['rival-reyes', 'rival-voss', 'player', 'rival-park', 'rival-stone', 'rival-turner'];
    const final = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 2,
      raceResult: raceResult(finalOrder),
    });

    // Standings: Voss 26, player 24, Reyes 22, Park 15, Stone 12, Turner 9.
    expect(final.concluded).toBe(true);
    expect(final.finalPosition).toBe(2);
    const completedRun = final.run;
    expect(completedRun.status).toBe('completed');
    expect(completedRun.currentEventIndex).toBe(3);
    expect(completedRun.completedAt).toBe(START_TIME + 90000);
    expect(completedRun.finalPosition).toBe(2);
    expect(completedRun.events.every((event) => event.status === 'completed')).toBe(true);
    expect(completedRun.events[2].classification.map((entry) => entry.competitorId)).toEqual(
      finalOrder,
    );
    expect(completedRun.events[2].classification.map((entry) => entry.points)).toEqual([
      10, 8, 6, 5, 4, 3,
    ]);

    const coinRef = `championship:${run.runId}:final`;
    const xpRef = `championship:${run.runId}:final:xp`;
    expect(completedRun.rewards).toEqual({
      coins: 300,
      xp: 100,
      refIds: [coinRef, xpRef],
    });
    // 100 XP reaches level 2 (threshold 100): +50 level-up coins, unlocks City Circuit.
    expect(final.rewards).toEqual({
      coins: [
        { category: 'championship', amount: 300, refId: coinRef },
        { category: 'level-up', amount: 50, refId: 'level:2' },
      ],
      xp: [{ category: 'championship-xp', amount: 100, refId: xpRef }],
    });
    expect(final.levelUps).toEqual([
      {
        previousLevel: 1,
        level: 2,
        coinReward: 50,
        unlockedTracks: ['city-circuit'],
        unlockedVehicles: [],
      },
    ]);
    expect(final.unlockedTracks).toEqual(['city-circuit']);
    expect(final.unlockedVehicles).toEqual([]);
    expect(final.alreadyRecorded).toBeUndefined();

    // State moved from active to lastCompleted.
    expect(save.championship.active).toBeNull();
    expect(save.championship.lastCompleted).toEqual(completedRun);
    expect(manager.getActiveRun()).toBeNull();
    expect(manager.getLastCompletedRun()).toEqual(completedRun);
    expect(manager.getNextEvent(completedRun)).toBeNull();
    expect(manager.getNextEvent()).toBeNull();
    expect(manager.getCurrentStandings().map((row) => [row.competitorId, row.points])).toEqual([
      ['rival-voss', 26],
      ['player', 24],
      ['rival-reyes', 22],
      ['rival-park', 15],
      ['rival-stone', 12],
      ['rival-turner', 9],
    ]);

    // Rewards are credited exactly once and no save occurred inside recordEventResult.
    expect(save.player.coins).toBe(350);
    expect(save.player.xp).toBe(100);
    expect(save.player.level).toBe(2);
    expect(save.claimedRewards).toEqual([coinRef, xpRef, 'level:2']);
    expect(save.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(
      save.transactions.map((tx) => [tx.category, tx.amount, tx.balanceAfter, tx.refId]),
    ).toEqual([
      ['championship', 300, 300, coinRef],
      ['level-up', 50, 350, 'level:2'],
    ]);
    expect(ctx.storage.setCalls).toBe(1);
    expect(manager.getFinalUnlocks(run.runId)).toEqual({
      tracks: ['city-circuit'],
      vehicles: [],
    });
    expect(manager.getFinalUnlocks('other-run')).toEqual({ tracks: [], vehicles: [] });

    const updateCount = championshipEvents(ctx).length;
    expect(championshipEvents(ctx).at(-1).payload).toEqual({
      active: null,
      lastCompleted: completedRun,
    });

    // Replaying the final event (same runId/eventIndex) grants nothing again.
    const replayFinal = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 2,
      raceResult: raceResult(ALL_COMPETITORS),
    });
    expect(replayFinal.alreadyRecorded).toBe(true);
    expect(replayFinal.concluded).toBe(true);
    expect(replayFinal.finalPosition).toBe(2);
    expect(replayFinal.rewards).toEqual({ coins: [], xp: [] });
    expect(replayFinal.levelUps).toEqual([]);
    expect(replayFinal.unlockedTracks).toEqual([]);
    expect(replayFinal.unlockedVehicles).toEqual([]);
    expect(replayFinal.run).toEqual(completedRun);
    expect(save.championship.lastCompleted).toEqual(completedRun);
    expect(save.player.coins).toBe(350);
    expect(save.player.xp).toBe(100);
    expect(save.claimedRewards).toEqual([coinRef, xpRef, 'level:2']);
    expect(save.transactions).toHaveLength(2);
    expect(ctx.storage.setCalls).toBe(1);
    expect(championshipEvents(ctx)).toHaveLength(updateCount);

    // Replaying an earlier event after completion is also a no-op.
    const replayEarlier = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 0,
      raceResult: raceResult(ALL_COMPETITORS),
    });
    expect(replayEarlier.alreadyRecorded).toBe(true);
    expect(replayEarlier.concluded).toBe(false);
    expect(replayEarlier.finalPosition).toBe(2);
    expect(replayEarlier.rewards).toEqual({ coins: [], xp: [] });
    expect(save.championship.lastCompleted).toEqual(completedRun);
    expect(ctx.storage.setCalls).toBe(1);

    // Starting a new championship clears the completed run and final unlocks.
    const newRun = manager.startNewChampionship({ difficulty: 'hard' });
    expect(newRun.ok).toBe(true);
    expect(newRun.run.runId).not.toBe(run.runId);
    expect(newRun.run.events[0].status).toBe('upcoming');
    expect(manager.getActiveRun()).toEqual(newRun.run);
    expect(manager.getLastCompletedRun()).toBeNull();
    expect(save.championship.active).toEqual(newRun.run);
    expect(save.championship.lastCompleted).toBeNull();
    expect(manager.getFinalUnlocks(run.runId)).toEqual({ tracks: [], vehicles: [] });
    expect(save.player.coins).toBe(350);
    expect(ctx.storage.setCalls).toBe(2);
  });

  it('persists scored event progress and resumes the next event after reload', () => {
    const storage = new MemoryStorage();
    const ctx = createTestContext({ storage });
    const manager = makeManager(ctx);
    const { run } = manager.startNewChampionship({ difficulty: 'hard' });
    expect(storage.setCalls).toBe(1);

    const first = manager.recordEventResult({
      runId: run.runId,
      eventIndex: 0,
      raceResult: raceResult(ALL_COMPETITORS),
    });
    // Simulate the RaceManager settlement save that follows recording.
    ctx.saveManager.save();
    expect(storage.setCalls).toBe(2);

    const reloadedCtx = createTestContext({ storage, startTime: START_TIME + 5000 });
    const reloaded = makeManager(reloadedCtx);
    const restoredActive = reloaded.getActiveRun();
    expect(restoredActive).toEqual(first.run);
    expect(restoredActive.currentEventIndex).toBe(1);
    expect(restoredActive.events[0].status).toBe('completed');
    expect(restoredActive.events[0].classification).toEqual(
      first.run.events[0].classification,
    );
    expect(restoredActive.events[1].status).toBe('upcoming');
    expect(reloaded.getNextEvent()).toEqual(restoredActive.events[1]);
    expect(reloaded.getLastCompletedRun()).toBeNull();
    expect(reloaded.getCurrentStandings().map((row) => row.competitorId)).toEqual(
      ALL_COMPETITORS,
    );

    const secondOrder = ['rival-voss', 'player', 'rival-reyes', 'rival-park', 'rival-stone', 'rival-turner'];
    const second = reloaded.recordEventResult({
      runId: run.runId,
      eventIndex: 1,
      raceResult: raceResult(secondOrder),
    });
    expect(second.concluded).toBe(false);
    expect(second.run.currentEventIndex).toBe(2);
    reloadedCtx.saveManager.save();

    const reloadedAgainCtx = createTestContext({ storage, startTime: START_TIME + 9000 });
    const reloadedAgain = makeManager(reloadedAgainCtx);
    expect(reloadedAgain.getActiveRun().events[0].classification).toEqual(
      first.run.events[0].classification,
    );
    expect(reloadedAgain.getActiveRun().events[1].classification).toEqual(
      second.run.events[1].classification,
    );
    expect(reloadedAgain.getActiveRun().currentEventIndex).toBe(2);

    const finalOrder = ['rival-reyes', 'rival-voss', 'player', 'rival-park', 'rival-stone', 'rival-turner'];
    const final = reloadedAgain.recordEventResult({
      runId: run.runId,
      eventIndex: 2,
      raceResult: raceResult(finalOrder),
    });
    expect(final.concluded).toBe(true);
    expect(final.finalPosition).toBe(2);
    reloadedAgainCtx.saveManager.save();

    const persisted = JSON.parse(storage.getItem(SAVE_KEY));
    expect(persisted.championship.active).toBeNull();
    expect(persisted.championship.lastCompleted.runId).toBe(run.runId);
    expect(persisted.championship.lastCompleted.finalPosition).toBe(2);
    expect(persisted.championship.lastCompleted.rewards).toEqual({
      coins: 300,
      xp: 100,
      refIds: [`championship:${run.runId}:final`, `championship:${run.runId}:final:xp`],
    });
    expect(persisted.championship.lastCompleted.events).toHaveLength(3);

    const finalCtx = createTestContext({ storage, startTime: START_TIME + 12000 });
    const finalManager = makeManager(finalCtx);
    expect(finalManager.getActiveRun()).toBeNull();
    const completed = finalManager.getLastCompletedRun();
    expect(completed).toEqual(final.run);
    expect(completed.status).toBe('completed');
    expect(completed.currentEventIndex).toBe(3);
    expect(completed.completedAt).toBe(START_TIME + 9000);
    expect(completed.rewards.coins).toBe(300);
    expect(completed.rewards.xp).toBe(100);
    expect(finalCtx.saveManager.getSave().player.coins).toBe(350);
    expect(finalCtx.saveManager.getSave().player.xp).toBe(100);
    expect(finalCtx.saveManager.getSave().player.level).toBe(2);
    // Replaying after reload still cannot duplicate final rewards.
    const replay = finalManager.recordEventResult({
      runId: run.runId,
      eventIndex: 2,
      raceResult: raceResult(finalOrder),
    });
    expect(replay.alreadyRecorded).toBe(true);
    expect(replay.rewards).toEqual({ coins: [], xp: [] });
    expect(finalCtx.saveManager.getSave().player.coins).toBe(350);
    expect(finalCtx.saveManager.getSave().claimedRewards).toEqual([
      `championship:${run.runId}:final`,
      `championship:${run.runId}:final:xp`,
      'level:2',
    ]);
  });

  it('supports deterministic runId generation through the injected idGenerator', () => {
    const ctx = createTestContext();
    const seen = [];
    const manager = makeManager(ctx, {
      idGenerator: (prefix, seq) => {
        seen.push({ prefix, seq });
        return `${prefix}-fixed-${seq}`;
      },
    });
    const first = manager.startNewChampionship({ difficulty: 'easy' });
    const second = manager.startNewChampionship({
      difficulty: 'easy',
      confirmForfeit: true,
    });
    expect(first.run.runId).toBe('champ-fixed-1');
    expect(second.run.runId).toBe('champ-fixed-2');
    expect(seen).toEqual([
      { prefix: 'champ', seq: 1 },
      { prefix: 'champ', seq: 2 },
    ]);
  });
});
