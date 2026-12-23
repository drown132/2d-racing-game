import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { computeEffectiveStats, getDisplayStats } from '../../src/systems/UpgradeManager.js';
import { computeNitroMultipliers } from '../../src/entities/Vehicle.js';
import {
  createRaceFixture,
  fastCountdownConfig,
  advanceToRacing,
  stepRace,
  DT,
} from '../helpers/raceHelpers.js';

const ZERO_LEVELS = { engine: 0, tires: 0, handling: 0, brakes: 0, nitro: 0, boost: 0 };
const MAX_LEVELS = { engine: 4, tires: 4, handling: 4, brakes: 4, nitro: 4, boost: 4 };
const THROTTLE = { throttle: 1, brake: 0, steer: 0, nitro: false };
const NITRO = { throttle: 1, brake: 0, steer: 0, nitro: true };

function seedGarage(fixture, { selected = 'starter-gt', owned = ['starter-gt'], upgrades = {}, damage = {} } = {}) {
  const save = fixture.saveManager.getSave();
  save.garage.ownedCars = owned.slice();
  save.garage.selectedCar = selected;
  save.garage.upgrades = {};
  save.garage.damage = {};
  for (const id of owned) {
    save.garage.upgrades[id] = { ...ZERO_LEVELS, ...(upgrades[id] || {}) };
    save.garage.damage[id] = Number.isFinite(damage[id]) ? damage[id] : 0;
  }
  fixture.saveManager.save();
}

function startSolo(fixture) {
  fixture.raceManager.startRace({
    mode: 'circuit',
    trackId: 'industrial-circuit',
    difficulty: 'normal',
    laps: 1,
    aiCount: 0,
  });
  advanceToRacing(fixture);
  return fixture.raceManager.getRaceState().vehicles.find((vehicle) => vehicle.isPlayer);
}

function launchPointSpeed(vehicle, speed) {
  const cos = Math.cos(vehicle.angle);
  const sin = Math.sin(vehicle.angle);
  vehicle.vx = cos * speed;
  vehicle.vy = sin * speed;
  vehicle.speed = speed;
  vehicle.vLong = speed;
  vehicle.vLat = 0;
  vehicle.steerSmoothed = 0;
}

function angleDelta(a0, a1) {
  return Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
}

