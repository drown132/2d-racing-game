import { describe, it, expect } from 'vitest';
import config from '../../src/config/index.js';
import { TrackManager } from '../../src/tracks/TrackManager.js';
import { CheckpointManager } from '../../src/tracks/CheckpointManager.js';

const trackManager = new TrackManager({ config });
const track = trackManager.getBuiltTrack('industrial-circuit');
const gates = track.gates;

function makeVehicle(id = 'player') {
  return { id, x: 0, y: 0, prevX: 0, prevY: 0, nextGateIndex: 1, finished: false };
}

// Sweeps a vehicle straight across the gate through its midpoint.
function sweep(vehicle, gate, direction = 1, span = 10) {
  const mx = (gate.a.x + gate.b.x) / 2;
  const my = (gate.a.y + gate.b.y) / 2;
  vehicle.prevX = mx - gate.forward.x * span * direction;
  vehicle.prevY = my - gate.forward.y * span * direction;
  vehicle.x = mx + gate.forward.x * span * direction;
  vehicle.y = my + gate.forward.y * span * direction;
}

describe('CheckpointManager', () => {
  it('resetVehicle seats the car before gate 1 and records its previous position', () => {
    const cm = new CheckpointManager();
    const vehicle = makeVehicle();
    vehicle.x = 123;
    vehicle.y = 456;
    vehicle.nextGateIndex = 0;

    cm.resetVehicle(vehicle);

    expect(vehicle.nextGateIndex).toBe(1);
    expect(vehicle.prevX).toBe(123);
    expect(vehicle.prevY).toBe(456);
  });

  it('accepts ordered forward checkpoints and completes a lap only through gate 0', () => {
    const cm = new CheckpointManager();
    const vehicle = makeVehicle();
    cm.resetVehicle(vehicle);
    const checkpointCount = gates.length - 1;

    for (let k = 1; k <= checkpointCount; k += 1) {
      sweep(vehicle, gates[k], 1);
      const events = cm.update([vehicle], track);
      expect(events).toEqual([{ vehicleId: 'player', type: 'checkpoint', gateIndex: k }]);
      expect(vehicle.nextGateIndex).toBe(k === checkpointCount ? 0 : k + 1);
      expect(vehicle.prevX).toBe(vehicle.x);
      expect(vehicle.prevY).toBe(vehicle.y);
    }

    sweep(vehicle, gates[0], 1);
    const lapEvents = cm.update([vehicle], track);
    expect(lapEvents).toEqual([{ vehicleId: 'player', type: 'lap', gateIndex: 0 }]);
    expect(vehicle.nextGateIndex).toBe(1);
    expect(vehicle.prevX).toBe(vehicle.x);
    expect(vehicle.prevY).toBe(vehicle.y);

    // A second consecutive lap validates the same way.
    for (let k = 1; k <= checkpointCount; k += 1) {
      sweep(vehicle, gates[k], 1);
      expect(cm.update([vehicle], track)).toHaveLength(1);
    }
    sweep(vehicle, gates[0], 1);
    expect(cm.update([vehicle], track)).toEqual([
      { vehicleId: 'player', type: 'lap', gateIndex: 0 },
    ]);
    expect(vehicle.nextGateIndex).toBe(1);
  });

  it('ignores backward crossings and leaves progress untouched', () => {
    const cm = new CheckpointManager();
    const vehicle = makeVehicle();
    cm.resetVehicle(vehicle);

    sweep(vehicle, gates[1], -1);
    const events = cm.update([vehicle], track);
    expect(events).toEqual([]);
    expect(vehicle.nextGateIndex).toBe(1);
    // Previous position still tracks the car so the next sweep is well-formed.
    expect(vehicle.prevX).toBe(vehicle.x);
    expect(vehicle.prevY).toBe(vehicle.y);

    // Backward finish crossing is also rejected when the finish is expected.
    vehicle.nextGateIndex = 0;
    sweep(vehicle, gates[0], -1);
    expect(cm.update([vehicle], track)).toEqual([]);
    expect(vehicle.nextGateIndex).toBe(0);

    // Forward crossing of the expected gate still counts.
    vehicle.nextGateIndex = 1;
    sweep(vehicle, gates[1], 1);
    expect(cm.update([vehicle], track)).toEqual([
      { vehicleId: 'player', type: 'checkpoint', gateIndex: 1 },
    ]);
    expect(vehicle.nextGateIndex).toBe(2);
  });

  it('ignores skipped and out-of-order gates', () => {
    const cm = new CheckpointManager();
    const vehicle = makeVehicle();
    cm.resetVehicle(vehicle);

    // Skipping gate 1 and crossing gate 2 forward does nothing.
    sweep(vehicle, gates[2], 1);
    expect(cm.update([vehicle], track)).toEqual([]);
    expect(vehicle.nextGateIndex).toBe(1);

    // Crossing the finish line at the start (expected gate 1) does nothing.
    sweep(vehicle, gates[0], 1);
    expect(cm.update([vehicle], track)).toEqual([]);
    expect(vehicle.nextGateIndex).toBe(1);

    // Crossing the last checkpoint early does nothing either.
    sweep(vehicle, gates[gates.length - 1], 1);
    expect(cm.update([vehicle], track)).toEqual([]);
    expect(vehicle.nextGateIndex).toBe(1);

    // Expected gate 1 still validates afterwards.
    sweep(vehicle, gates[1], 1);
    expect(cm.update([vehicle], track)).toEqual([
      { vehicleId: 'player', type: 'checkpoint', gateIndex: 1 },
    ]);
    expect(vehicle.nextGateIndex).toBe(2);
  });

  it('ignores a stationary car sitting on the gate line', () => {
    const cm = new CheckpointManager();
    const vehicle = makeVehicle();
    cm.resetVehicle(vehicle);
    const midX = (gates[1].a.x + gates[1].b.x) / 2;
    const midY = (gates[1].a.y + gates[1].b.y) / 2;
    vehicle.x = midX;
    vehicle.y = midY;
    vehicle.prevX = midX;
    vehicle.prevY = midY;

    expect(cm.update([vehicle], track)).toEqual([]);
    expect(vehicle.nextGateIndex).toBe(1);
  });

  it('skips finished vehicles but keeps their previous position current', () => {
    const cm = new CheckpointManager();
    const vehicle = makeVehicle();
    cm.resetVehicle(vehicle);
    vehicle.finished = true;
    sweep(vehicle, gates[1], 1);

    expect(cm.update([vehicle], track)).toEqual([]);
    expect(vehicle.nextGateIndex).toBe(1);
    expect(vehicle.prevX).toBe(vehicle.x);
    expect(vehicle.prevY).toBe(vehicle.y);
  });

  it('tracks multiple vehicles independently and returns events in vehicle order', () => {
    const cm = new CheckpointManager();
    const a = makeVehicle('player');
    const b = makeVehicle('rival-voss');
    cm.resetVehicle(a);
    cm.resetVehicle(b);
    // Give the second car independent progress: it already passed gate 1.
    b.nextGateIndex = 2;

    sweep(a, gates[1], 1);
    sweep(b, gates[2], 1);
    const events = cm.update([a, b], track);
    expect(events).toEqual([
      { vehicleId: 'player', type: 'checkpoint', gateIndex: 1 },
      { vehicleId: 'rival-voss', type: 'checkpoint', gateIndex: 2 },
    ]);
    expect(a.nextGateIndex).toBe(2);
    expect(b.nextGateIndex).toBe(3);
  });
});

