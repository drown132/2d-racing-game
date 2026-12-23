import { describe, it, expect } from 'vitest';
import {
  createRaceFixture,
  fastCountdownConfig,
  advanceToRacing,
  drivePlayerAcrossFinish,
  stepRace,
  DT,
  ZERO_CONTROLS,
} from '../helpers/raceHelpers.js';

const NITRO_CONTROLS = { throttle: 1, brake: 0, steer: 0, nitro: true };
const THROTTLE_ONLY = { throttle: 1, brake: 0, steer: 0, nitro: false };

function eventsNamed(fixture, name) {
  return fixture.events.filter((entry) => entry.event === name);
}

describe('RaceManager nitro integration', () => {
  it('freezes nitro through countdown, boosts with Space, then enforces release, delay and recharge', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, events } = fixture;
    const state = raceManager.startRace({
      mode: 'circuit',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 1,
      aiCount: 0,
    });
    const player = state.vehicles[0];
    const capacity = player.nitro.capacity;
    expect(capacity).toBeGreaterThan(0);
    expect(capacity).toBe(player.effectiveStats.nitroCapacity);
    expect(player.nitro.energy).toBe(capacity);

    // Countdown: Space is ignored, nitro stays full/inactive and emits nothing.
    stepRace(raceManager, 0.1, NITRO_CONTROLS);
    expect(state.status).toBe('countdown');
    expect(player.nitro.energy).toBe(capacity);
    expect(player.nitro.active).toBe(false);
    expect(events.filter((entry) => entry.event.startsWith('nitro:'))).toHaveLength(0);

    advanceToRacing(fixture);
    expect(state.status).toBe('racing');

    // Boost for 0.5 s: activation event, active flag and 28/s drain.
    stepRace(raceManager, 0.5, NITRO_CONTROLS);
    const started = eventsNamed(fixture, 'nitro:start');
    expect(started).toHaveLength(1);
    expect(started[0].payload).toEqual({ vehicleId: 'player' });
    expect(player.nitro.active).toBe(true);
    const boostEnergy = player.nitro.energy;
    expect(boostEnergy).toBeCloseTo(capacity - 28 * 0.5, 3);
    expect(player.speed).toBeGreaterThan(0);

    // Release: boost stops, the 0.75 s delay counts down and no energy returns yet.
    // The release step itself arms the delay without decrementing it.
    stepRace(raceManager, 0.25, THROTTLE_ONLY);
    expect(player.nitro.active).toBe(false);
    expect(eventsNamed(fixture, 'nitro:stop')).toHaveLength(1);
    expect(player.nitro.energy).toBeCloseTo(boostEnergy, 6);
    expect(player.nitro.rechargeDelayRemaining).toBeCloseTo(0.75 - 29 * DT, 3);

    // 1.0 s after release: the 0.75 s delay elapses and 10/s recharge begins.
    stepRace(raceManager, 1.0, THROTTLE_ONLY);
    expect(player.nitro.rechargeDelayRemaining).toBe(0);
    expect(player.nitro.energy).toBeGreaterThan(boostEnergy + 4);
    expect(player.nitro.energy).toBeLessThan(boostEnergy + 5.5);

    // Recharge clamps at capacity.
    stepRace(raceManager, 12, ZERO_CONTROLS);
    expect(player.nitro.energy).toBe(capacity);
    expect(player.nitro.active).toBe(false);
  });

  it('measurably increases acceleration and speed while boosting compared with plain throttle', () => {
    const boosted = createRaceFixture({ cfg: fastCountdownConfig() });
    const plain = createRaceFixture({ cfg: fastCountdownConfig() });
    for (const fixture of [boosted, plain]) {
      fixture.raceManager.startRace({
        mode: 'circuit',
        trackId: 'industrial-circuit',
        difficulty: 'normal',
        laps: 1,
        aiCount: 0,
      });
      advanceToRacing(fixture);
    }
    const boostedPlayer = boosted.raceManager.getRaceState().vehicles[0];
    const plainPlayer = plain.raceManager.getRaceState().vehicles[0];

    stepRace(boosted.raceManager, 0.5, NITRO_CONTROLS);
    stepRace(plain.raceManager, 0.5, THROTTLE_ONLY);

    expect(boostedPlayer.nitro.active).toBe(true);
    expect(plainPlayer.nitro.active).toBe(false);
    expect(boostedPlayer.speed).toBeGreaterThan(plainPlayer.speed * 1.05);
    expect(boostedPlayer.vLong).toBeGreaterThan(plainPlayer.vLong);
    expect(boostedPlayer.nitro.energy).toBeLessThan(boostedPlayer.nitro.capacity);
    expect(plainPlayer.nitro.energy).toBe(plainPlayer.nitro.capacity);
  });
});