describe('T097 garage to race integration', () => {
  it('builds the player car from the selected vehicle, upgrades and damage with matching effective stats', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const levels = { engine: 2, tires: 1, handling: 3, brakes: 2, nitro: 4, boost: 1 };
    seedGarage(fixture, {
      selected: 'drifter',
      owned: ['starter-gt', 'drifter', 'titan'],
      upgrades: { drifter: levels },
      damage: { drifter: 10 },
    });

    const player = startSolo(fixture);
    const def = config.vehicles.drifter;
    const expected = computeEffectiveStats(def, levels, 10, config);
    const multipliers = computeNitroMultipliers(expected, config);

    expect(player.vehicleId).toBe('drifter');
    expect(player.name).toBe(def.name);
    expect(player.upgrades).toEqual(levels);
    expect(player.damage).toBe(10);
    expect(player.effectiveStats.maxSpeed).toBeCloseTo(expected.maxSpeed, 6);
    expect(player.effectiveStats.acceleration).toBeCloseTo(expected.acceleration, 6);
    expect(player.effectiveStats.braking).toBeCloseTo(expected.braking, 6);
    expect(player.effectiveStats.grip).toBeCloseTo(expected.grip, 6);
    expect(player.effectiveStats.turnRate).toBeCloseTo(expected.turnRate, 6);
    expect(player.effectiveStats.nitroCapacity).toBeCloseTo(expected.nitroCapacity, 6);
    expect(player.effectiveStats.nitroPower).toBeCloseTo(expected.nitroPower, 6);
    expect(player.nitro.capacity).toBeCloseTo(expected.nitroCapacity, 6);
    expect(player.nitro.energy).toBeCloseTo(expected.nitroCapacity, 6);
    expect(player.nitro.accelMultiplier).toBeCloseTo(multipliers.accelMultiplier, 6);
    expect(player.nitro.maxSpeedMultiplier).toBeCloseTo(multipliers.maxSpeedMultiplier, 6);

    // Damage penalties are active on the track: compare against a clean copy.
    const cleanFixture = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(cleanFixture, {
      selected: 'drifter',
      owned: ['starter-gt', 'drifter'],
      upgrades: { drifter: levels },
    });
    const cleanPlayer = startSolo(cleanFixture);
    expect(player.effectiveStats.maxSpeed).toBeLessThan(cleanPlayer.effectiveStats.maxSpeed);
    expect(player.effectiveStats.acceleration).toBeLessThan(cleanPlayer.effectiveStats.acceleration);
    expect(player.effectiveStats.handlingBase).toBeLessThan(cleanPlayer.effectiveStats.handlingBase);
    expect(cleanPlayer.damage).toBe(0);
    expect(cleanPlayer.effectiveStats.maxSpeed).toBeCloseTo(
      computeEffectiveStats(def, levels, 0, config).maxSpeed,
      6,
    );
  });

  it('upgrades measurably change top speed, acceleration, braking, grip/turn rate, nitro capacity and boost power', () => {
    const stock = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(stock, { selected: 'starter-gt', owned: ['starter-gt'] });
    const maxed = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(maxed, {
      selected: 'starter-gt',
      owned: ['starter-gt'],
      upgrades: { 'starter-gt': MAX_LEVELS },
    });

    const def = config.vehicles['starter-gt'];
    const stockStats = computeEffectiveStats(def, ZERO_LEVELS, 0, config);
    const maxStats = computeEffectiveStats(def, MAX_LEVELS, 0, config);
    for (const key of ['maxSpeed', 'acceleration', 'braking', 'grip', 'turnRate', 'nitroCapacity', 'nitroPower']) {
      expect(maxStats[key]).toBeGreaterThan(stockStats[key]);
    }

    // ---- Acceleration + top speed on track ----
    const stockPlayer = startSolo(stock);
    const maxPlayer = startSolo(maxed);
    expect(maxPlayer.effectiveStats.maxSpeed).toBeCloseTo(maxStats.maxSpeed, 6);
    expect(maxPlayer.effectiveStats.acceleration).toBeCloseTo(maxStats.acceleration, 6);
    stepRace(stock.raceManager, 2.0, THROTTLE);
    stepRace(maxed.raceManager, 2.0, THROTTLE);
    expect(maxPlayer.speed).toBeGreaterThan(stockPlayer.speed * 1.05);

    // ---- Nitro capacity + boost power on track ----
    const stockNitro = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(stockNitro, { selected: 'starter-gt', owned: ['starter-gt'] });
    const maxNitro = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(maxNitro, {
      selected: 'starter-gt',
      owned: ['starter-gt'],
      upgrades: { 'starter-gt': MAX_LEVELS },
    });
    const stockNitroPlayer = startSolo(stockNitro);
    const maxNitroPlayer = startSolo(maxNitro);
    expect(stockNitroPlayer.nitro.capacity).toBeCloseTo(def.nitroCapacity, 6);
    expect(maxNitroPlayer.nitro.capacity).toBeCloseTo(def.nitroCapacity * 1.6, 6);
    expect(maxNitroPlayer.nitro.capacity).toBeGreaterThan(stockNitroPlayer.nitro.capacity);
    expect(maxNitroPlayer.nitro.accelMultiplier).toBeGreaterThan(
      stockNitroPlayer.nitro.accelMultiplier,
    );
    expect(maxNitroPlayer.nitro.maxSpeedMultiplier).toBeGreaterThan(
      stockNitroPlayer.nitro.maxSpeedMultiplier,
    );

    stepRace(stockNitro.raceManager, 0.8, NITRO);
    stepRace(maxNitro.raceManager, 0.8, NITRO);
    const drain = config.gameplay.nitro.drainRate * 0.8;
    expect(stockNitroPlayer.nitro.active).toBe(true);
    expect(maxNitroPlayer.nitro.active).toBe(true);
    expect(stockNitroPlayer.nitro.energy).toBeCloseTo(def.nitroCapacity - drain, 2);
    expect(maxNitroPlayer.nitro.energy).toBeCloseTo(def.nitroCapacity * 1.6 - drain, 2);
    expect(maxNitroPlayer.speed).toBeGreaterThan(stockNitroPlayer.speed * 1.02);

    // ---- Braking on track ----
    const stockBrake = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(stockBrake, { selected: 'starter-gt', owned: ['starter-gt'] });
    const maxBrake = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(maxBrake, {
      selected: 'starter-gt',
      owned: ['starter-gt'],
      upgrades: { 'starter-gt': MAX_LEVELS },
    });
    const stockBrakePlayer = startSolo(stockBrake);
    const maxBrakePlayer = startSolo(maxBrake);
    launchPointSpeed(stockBrakePlayer, 300);
    launchPointSpeed(maxBrakePlayer, 300);
    const brakeControls = { throttle: 0, brake: 1, steer: 0, nitro: false };
    stepRace(stockBrake.raceManager, 0.4, brakeControls);
    stepRace(maxBrake.raceManager, 0.4, brakeControls);
    expect(maxBrakePlayer.speed).toBeLessThan(stockBrakePlayer.speed);
    expect(stockBrakePlayer.speed).toBeGreaterThan(0);
    expect(maxBrakePlayer.effectiveStats.braking).toBeCloseTo(560 * 1.32, 6);

    // ---- Grip + turn rate on track ----
    const stockTurn = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(stockTurn, { selected: 'starter-gt', owned: ['starter-gt'] });
    const maxTurn = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(maxTurn, {
      selected: 'starter-gt',
      owned: ['starter-gt'],
      upgrades: { 'starter-gt': MAX_LEVELS },
    });
    const stockTurnPlayer = startSolo(stockTurn);
    const maxTurnPlayer = startSolo(maxTurn);
    launchPointSpeed(stockTurnPlayer, 200);
    launchPointSpeed(maxTurnPlayer, 200);
    const stockAngle0 = stockTurnPlayer.angle;
    const maxAngle0 = maxTurnPlayer.angle;
    const turnControls = { throttle: 1, brake: 0, steer: 1, nitro: false };
    stepRace(stockTurn.raceManager, 0.4, turnControls);
    stepRace(maxTurn.raceManager, 0.4, turnControls);
    const stockTurned = Math.abs(angleDelta(stockAngle0, stockTurnPlayer.angle));
    const maxTurned = Math.abs(angleDelta(maxAngle0, maxTurnPlayer.angle));
    expect(maxTurned).toBeGreaterThan(stockTurned * 1.05);
    expect(maxTurnPlayer.effectiveStats.turnRate).toBeGreaterThan(
      stockTurnPlayer.effectiveStats.turnRate,
    );
    expect(maxTurnPlayer.effectiveStats.grip).toBeGreaterThan(stockTurnPlayer.effectiveStats.grip);

    // ---- Grip on track: identical lateral slip decays faster with upgraded tires ----
    const stockGrip = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(stockGrip, { selected: 'starter-gt', owned: ['starter-gt'] });
    const maxGrip = createRaceFixture({ cfg: fastCountdownConfig() });
    seedGarage(maxGrip, {
      selected: 'starter-gt',
      owned: ['starter-gt'],
      upgrades: { 'starter-gt': MAX_LEVELS },
    });
    const stockGripPlayer = startSolo(stockGrip);
    const maxGripPlayer = startSolo(maxGrip);
    for (const vehicle of [stockGripPlayer, maxGripPlayer]) {
      const cos = Math.cos(vehicle.angle);
      const sin = Math.sin(vehicle.angle);
      vehicle.vLong = 200;
      vehicle.vLat = 60;
      vehicle.vx = cos * 200 - sin * 60;
      vehicle.vy = sin * 200 + cos * 60;
      vehicle.speed = Math.hypot(200, 60);
      vehicle.steerSmoothed = 0;
    }
    const coast = { throttle: 0, brake: 0, steer: 0, nitro: false };
    stepRace(stockGrip.raceManager, 0.3, coast);
    stepRace(maxGrip.raceManager, 0.3, coast);
    expect(Math.abs(maxGripPlayer.vLat)).toBeLessThan(Math.abs(stockGripPlayer.vLat));
  });

  it('auto-grants Titan at Level 3, selects it for a race, and repairs damage at ceil(damage) x 2', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const save = fixture.saveManager.getSave();
    save.player.level = 3;
    save.player.xp = 250;
    save.player.coins = 100;
    save.garage.ownedCars = ['starter-gt'];
    save.garage.selectedCar = 'starter-gt';
    save.garage.upgrades = { 'starter-gt': { ...ZERO_LEVELS } };
    save.garage.damage = { 'starter-gt': 0 };
    fixture.saveManager.save();

    // Reload through normalization: Level 3 automatically grants Titan.
    fixture.saveManager.load();
    expect(fixture.garageManager.owns('titan')).toBe(true);
    expect(fixture.garageManager.getSelectedVehicleId()).toBe('starter-gt');

    // Repair cost is ceil(damage) * 2 and persists after repair.
    fixture.garageManager.applyRaceDamage('starter-gt', 34.4);
    fixture.saveManager.save();
    expect(fixture.garageManager.getRepairCost('starter-gt')).toBe(70);
    const repaired = fixture.garageManager.repairVehicle('starter-gt');
    expect(repaired.ok).toBe(true);
    expect(repaired.cost).toBe(70);
    expect(fixture.saveManager.getSave().player.coins).toBe(30);
    expect(fixture.garageManager.getDamage('starter-gt')).toBe(0);
    const stored = JSON.parse(fixture.storage.getItem('top-down-racing.save'));
    expect(stored.player.coins).toBe(30);
    expect(stored.garage.damage['starter-gt']).toBe(0);
    expect(stored.garage.ownedCars).toContain('titan');

    // Selecting Titan and starting a race uses Titan's stock stats.
    expect(fixture.garageManager.selectVehicle('titan').ok).toBe(true);
    const player = startSolo(fixture);
    expect(player.vehicleId).toBe('titan');
    const expected = computeEffectiveStats(config.vehicles.titan, ZERO_LEVELS, 0, config);
    expect(player.effectiveStats.maxSpeed).toBeCloseTo(expected.maxSpeed, 6);
    expect(player.effectiveStats.acceleration).toBeCloseTo(expected.acceleration, 6);
    expect(player.effectiveStats.nitroCapacity).toBeCloseTo(expected.nitroCapacity, 6);
    const display = getDisplayStats(config.vehicles.titan, ZERO_LEVELS, 0, config);
    expect(display.topSpeed.value).toBe(395);
    expect(display.nitro.value).toBe(3.8);
  });
});
