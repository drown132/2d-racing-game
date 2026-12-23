import { describe, it, expect } from 'vitest';
import { createTestContext } from '../helpers/testContext.js';
import config from '../../src/config/index.js';

const ZERO = { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 };

describe('UpgradeManager', () => {
  it('computes stock effective stats for starter-gt', () => {
    const { upgradeManager } = createTestContext();
    const def = config.vehicles['starter-gt'];
    const stats = upgradeManager.computeEffectiveStats(def, ZERO, 0);
    expect(stats.maxSpeed).toBeCloseTo(340, 6);
    expect(stats.acceleration).toBeCloseTo(240, 6);
    expect(stats.braking).toBeCloseTo(560, 6);
    expect(stats.handlingBase).toBeCloseTo(1, 6);
    expect(stats.grip).toBeCloseTo(9, 6);
    expect(stats.turnRate).toBeCloseTo(2.4, 6);
    expect(stats.nitroCapacity).toBeCloseTo(100, 6);
    expect(stats.nitroPower).toBeCloseTo(1, 6);
  });

  it('applies each of the six categories to its own statistic only', () => {
    const { upgradeManager } = createTestContext();
    const def = config.vehicles['starter-gt'];
    const base = upgradeManager.computeEffectiveStats(def, ZERO, 0);

    const engine = upgradeManager.computeEffectiveStats(def, { ...ZERO, engine: 1 }, 0);
    expect(engine.maxSpeed).toBeCloseTo(340 * 1.04, 6);
    expect(engine.acceleration).toBeCloseTo(240 * 1.07, 6);
    expect(engine.braking).toBeCloseTo(base.braking, 6);
    expect(engine.grip).toBeCloseTo(base.grip, 6);

    const tires = upgradeManager.computeEffectiveStats(def, { ...ZERO, tires: 1 }, 0);
    expect(tires.grip).toBeCloseTo(9 * 1.06, 6);
    expect(tires.turnRate).toBeCloseTo(base.turnRate, 6);
    expect(tires.maxSpeed).toBeCloseTo(base.maxSpeed, 6);

    const handling = upgradeManager.computeEffectiveStats(def, { ...ZERO, handling: 1 }, 0);
    expect(handling.turnRate).toBeCloseTo(2.4 * 1.06, 6);
    expect(handling.grip).toBeCloseTo(base.grip, 6);

    const brakes = upgradeManager.computeEffectiveStats(def, { ...ZERO, brakes: 1 }, 0);
    expect(brakes.braking).toBeCloseTo(560 * 1.08, 6);
    expect(brakes.maxSpeed).toBeCloseTo(base.maxSpeed, 6);

    const nitro = upgradeManager.computeEffectiveStats(def, { ...ZERO, nitro: 1 }, 0);
    expect(nitro.nitroCapacity).toBeCloseTo(115, 6);
    expect(nitro.nitroPower).toBeCloseTo(1, 6);

    const boost = upgradeManager.computeEffectiveStats(def, { ...ZERO, boost: 1 }, 0);
    expect(boost.nitroPower).toBeCloseTo(1.05, 6);
    expect(boost.nitroCapacity).toBeCloseTo(100, 6);
  });

  it('computes maxed upgrades and full damage penalties', () => {
    const { upgradeManager } = createTestContext();
    const def = config.vehicles['starter-gt'];
    const maxed = { engine: 4, tires: 4, handling: 4, brakes: 4, nitro: 4, boost: 4 };
    const stats = upgradeManager.computeEffectiveStats(def, maxed, 0);
    expect(stats.maxSpeed).toBeCloseTo(340 * 1.16, 6);
    expect(stats.acceleration).toBeCloseTo(240 * 1.28, 6);
    expect(stats.braking).toBeCloseTo(560 * 1.32, 6);
    expect(stats.grip).toBeCloseTo(9 * 1.24, 6);
    expect(stats.turnRate).toBeCloseTo(2.4 * 1.24, 6);
    expect(stats.nitroCapacity).toBeCloseTo(160, 6);
    expect(stats.nitroPower).toBeCloseTo(1.2, 6);

    const wrecked = upgradeManager.computeEffectiveStats(def, ZERO, 100);
    expect(wrecked.maxSpeed).toBeCloseTo(340 * 0.88, 6);
    expect(wrecked.acceleration).toBeCloseTo(240 * 0.9, 6);
    expect(wrecked.handlingBase).toBeCloseTo(0.88, 6);
    expect(wrecked.grip).toBeCloseTo(9 * 0.88, 6);
    expect(wrecked.turnRate).toBeCloseTo(2.4 * 0.88, 6);
    expect(wrecked.braking).toBeCloseTo(560, 6);
    expect(wrecked.nitroCapacity).toBeCloseTo(100, 6);
  });

  it('produces display stats and bars per config §4.2', () => {
    const { upgradeManager } = createTestContext();
    const def = config.vehicles['starter-gt'];
    const stock = upgradeManager.getDisplayStats(def, ZERO, 0);
    expect(stock.topSpeed.value).toBe(340);
    expect(stock.topSpeed.bar).toBeCloseTo(340 / 450, 6);
    expect(stock.acceleration.value).toBe(240);
    expect(stock.acceleration.bar).toBeCloseTo(240 / 320, 6);
    expect(stock.handling.value).toBe(100);
    expect(stock.handling.bar).toBeCloseTo(100 / 130, 6);
    expect(stock.braking.value).toBe(560);
    expect(stock.braking.bar).toBeCloseTo(0.8, 6);
    expect(stock.nitro.value).toBe(3.6); // round(100/28*10)/10
    expect(stock.nitro.bar).toBeCloseTo(100 / 160, 6);
    expect(stock.boost.value).toBe(100);
    expect(stock.boost.bar).toBe(0);

    const tuned = upgradeManager.getDisplayStats(def, { ...ZERO, nitro: 4, boost: 4 }, 0);
    expect(tuned.nitro.value).toBe(5.7); // 160/28 = 5.714 -> 5.7
    expect(tuned.nitro.bar).toBe(1);
    expect(tuned.boost.value).toBe(120);
    expect(tuned.boost.bar).toBe(1);

    const damaged = upgradeManager.getDisplayStats(def, { ...ZERO, tires: 1, handling: 1 }, 50);
    // 100 * 1.06 * 1.06 * 0.94 = 105.6184 -> 106
    expect(damaged.handling.value).toBe(106);
    expect(damaged.topSpeed.value).toBe(Math.round(340 * 0.94));
  });

  it('builds upgrade previews for all six categories with current and next values', () => {
    const { upgradeManager } = createTestContext();
    const previews = upgradeManager.getUpgradePreview('starter-gt');
    expect(previews.map((p) => p.category)).toEqual(['engine', 'tires', 'handling', 'brakes', 'nitro', 'boost']);
    expect(previews.map((p) => p.label)).toEqual(['Engine', 'Tires', 'Handling', 'Brakes', 'Nitro', 'Boost Capacity']);
    expect(previews.map((p) => p.nextCost)).toEqual([120, 100, 100, 90, 100, 110]);
    const byId = Object.fromEntries(previews.map((p) => [p.category, p]));
    expect(byId.engine.currentText).toBe('Top Speed 340 km/h · Accel 240');
    expect(byId.engine.nextText).toBe('Top Speed 354 km/h · Accel 257');
    expect(byId.tires.currentText).toBe('Handling 100');
    expect(byId.tires.nextText).toBe('Handling 106');
    expect(byId.handling.nextText).toBe('Handling 106');
    expect(byId.brakes.currentText).toBe('Braking 560');
    expect(byId.brakes.nextText).toBe('Braking 605');
    expect(byId.nitro.currentText).toBe('Nitro 3.6 s boost');
    expect(byId.nitro.nextText).toBe('Nitro 4.1 s boost');
    expect(byId.boost.currentText).toBe('Boost power 100%');
    expect(byId.boost.nextText).toBe('Boost power 105%');
    expect(byId.engine.effectLabel).toContain('+4% top speed');
  });

  it('shows MAX when a category is at level 4 and uses stock stats for unowned vehicles', () => {
    const { upgradeManager, saveManager } = createTestContext();
    const save = saveManager.getSave();
    save.garage.upgrades['starter-gt'].engine = 4;
    save.garage.upgrades['starter-gt'].nitro = 4;
    const previews = upgradeManager.getUpgradePreview('starter-gt');
    const engine = previews.find((p) => p.category === 'engine');
    expect(engine.isMaxed).toBe(true);
    expect(engine.nextCost).toBeNull();
    expect(engine.next).toBeNull();
    expect(engine.nextText).toBe('MAX');
    expect(previews.find((p) => p.category === 'nitro').nextText).toBe('MAX');

    const unowned = upgradeManager.getUpgradePreview('phantom');
    expect(unowned).toHaveLength(6);
    expect(unowned.find((p) => p.category === 'engine').level).toBe(0);
    expect(unowned.find((p) => p.category === 'engine').currentText).toBe('Top Speed 380 km/h · Accel 290');
  });

  it('purchases upgrades with validation, exact costs, per-vehicle levels and persistence', () => {
    const { upgradeManager, garageManager, economyManager, storage, events } = createTestContext();
    expect(upgradeManager.purchaseUpgrade('starter-gt', 'nope')).toEqual({ ok: false, reason: 'UNKNOWN_CATEGORY' });
    expect(upgradeManager.purchaseUpgrade('drifter', 'engine')).toEqual({ ok: false, reason: 'NOT_OWNED' });
    const poor = upgradeManager.purchaseUpgrade('starter-gt', 'engine');
    expect(poor).toMatchObject({ ok: false, reason: 'INSUFFICIENT_COINS', cost: 120, shortfall: 120 });
    expect(upgradeManager.getUpgradeLevel('starter-gt', 'engine')).toBe(0);
    expect(storage.setCalls).toBe(0);

    economyManager.awardCoins('test:coins', 2000, 'race-completion');
    let expectedCoins = 2000;
    const costs = [120, 220, 360, 540];
    for (let level = 1; level <= 4; level += 1) {
      const before = storage.setCalls;
      const res = upgradeManager.purchaseUpgrade('starter-gt', 'engine');
      expect(res.ok).toBe(true);
      expect(res.level).toBe(level);
      expect(res.cost).toBe(costs[level - 1]);
      expectedCoins -= costs[level - 1];
      expect(res.coins).toBe(expectedCoins);
      expect(upgradeManager.getUpgradeLevel('starter-gt', 'engine')).toBe(level);
      expect(storage.setCalls).toBe(before + 1);
      expect(events.some((e) => e.event === 'upgrade:purchased' && e.payload.level === level)).toBe(true);
    }
    expect(economyManager.getCoins()).toBe(2000 - 1240);
    expect(upgradeManager.purchaseUpgrade('starter-gt', 'engine')).toEqual({ ok: false, reason: 'MAX_LEVEL', level: 4 });

    // Buy boost on starter; verify per-vehicle isolation after buying drifter.
    economyManager.awardCoins('test:coins2', 3000, 'race-completion');
    expect(upgradeManager.purchaseUpgrade('starter-gt', 'boost').ok).toBe(true);
    expect(garageManager.purchaseVehicle('drifter').ok).toBe(true);
    expect(upgradeManager.purchaseUpgrade('drifter', 'nitro').ok).toBe(true);
    expect(upgradeManager.getUpgradeLevel('drifter', 'nitro')).toBe(1);
    expect(upgradeManager.getUpgradeLevel('starter-gt', 'nitro')).toBe(0);
    expect(upgradeManager.getUpgradeLevel('drifter', 'boost')).toBe(0);
    expect(upgradeManager.getUpgradeLevel('starter-gt', 'engine')).toBe(4);

    // Previews reflect measured stat delta.
    const previews = upgradeManager.getUpgradePreview('drifter');
    const enginePreview = previews.find((p) => p.category === 'engine');
    expect(enginePreview.next.topSpeed.value).toBeGreaterThan(enginePreview.current.topSpeed.value);
    expect(enginePreview.next.acceleration.value).toBeGreaterThan(enginePreview.current.acceleration.value);

    // Persisted in storage.
    const stored = JSON.parse(storage.getItem('top-down-racing.save'));
    expect(stored.garage.upgrades['starter-gt'].engine).toBe(4);
    expect(stored.garage.upgrades['drifter'].nitro).toBe(1);
  });
});
