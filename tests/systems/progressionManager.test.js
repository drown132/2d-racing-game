import { describe, it, expect } from 'vitest';
import { createTestContext } from '../helpers/testContext.js';

describe('ProgressionManager', () => {
  it('computes cumulative XP thresholds for levels 2..9', () => {
    const { progressionManager } = createTestContext();
    const expected = [0, 100, 250, 450, 700, 1000, 1350, 1750, 2200];
    for (let level = 1; level <= 9; level += 1) {
      expect(progressionManager.cumulativeXpForLevel(level)).toBe(expected[level - 1]);
    }
    expect(progressionManager.xpForLevel(1)).toBe(100);
    expect(progressionManager.xpForLevel(2)).toBe(150);
    expect(progressionManager.xpForLevel(5)).toBe(300);
  });

  it('derives level from XP at exact boundaries', () => {
    const { progressionManager } = createTestContext();
    const cases = [
      [0, 1],
      [99, 1],
      [100, 2],
      [249, 2],
      [250, 3],
      [449, 3],
      [450, 4],
      [699, 4],
      [700, 5],
      [999, 5],
      [1000, 6],
      [1349, 6],
      [1350, 7],
      [1749, 7],
      [1750, 8],
      [2199, 8],
      [2200, 9],
      [99999, 62],
    ];
    for (const [xp, level] of cases) {
      expect(progressionManager.levelForXp(xp)).toBe(level);
    }
  });

  it('getLevelProgress reports current/next thresholds and bar fraction', () => {
    const { progressionManager, saveManager } = createTestContext();
    saveManager.getSave().player.xp = 325; // level 3 (250..449)
    const p = progressionManager.getLevelProgress();
    expect(p.level).toBe(3);
    expect(p.levelStartXp).toBe(250);
    expect(p.nextLevelXp).toBe(450);
    expect(p.xpIntoLevel).toBe(75);
    expect(p.xpForNextLevel).toBe(200);
    expect(p.progress).toBeCloseTo(0.375, 5);
  });

  it('awards XP idempotently with multi-level rewards and unlocks', () => {
    const {
      progressionManager,
      economyManager,
      saveManager,
      garageManager,
      events,
    } = createTestContext();

    const first = progressionManager.addXp('race:r1:xp', 100);
    expect(first.awarded).toBe(true);
    expect(first.previousLevel).toBe(1);
    expect(first.level).toBe(2);
    expect(first.levelUps).toHaveLength(1);
    expect(first.levelUps[0]).toMatchObject({
      previousLevel: 1,
      level: 2,
      coinReward: 50,
      unlockedTracks: ['city-circuit'],
      unlockedVehicles: [],
    });
    expect(first.coinRewards).toEqual([{ level: 2, amount: 50, refId: 'level:2' }]);
    expect(economyManager.getCoins()).toBe(50);
    expect(saveManager.getSave().tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(saveManager.getSave().claimedRewards).toEqual(['race:r1:xp', 'level:2']);
    expect(events.some((e) => e.event === 'xp:changed')).toBe(true);
    expect(events.some((e) => e.event === 'levelup')).toBe(true);

    // Idempotent repeat
    const repeat = progressionManager.addXp('race:r1:xp', 100);
    expect(repeat.awarded).toBe(false);
    expect(repeat.alreadyClaimed).toBe(true);
    expect(saveManager.getSave().player.xp).toBe(100);
    expect(economyManager.getCoins()).toBe(50);

    // Multi-level award from level 2 → level 4 (add 350 → 450)
    const second = progressionManager.addXp('race:r2:xp', 350);
    expect(second.awarded).toBe(true);
    expect(second.previousLevel).toBe(2);
    expect(second.level).toBe(4);
    expect(second.levelUps.map((l) => l.level)).toEqual([3, 4]);
    expect(second.unlockedVehicles).toEqual(['titan']);
    expect(second.unlockedTracks).toEqual(['desert-speedway']);
    expect(garageManager.owns('titan')).toBe(true);
    expect(garageManager.getUpgrades('titan')).toEqual({
      engine: 0,
      tires: 0,
      handling: 0,
      brakes: 0,
      nitro: 0,
      boost: 0,
    });
    expect(second.coinRewards.map((c) => c.amount)).toEqual([50, 50]);
    expect(economyManager.getCoins()).toBe(150);
    expect(saveManager.getSave().player.level).toBe(4);
  });

  it('unlocks all level tracks and vehicles by level 9', () => {
    const { progressionManager, saveManager } = createTestContext();
    const result = progressionManager.addXp('big-xp', 2200);
    expect(result.level).toBe(9);
    expect(result.levelUps).toHaveLength(8);
    expect(saveManager.getSave().tracks.unlocked).toEqual([
      'industrial-circuit',
      'city-circuit',
      'desert-speedway',
      'night-circuit',
      'technical-raceway',
    ]);
    expect(saveManager.getSave().garage.ownedCars).toEqual(['starter-gt', 'titan']);
    expect(result.coinRewards).toHaveLength(8);
  });

  it('normalizes a stale derived level from XP', () => {
    const { progressionManager, saveManager } = createTestContext();
    const save = saveManager.getSave();
    save.player.xp = 500;
    save.player.level = 1;
    expect(progressionManager.normalizeLevel()).toBe(4);
    expect(save.player.level).toBe(4);
  });

  it('tracks race totals and wins with Time Trial never awarding wins', () => {
    const { progressionManager, saveManager } = createTestContext();
    progressionManager.recordRaceOutcome({ mode: 'circuit', position: 1 });
    progressionManager.recordRaceOutcome({ mode: 'time-trial', position: 1 });
    progressionManager.recordRaceOutcome({ mode: 'circuit', position: 2 });
    progressionManager.recordRaceOutcome({ mode: 'championship', position: 1 });
    const player = saveManager.getSave().player;
    expect(player.totalRaces).toBe(4);
    expect(player.totalWins).toBe(2);
  });
});
