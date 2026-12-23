import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { TrackManager } from '../../src/tracks/TrackManager.js';
import { PositionManager } from '../../src/racing/PositionManager.js';
import { placeOnCenterline } from '../helpers/raceHelpers.js';

const trackManager = new TrackManager({ config });
const track = trackManager.getBuiltTrack('industrial-circuit');
const gates = track.gates;
const gateCount = gates.length - 1;
const lapLength = track.lapLength;

function makeVehicle(id, overrides = {}) {
  return {
    id,
    competitorId: id,
    name: id,
    vehicleId: 'starter-gt',
    isPlayer: false,
    x: 0,
    y: 0,
    nextGateIndex: 1,
    lapsCompleted: 0,
    finished: false,
    finishOrder: null,
    position: 0,
    raceProgress: 0,
    ...overrides,
  };
}

function arcProgress(arc, laps = 0, nextGateIndex = 1) {
  if (nextGateIndex === 0) {
    const prev = gates[gateCount].arcLength;
    const next = lapLength;
    const fraction = Math.max(0, Math.min(1, (arc - prev) / (next - prev)));
    return laps * lapLength + prev + fraction * (next - prev);
  }
  const passed = nextGateIndex - 1;
  const prev = passed === 0 ? 0 : gates[passed].arcLength;
  const next = gates[nextGateIndex].arcLength;
  const fraction = Math.max(0, Math.min(1, (arc - prev) / (next - prev)));
  return laps * lapLength + prev + fraction * (next - prev);
}