describe('RaceManager AI and collision/damage event integration', () => {
  it('never boosts AI cars and emits one collision batch plus one damage:changed per damaged vehicle per step', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, events } = fixture;
    const state = raceManager.startRace({
      mode: 'circuit',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 1,
      aiCount: 5,
    });
    advanceToRacing(fixture);
    const player = state.vehicles.find((vehicle) => vehicle.isPlayer);
    const aiCars = state.vehicles.filter((vehicle) => vehicle.isAI);
    expect(aiCars).toHaveLength(5);
    for (const ai of aiCars) {
      expect(ai.nitro.energy).toBe(0);
      expect(ai.nitro.active).toBe(false);
    }

    let damageEventsSeen = 0;
    let collisionBatches = 0;
    let totalCollisionEvents = 0;
    for (let i = 0; i < 360; i += 1) {
      const before = events.length;
      raceManager.update(DT, NITRO_CONTROLS);
      const stepEvents = events.slice(before);
      const collisions = stepEvents.filter((entry) => entry.event === 'collision');
      const damages = stepEvents.filter((entry) => entry.event === 'damage:changed');

      // At most one collision batch per step, always wrapped as { events }.
      expect(collisions.length).toBeLessThanOrEqual(1);
      for (const collision of collisions) {
        expect(Array.isArray(collision.payload.events)).toBe(true);
        expect(collision.payload.events.length).toBeGreaterThan(0);
        for (const contact of collision.payload.events) {
          expect(typeof contact.aId).toBe('string');
          expect(typeof contact.impactSpeed).toBe('number');
          expect(['wall', 'obstacle', 'car']).toContain(contact.kind);
        }
        collisionBatches += 1;
        totalCollisionEvents += collision.payload.events.length;
      }

      // Each damaged vehicle is reported exactly once per step.
      const damagedIds = damages.map((entry) => entry.payload.vehicleId);
      expect(new Set(damagedIds).size).toBe(damagedIds.length);
      for (const damage of damages) {
        expect(Object.keys(damage.payload).sort()).toEqual([
          'damage',
          'delta',
          'state',
          'vehicleId',
        ]);
        expect(damage.payload.delta).toBeGreaterThan(0);
        expect(damage.payload.damage).toBeGreaterThan(0);
        expect(damage.payload.damage).toBeLessThanOrEqual(100);
        expect(['clean', 'minor', 'heavy', 'critical']).toContain(damage.payload.state);
        damageEventsSeen += 1;
      }

      for (const ai of aiCars) {
        expect(ai.nitro.active).toBe(false);
        expect(ai.nitro.energy).toBe(0);
      }
    }

    expect(collisionBatches).toBeGreaterThan(0);
    expect(totalCollisionEvents).toBeGreaterThan(0);
    expect(damageEventsSeen).toBeGreaterThan(0);
    expect(
      eventsNamed(fixture, 'nitro:start').every(
        (entry) => entry.payload.vehicleId === 'player',
      ),
    ).toBe(true);
    expect(player.nitro.energy).toBeLessThan(player.nitro.capacity);
  });
});

