import { describe, it, expect } from 'vitest';
import { createTestContext, MemoryStorage } from '../helpers/testContext.js';
import config from '../../src/config/index.js';

describe('EconomyManager', () => {
  it('starts fresh with zero coins, no transactions and no claimed rewards', () => {
    const { economyManager } = createTestContext();
    expect(economyManager.getCoins()).toBe(0);
    expect(economyManager.getTransactions()).toEqual([]);
    expect(economyManager.hasClaimed('race:x:completion')).toBe(false);
  });

  it('computes Circuit rewards for a Normal 5-lap win as 130 coins and 100 XP', () => {
    const { economyManager } = createTestContext();
    const r = economyManager.calculateRaceRewards({
      raceId: 'race-1',
      difficulty: 'normal',
      position: 1,
      lapsCompleted: 5,
    });
    expect(r.coins).toEqual([
      { category: 'race-completion', amount: 30, refId: 'race:race-1:completion' },
      { category: 'race-lap', amount: 40, refId: 'race:race-1:laps' },
      { category: 'race-win', amount: 60, refId: 'race:race-1:win' },
    ]);
    expect(r.xp).toEqual([{ category: 'race-xp', amount: 100, refId: 'race:race-1:xp' }]);
    expect(r.coins.reduce((s, e) => s + e.amount, 0)).toBe(130);
  });

  it('applies difficulty multipliers and rounds each component once', () => {
    const { economyManager } = createTestContext();
    const hard = economyManager.calculateRaceRewards({
      raceId: 'r-hard',
      difficulty: 'hard',
      position: 1,
      lapsCompleted: 5,
    });
    expect(hard.coins.map((c) => c.amount)).toEqual([39, 52, 78]);
    expect(hard.xp[0].amount).toBe(125);

    const easySecond = economyManager.calculateRaceRewards({
      raceId: 'r-easy',
      difficulty: 'easy',
      position: 2,
      lapsCompleted: 5,
    });
    expect(easySecond.coins.map((c) => c.amount)).toEqual([24, 32]);
    expect(easySecond.xp[0].amount).toBe(56);
    expect(easySecond.coins.some((c) => c.category === 'race-win')).toBe(false);

    // Third place, 3 laps, normal: 30 + 24 coins, XP 25 + 35 = 60.
    const third = economyManager.calculateRaceRewards({
      raceId: 'r3',
      difficulty: 'normal',
      position: 3,
      lapsCompleted: 3,
    });
    expect(third.coins.map((c) => c.amount)).toEqual([30, 24]);
    expect(third.xp[0].amount).toBe(60);
  });

  it('calculates Time Trial, championship, level-up and repair rewards from config', () => {
    const { economyManager } = createTestContext();
    const first = economyManager.calculateTimeTrialFirstReward('industrial-circuit');
    expect(first.coins).toEqual([
      { category: 'time-trial', amount: 50, refId: 'tt-first:industrial-circuit' },
    ]);
    expect(first.xp).toEqual([
      { category: 'time-trial-first', amount: 35, refId: 'tt-first:industrial-circuit:xp' },
    ]);

    const completion = economyManager.calculateTimeTrialCompletionXp('race-tt');
    expect(completion.coins).toEqual([]);
    expect(completion.xp).toEqual([
      { category: 'time-trial-completion', amount: 15, refId: 'tt-complete:race-tt:xp' },
    ]);

    const best = economyManager.calculateTimeTrialBestLapReward('industrial-circuit', 'race-tt:L2');
    expect(best.coins).toEqual([
      { category: 'time-trial-best', amount: 25, refId: 'tt-best:industrial-circuit:race-tt:L2' },
    ]);
    expect(best.xp).toEqual([
      { category: 'time-trial-best', amount: 10, refId: 'tt-best:industrial-circuit:race-tt:L2:xp' },
    ]);

    const champ1 = economyManager.calculateChampionshipRewards('champ-9', 1);
    expect(champ1.coins[0]).toEqual({ category: 'championship', amount: 500, refId: 'championship:champ-9:final' });
    expect(champ1.xp[0]).toEqual({ category: 'championship-xp', amount: 150, refId: 'championship:champ-9:final:xp' });
    const champ4 = economyManager.calculateChampionshipRewards('champ-9', 4);
    expect(champ4.coins[0].amount).toBe(120);
    expect(champ4.xp[0].amount).toBe(50);

    expect(economyManager.calculateRepairCost(0)).toBeNull();
    expect(economyManager.calculateRepairCost(-3)).toBeNull();
    expect(economyManager.calculateRepairCost(0.5)).toBe(2);
    expect(economyManager.calculateRepairCost(34.2)).toBe(70);
    expect(economyManager.calculateRepairCost(100)).toBe(200);
    expect(config.economy.levelUpReward).toBe(50);
  });

  it('awards idempotently, records ledger entries, and emits events', () => {
    const { economyManager, events } = createTestContext();
    const first = economyManager.awardCoins('race:r1:completion', 30, 'race-completion');
    expect(first.awarded).toBe(true);
    expect(first.coins).toBe(30);
    expect(economyManager.getCoins()).toBe(30);
    expect(economyManager.hasClaimed('race:r1:completion')).toBe(true);

    const duplicate = economyManager.awardCoins('race:r1:completion', 30, 'race-completion');
    expect(duplicate.awarded).toBe(false);
    expect(duplicate.alreadyClaimed).toBe(true);
    expect(economyManager.getCoins()).toBe(30);
    expect(economyManager.getTransactions()).toHaveLength(1);

    const tx = economyManager.getTransactions()[0];
    expect(tx.type).toBe('award');
    expect(tx.amount).toBe(30);
    expect(tx.category).toBe('race-completion');
    expect(tx.refId).toBe('race:r1:completion');
    expect(tx.balanceAfter).toBe(30);
    expect(Number.isInteger(tx.timestamp)).toBe(true);
    expect(events.some((e) => e.event === 'transaction:recorded')).toBe(true);
    expect(events.some((e) => e.event === 'coins:changed' && e.payload.coins === 30)).toBe(true);

    const invalid = economyManager.awardCoins('bad', 0, 'race-completion');
    expect(invalid.awarded).toBe(false);
  });

  it('validates spends against balance and never adds spend refIds to claimedRewards', () => {
    const { economyManager, saveManager } = createTestContext();
    expect(economyManager.spendCoins(10, 'upgrade', 'upgrade:starter-gt:engine:1').ok).toBe(false);
    expect(economyManager.getCoins()).toBe(0);
    expect(economyManager.getTransactions()).toHaveLength(0);

    economyManager.awardCoins('race:r1:completion', 130, 'race-completion');
    const spend = economyManager.spendCoins(120, 'upgrade', 'upgrade:starter-gt:engine:1');
    expect(spend.ok).toBe(true);
    expect(spend.coins).toBe(10);
    expect(economyManager.getCoins()).toBe(10);
    const txs = economyManager.getTransactions();
    expect(txs).toHaveLength(2);
    expect(txs[1]).toMatchObject({
      type: 'spend',
      amount: 120,
      category: 'upgrade',
      refId: 'upgrade:starter-gt:engine:1',
      balanceAfter: 10,
    });
    expect(saveManager.getSave().claimedRewards).toEqual(['race:r1:completion']);
    expect(saveManager.getSave().claimedRewards.includes('upgrade:starter-gt:engine:1')).toBe(false);

    expect(economyManager.spendCoins(11, 'upgrade', 'upgrade:x').ok).toBe(false);
    expect(economyManager.spendCoins(5, 'invalid-cat', 'x').ok).toBe(false);
    expect(economyManager.spendCoins(0, 'upgrade', 'x').ok).toBe(false);
  });

  it('keeps only the latest 200 transactions while preserving balance invariants', () => {
    const { economyManager } = createTestContext();
    for (let i = 1; i <= 205; i += 1) {
      economyManager.awardCoins(`ref-${i}`, 1, 'race-completion');
    }
    const txs = economyManager.getTransactions();
    expect(txs).toHaveLength(200);
    expect(txs[0].refId).toBe('ref-6');
    expect(txs[199].refId).toBe('ref-205');
    expect(economyManager.getCoins()).toBe(205);
    expect(txs[199].balanceAfter).toBe(205);
    const sum = txs.reduce((acc, tx) => acc + (tx.type === 'award' ? tx.amount : -tx.amount), 0);
    expect(sum).toBe(200);
  });

  it('works with injected clock and id generator', () => {
    const ctx = createTestContext({ storage: new MemoryStorage() });
    ctx.setNow(123456);
    ctx.economyManager.awardCoins('a', 5, 'race-completion');
    ctx.economyManager.awardCoins('b', 5, 'race-completion');
    const txs = ctx.economyManager.getTransactions();
    expect(txs[0].timestamp).toBe(123456);
    expect(txs[0].id).not.toBe(txs[1].id);
    expect(txs[1].balanceAfter).toBe(10);
  });
});