describe('PositionManager', () => {
  it('ranks unfinished cars by the validated gate-bounded progress formula', () => {
    const pm = new PositionManager();
    const ahead = makeVehicle('ahead', { nextGateIndex: 2 });
    const behind = makeVehicle('behind', { nextGateIndex: 1 });
    placeOnCenterline(ahead, track, gates[2].arcLength - 90);
    placeOnCenterline(behind, track, gates[1].arcLength + 40);

    const sorted = pm.rank([behind, ahead], track);
    expect(sorted.map((v) => v.id)).toEqual(['ahead', 'behind']);
    expect(ahead.position).toBe(1);
    expect(behind.position).toBe(2);
    expect(ahead.raceProgress).toBeCloseTo(arcProgress(gates[2].arcLength - 90, 0, 2), 1);
    expect(behind.raceProgress).toBeCloseTo(arcProgress(gates[1].arcLength + 40, 0, 1), 1);
    expect(ahead.raceProgress).toBeGreaterThan(behind.raceProgress);
  });

  it('clamps the projected fraction so teleporting or cutting cannot inflate progress', () => {
    const pm = new PositionManager();
    // Physically far beyond gate 2, but has only validated gate 1 as passed.
    const cheater = makeVehicle('cheater', { nextGateIndex: 1 });
    // Honest car mid-way between validated gates 1 and 2.
    const honest = makeVehicle('honest', { nextGateIndex: 2 });
    placeOnCenterline(cheater, track, gates[3].arcLength + 120);
    placeOnCenterline(honest, track, gates[2].arcLength - 90);

    const sorted = pm.rank([cheater, honest], track);
    expect(cheater.raceProgress).toBeCloseTo(gates[1].arcLength, 3);
    expect(honest.raceProgress).toBeGreaterThan(cheater.raceProgress);
    expect(sorted.map((v) => v.id)).toEqual(['honest', 'cheater']);
    expect(honest.position).toBe(1);
    expect(cheater.position).toBe(2);
  });

  it('clamps behind the previous gate to zero fraction and applies the gate-0 span to the lap end', () => {
    const pm = new PositionManager();
    const behindGate = makeVehicle('behind-gate', { nextGateIndex: 3 });
    placeOnCenterline(behindGate, track, gates[2].arcLength - 120);

    pm.rank([behindGate], track);
    expect(behindGate.raceProgress).toBeCloseTo(gates[2].arcLength, 3);

    const finalLeg = makeVehicle('final-leg', { nextGateIndex: 0 });
    const midArc = gates[gateCount].arcLength + (lapLength - gates[gateCount].arcLength) * 0.5;
    placeOnCenterline(finalLeg, track, midArc);
    pm.rank([finalLeg], track);
    expect(finalLeg.raceProgress).toBeCloseTo(arcProgress(midArc, 0, 0), 1);

    // Crossing the finish line completes the lap: the next lap adds lapLength.
    const nextLap = makeVehicle('next-lap', { nextGateIndex: 1, lapsCompleted: 1 });
    placeOnCenterline(nextLap, track, gates[1].arcLength * 0.5);
    pm.rank([nextLap], track);
    expect(nextLap.raceProgress).toBeGreaterThan(finalLeg.raceProgress);
    expect(nextLap.raceProgress).toBeCloseTo(lapLength + gates[1].arcLength * 0.5, 1);
  });

  it('ranks finished cars before unfinished cars ordered by finishOrder', () => {
    const pm = new PositionManager();
    const second = makeVehicle('second', {
      finished: true,
      finishOrder: 2,
      lapsCompleted: 5,
      nextGateIndex: 0,
    });
    const first = makeVehicle('first', {
      finished: true,
      finishOrder: 1,
      lapsCompleted: 5,
      nextGateIndex: 0,
    });
    // Unfinished car with a huge lap count still ranks behind every finisher.
    const unfinished = makeVehicle('unfinished', { lapsCompleted: 9, nextGateIndex: 2 });
    placeOnCenterline(second, track, gates[1].arcLength);
    placeOnCenterline(first, track, gates[1].arcLength);
    placeOnCenterline(unfinished, track, gates[2].arcLength - 10);

    const sorted = pm.rank([second, unfinished, first], track);
    expect(sorted.map((v) => v.id)).toEqual(['first', 'second', 'unfinished']);
    expect(first.position).toBe(1);
    expect(second.position).toBe(2);
    expect(unfinished.position).toBe(3);
    expect(second.raceProgress).toBeCloseTo(5 * lapLength, 6);
    expect(first.raceProgress).toBeCloseTo(5 * lapLength, 6);
  });

  it('breaks exact ties by grid order and updates every vehicle position', () => {
    const pm = new PositionManager();
    const a = makeVehicle('a', { nextGateIndex: 2 });
    const b = makeVehicle('b', { nextGateIndex: 2 });
    const c = makeVehicle('c', { nextGateIndex: 2 });
    placeOnCenterline(a, track, gates[1].arcLength + 100);
    placeOnCenterline(b, track, gates[1].arcLength + 100);
    placeOnCenterline(c, track, gates[1].arcLength + 100);

    pm.rank([a, b, c], track);
    expect([a.position, b.position, c.position]).toEqual([1, 2, 3]);
    expect(a.raceProgress).toBeCloseTo(b.raceProgress, 6);
    expect(b.raceProgress).toBeCloseTo(c.raceProgress, 6);

    // Reordering the input grid order changes the tie-break, not the formula.
    pm.rank([c, b, a], track);
    expect([c.position, b.position, a.position]).toEqual([1, 2, 3]);
  });

  it('getStandings returns position-ordered snapshot rows with null time for unfinished cars', () => {
    const pm = new PositionManager();
    const player = makeVehicle('player', {
      competitorId: 'player',
      name: 'Rookie GT',
      isPlayer: true,
      finished: true,
      finishOrder: 1,
      finishTimeMs: 61234,
      lapsCompleted: 5,
    });
    const rival = makeVehicle('rival', {
      competitorId: 'rival-voss',
      name: 'Kira Voss',
      vehicleId: 'vortex',
      finished: false,
      lapsCompleted: 4,
    });
    pm.rank([player, rival], track);
    const rows = pm.getStandings([rival, player]);
    expect(rows).toEqual([
      {
        id: 'player',
        competitorId: 'player',
        name: 'Rookie GT',
        vehicleId: 'starter-gt',
        position: 1,
        lapsCompleted: 5,
        totalTimeMs: 61234,
        isPlayer: true,
      },
      {
        id: 'rival',
        competitorId: 'rival-voss',
        name: 'Kira Voss',
        vehicleId: 'vortex',
        position: 2,
        lapsCompleted: 4,
        totalTimeMs: null,
        isPlayer: false,
      },
    ]);
  });
});