describe('CheckpointManager — valid laps on all five tracks (T115)', () => {
  const ALL_TRACK_IDS = [
    'industrial-circuit',
    'city-circuit',
    'desert-speedway',
    'night-circuit',
    'technical-raceway',
  ];

  it('validates consecutive full laps through the ordered gates of every track', () => {
    expect(trackManager.getTrackIds()).toEqual(ALL_TRACK_IDS);

    for (const trackId of ALL_TRACK_IDS) {
      const built = trackManager.getBuiltTrack(trackId);
      const trackGates = built.gates;
      const checkpointCount = trackGates.length - 1;
      const cm = new CheckpointManager();
      const vehicle = makeVehicle(`player-${trackId}`);
      cm.resetVehicle(vehicle);

      // Two complete laps: every intermediate checkpoint in order, then the
      // finish gate completes a lap and resets the expected gate to 1.
      for (let lap = 0; lap < 2; lap += 1) {
        for (let k = 1; k <= checkpointCount; k += 1) {
          sweep(vehicle, trackGates[k], 1);
          expect(cm.update([vehicle], built), `${trackId} lap ${lap} gate ${k}`).toEqual([
            { vehicleId: vehicle.id, type: 'checkpoint', gateIndex: k },
          ]);
          expect(vehicle.nextGateIndex).toBe(k === checkpointCount ? 0 : k + 1);
        }
        sweep(vehicle, trackGates[0], 1);
        expect(cm.update([vehicle], built), `${trackId} lap ${lap} finish`).toEqual([
          { vehicleId: vehicle.id, type: 'lap', gateIndex: 0 },
        ]);
        expect(vehicle.nextGateIndex).toBe(1);
      }

      // A fresh lap rejects skipped/backward gates and then still validates.
      cm.resetVehicle(vehicle);
      sweep(vehicle, trackGates[2], 1);
      expect(cm.update([vehicle], built)).toEqual([]);
      expect(vehicle.nextGateIndex).toBe(1);
      sweep(vehicle, trackGates[1], -1);
      expect(cm.update([vehicle], built)).toEqual([]);
      expect(vehicle.nextGateIndex).toBe(1);
      sweep(vehicle, trackGates[1], 1);
      expect(cm.update([vehicle], built)).toEqual([
        { vehicleId: vehicle.id, type: 'checkpoint', gateIndex: 1 },
      ]);
      expect(vehicle.nextGateIndex).toBe(2);
    }
  });

  it('validates a full six-car field lap independently on every track', () => {
    for (const trackId of ALL_TRACK_IDS) {
      const built = trackManager.getBuiltTrack(trackId);
      const trackGates = built.gates;
      const checkpointCount = trackGates.length - 1;
      const cm = new CheckpointManager();
      const ids = ['player', 'rival-voss', 'rival-reyes', 'rival-kane', 'rival-sato', 'rival-miller'];
      const vehicles = ids.map((id) => makeVehicle(id));
      for (const vehicle of vehicles) cm.resetVehicle(vehicle);

      // All six cars cross every intermediate checkpoint together, then the
      // finish gate; events come back in vehicle order for each gate.
      let totalEvents = 0;
      for (let k = 1; k <= checkpointCount; k += 1) {
        for (const vehicle of vehicles) {
          sweep(vehicle, trackGates[k], 1);
        }
        const events = cm.update(vehicles, built);
        expect(events, `${trackId} gate ${k}`).toEqual(
          ids.map((id) => ({ vehicleId: id, type: 'checkpoint', gateIndex: k })),
        );
        totalEvents += events.length;
        for (const vehicle of vehicles) {
          expect(vehicle.nextGateIndex).toBe(k === checkpointCount ? 0 : k + 1);
        }
      }
      expect(totalEvents).toBe(ids.length * checkpointCount);

      // Everyone now expects the finish gate; crossing it completes a lap.
      for (const vehicle of vehicles) {
        sweep(vehicle, trackGates[0], 1);
      }
      const lapEvents = cm.update(vehicles, built);
      expect(lapEvents).toHaveLength(ids.length);
      for (const event of lapEvents) {
        expect(event.type).toBe('lap');
        expect(event.gateIndex).toBe(0);
      }
      expect(vehicles.map((v) => v.id)).toEqual(lapEvents.map((e) => e.vehicleId));
      for (const vehicle of vehicles) expect(vehicle.nextGateIndex).toBe(1);
    }
  });
});
