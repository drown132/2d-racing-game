import { describe, it, expect } from 'vitest';
import { createTestContext } from '../helpers/testContext.js';

describe('GarageManager', () => {
  it('starts with starter-gt owned and selected', () => {
    const { garageManager } = createTestContext();
    expect(garageManager.owns('starter-gt')).toBe(true);
    expect(garageManager.getOwnedVehicleIds()).toEqual(['starter-gt']);
    expect(garageManager.getSelectedVehicleId()).toBe('starter-gt');
    expect(garageManager.getUpgrades('starter-gt')).toEqual({
      engine: 0,
      tires: 0,
      handling: 0,
      brakes: 0,
      nitro: 0,
      boost: 0,
    });
    expect(garageManager.getDamage('starter-gt')).toBe(0);
  });

  it('selects only owned vehicles, persists and emits', () => {
    const { garageManager, economyManager, storage, events } = createTestContext();
    expect(garageManager.selectVehicle('nope').ok).toBe(false);
    expect(garageManager.selectVehicle('drifter')).toEqual({ ok: false, reason: 'NOT_OWNED' });

    economyManager.awardCoins('test:coins', 1000, 'race-completion');
    expect(garageManager.purchaseVehicle('drifter').ok).toBe(true);
    // Purchase does not auto-select.
    expect(garageManager.getSelectedVehicleId()).toBe('starter-gt');

    const before = storage.setCalls;
    const result = garageManager.selectVehicle('drifter');
    expect(result.ok).toBe(true);
    expect(garageManager.getSelectedVehicleId()).toBe('drifter');
    expect(storage.setCalls).toBe(before + 1);
    expect(events.some((e) => e.event === 'vehicle:selected' && e.payload.vehicleId === 'drifter')).toBe(true);

    // Selection persisted: reload from storage sees drifter selected.
    const stored = JSON.parse(storage.getItem('top-down-racing.save'));
    expect(stored.garage.selectedCar).toBe('drifter');
  });

  it('purchases coin vehicles with validation and initialises six upgrade categories', () => {
    const { garageManager, economyManager, storage, events } = createTestContext();
    const poor = garageManager.purchaseVehicle('drifter');
    expect(poor.ok).toBe(false);
    expect(poor.reason).toBe('INSUFFICIENT_COINS');
    expect(poor.cost).toBe(800);
    expect(poor.shortfall).toBe(800);
    expect(garageManager.owns('drifter')).toBe(false);
    expect(economyManager.getTransactions()).toHaveLength(0);
    expect(storage.setCalls).toBe(0);

    economyManager.awardCoins('test:coins', 1000, 'race-completion');
    economyManager.awardCoins('test:coins2', 2500, 'race-completion');
    const before = storage.setCalls;
    const bought = garageManager.purchaseVehicle('drifter');
    expect(bought).toMatchObject({ ok: true, vehicleId: 'drifter', cost: 800, coins: 2700 });
    expect(garageManager.owns('drifter')).toBe(true);
    expect(garageManager.getUpgrades('drifter')).toEqual({
      engine: 0,
      tires: 0,
      handling: 0,
      brakes: 0,
      nitro: 0,
      boost: 0,
    });
    expect(garageManager.getDamage('drifter')).toBe(0);
    expect(storage.setCalls).toBe(before + 1);
    expect(events.some((e) => e.event === 'vehicle:purchased' && e.payload.vehicleId === 'drifter')).toBe(true);

    // Buying again or buying the level-locked Titan is refused.
    expect(garageManager.purchaseVehicle('drifter')).toEqual({ ok: false, reason: 'ALREADY_OWNED' });
    const titan = garageManager.purchaseVehicle('titan');
    expect(titan).toEqual({ ok: false, reason: 'LOCKED_LEVEL', requiredLevel: 3 });
    expect(garageManager.owns('titan')).toBe(false);
  });

  it('grants level vehicles without saving', () => {
    const { garageManager, storage } = createTestContext();
    const before = storage.setCalls;
    expect(garageManager.grantVehicleForLevel('titan')).toBe(true);
    expect(garageManager.grantVehicleForLevel('titan')).toBe(false);
    expect(garageManager.grantVehicleForLevel('drifter')).toBe(false);
    expect(garageManager.owns('titan')).toBe(true);
    expect(garageManager.getUpgrades('titan').boost).toBe(0);
    expect(storage.setCalls).toBe(before);
  });

  it('handles damage, repair cost and repair refusals', () => {
    const { garageManager, economyManager, storage, events } = createTestContext();
    garageManager.applyRaceDamage('starter-gt', 34.2);
    expect(garageManager.getDamage('starter-gt')).toBe(34.2);
    expect(garageManager.getRepairCost('starter-gt')).toBe(70); // ceil(34.2) * 2
    expect(garageManager.getRepairReason('starter-gt')).toBeNull();

    // Insufficient coins keeps button flow validated and state unchanged.
    const poor = garageManager.repairVehicle('starter-gt');
    expect(poor.ok).toBe(false);
    expect(poor.reason).toBe('INSUFFICIENT_COINS');
    expect(poor.cost).toBe(70);
    expect(garageManager.getDamage('starter-gt')).toBe(34.2);

    economyManager.awardCoins('test:coins', 100, 'race-completion');
    const before = storage.setCalls;
    const repaired = garageManager.repairVehicle('starter-gt');
    expect(repaired).toMatchObject({ ok: true, vehicleId: 'starter-gt', cost: 70, coins: 30 });
    expect(garageManager.getDamage('starter-gt')).toBe(0);
    expect(garageManager.getRepairCost('starter-gt')).toBeNull();
    expect(storage.setCalls).toBe(before + 1);
    expect(events.some((e) => e.event === 'vehicle:repaired')).toBe(true);
    const txs = economyManager.getTransactions();
    const repairTx = txs[txs.length - 1];
    expect(repairTx.type).toBe('spend');
    expect(repairTx.category).toBe('repair');
    expect(repairTx.refId).toMatch(/^repair:starter-gt:tx-/);
    expect(repairTx.refId).toBe(`repair:starter-gt:${repairTx.id}`);

    expect(garageManager.repairVehicle('starter-gt').reason).toBe('NO_DAMAGE');
    expect(garageManager.repairVehicle('phantom').reason).toBe('NOT_OWNED');
    expect(garageManager.getRepairReason('phantom')).toBe('NOT_OWNED');
    expect(garageManager.getRepairReason('starter-gt')).toBe('NO_DAMAGE');
  });

  it('drops damage for unowned vehicles', () => {
    const { garageManager } = createTestContext();
    expect(garageManager.applyRaceDamage('phantom', 50)).toBe(false);
    expect(garageManager.getDamage('phantom')).toBe(0);
  });
});