describe('RaceManager damage persistence integration', () => {
  it('starts from saved damage, carries it across restart, and persists runtime damage at scored settlement', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, garageManager, saveManager, storage, damageSystem } = fixture;
    garageManager.applyRaceDamage('starter-gt', 40);
    expect(storage.setCalls).toBe(0);
    const saveBefore = JSON.stringify(saveManager.getSave());

    raceManager.startRace({
      mode: 'circuit',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 1,
      aiCount: 0,
    });
    advanceToRacing(fixture);
    let state = raceManager.getRaceState();
    let player = state.vehicles[0];
    expect(player.damage).toBe(40);
    expect(player._damageAtStart).toBe(40);
    expect(player.damageState).toBe('minor');

    damageSystem.handleCollisions(
      [{ aId: 'player', bId: null, impactSpeed: 200, kind: 'wall', x: player.x, y: player.y }],
      state.vehicles,
    );
    expect(player.damage).toBeGreaterThan(40);
    expect(storage.setCalls).toBe(0);

    // Restart builds a fresh car from saved garage damage (40), never zero and
    // never the unsaved runtime damage from the aborted attempt.
    const restarted = raceManager.restart();
    expect(restarted).toBeTruthy();
    state = raceManager.getRaceState();
    player = state.vehicles[0];
    expect(player.damage).toBe(40);
    expect(player._damageAtStart).toBe(40);
    expect(garageManager.getDamage('starter-gt')).toBe(40);
    expect(JSON.stringify(saveManager.getSave())).toBe(saveBefore);
    expect(storage.setCalls).toBe(0);

    advanceToRacing(fixture);
    damageSystem.handleCollisions(
      [{ aId: 'player', bId: null, impactSpeed: 200, kind: 'wall', x: player.x, y: player.y }],
      state.vehicles,
    );
    const runtimeDamage = player.damage;
    expect(runtimeDamage).toBeGreaterThan(40);

    const finish = drivePlayerAcrossFinish(fixture, { laps: 1 });
    expect(finish.reached).toBe(true);
    const result = state.result;
    expect(result.scored).toBe(true);
    expect(result.player.damageAtEnd).toBe(runtimeDamage);
    expect(result.achievements).not.toContain('clean-race');

    const rounded = Math.round(runtimeDamage * 100) / 100;
    expect(garageManager.getDamage('starter-gt')).toBe(rounded);
    expect(saveManager.getSave().garage.damage['starter-gt']).toBe(rounded);
    expect(storage.setCalls).toBe(1);
  });

  it('writes no damage or save data when a damaged race is abandoned', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, garageManager, saveManager, storage, damageSystem } = fixture;
    const saveBefore = JSON.stringify(saveManager.getSave());

    raceManager.startRace({
      mode: 'circuit',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 1,
      aiCount: 0,
    });
    advanceToRacing(fixture);
    const state = raceManager.getRaceState();
    const player = state.vehicles[0];
    // 240 px/s impact scales to 26.2 and clamps to the 25-per-event cap (minor).
    damageSystem.handleCollisions(
      [{ aId: 'player', bId: null, impactSpeed: 240, kind: 'wall', x: player.x, y: player.y }],
      state.vehicles,
    );
    expect(player.damage).toBe(25);
    expect(player.damageState).toBe('minor');

    expect(raceManager.abort()).toBe(true);
    expect(storage.setCalls).toBe(0);
    expect(garageManager.getDamage('starter-gt')).toBe(0);
    expect(JSON.stringify(saveManager.getSave())).toBe(saveBefore);
  });

  it('does not persist damage accumulated during an unscored championship retry', () => {
    const fixture = createRaceFixture({ cfg: fastCountdownConfig() });
    const { raceManager, garageManager, saveManager, storage, damageSystem } = fixture;
    const saveBefore = JSON.stringify(saveManager.getSave());

    raceManager.startRace({
      mode: 'championship',
      trackId: 'industrial-circuit',
      difficulty: 'normal',
      laps: 1,
      aiCount: 0,
      unscoredRetry: true,
      championship: { runId: 'run-abc', eventIndex: 0, isFinalEvent: false },
    });
    advanceToRacing(fixture);
    const state = raceManager.getRaceState();
    const player = state.vehicles[0];
    damageSystem.handleCollisions(
      [{ aId: 'player', bId: null, impactSpeed: 200, kind: 'wall', x: player.x, y: player.y }],
      state.vehicles,
    );
    expect(player.damage).toBeGreaterThan(0);

    const finish = drivePlayerAcrossFinish(fixture, { laps: 1 });
    expect(finish.reached).toBe(true);
    const result = state.result;
    expect(result.scored).toBe(false);
    expect(result.isUnscoredRetry).toBe(true);
    expect(result.player.damageAtEnd).toBe(player.damage);
    expect(result.player.damageAtEnd).toBeGreaterThan(0);
    expect(result.rewards).toEqual({ coins: [], xp: [], totalCoins: 0, totalXp: 0 });
    expect(result.achievements).toEqual([]);

    expect(garageManager.getDamage('starter-gt')).toBe(0);
    expect(storage.setCalls).toBe(0);
    expect(saveManager.getSave().player.totalRaces).toBe(0);
    expect(saveManager.getSave().garage.damage['starter-gt']).toBe(0);
    expect(JSON.stringify(saveManager.getSave())).toBe(saveBefore);
  });
});
