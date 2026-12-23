import { describe, it, expect } from 'vitest';
import { EventBus } from '../../src/core/EventBus.js';
import { LapManager } from '../../src/racing/LapManager.js';

function makeVehicle(id = 'player', isPlayer = true) {
  return {
    id,
    isPlayer,
    currentLapStartMs: 0,
    lapsCompleted: 0,
    lapTimesMs: [],
    finished: false,
    finishTimeMs: null,
    finishOrder: null,
  };
}

function lapEvent(vehicleId) {
  return { vehicleId, type: 'lap', gateIndex: 0 };
}

describe('LapManager', () => {
  it('initVehicle resets lap progress fields', () => {
    const lapManager = new LapManager();
    const vehicle = makeVehicle();
    vehicle.lapsCompleted = 3;
    vehicle.lapTimesMs = [1, 2, 3];
    vehicle.currentLapStartMs = 999;
    vehicle.finished = true;
    vehicle.finishTimeMs = 5000;
    vehicle.finishOrder = 2;

    lapManager.initVehicle(vehicle);

    expect(vehicle.lapsCompleted).toBe(0);
    expect(vehicle.lapTimesMs).toEqual([]);
    expect(vehicle.currentLapStartMs).toBe(0);
    expect(vehicle.finished).toBe(false);
    expect(vehicle.finishTimeMs).toBeNull();
    expect(vehicle.finishOrder).toBeNull();
  });

  it('consumes only lap events, ignoring checkpoints and unknown vehicles', () => {
    const bus = new EventBus();
    const completed = [];
    bus.on('lap:completed', (payload) => completed.push(payload));
    const lapManager = new LapManager({ eventBus: bus });
    const vehicle = makeVehicle();
    lapManager.initVehicle(vehicle);

    const finished = lapManager.handleGateEvents(
      [
        { vehicleId: 'player', type: 'checkpoint', gateIndex: 1 },
        { vehicleId: 'ghost', type: 'lap', gateIndex: 0 },
        { vehicleId: 'player', type: 'checkpoint', gateIndex: 2 },
      ],
      10000,
      3,
    );

    expect(finished).toEqual([]);
    expect(vehicle.lapsCompleted).toBe(0);
    expect(vehicle.lapTimesMs).toEqual([]);
    expect(vehicle.currentLapStartMs).toBe(0);
    expect(completed).toEqual([]);
  });

  it('records validated cumulative lap times, increments laps and emits lap:completed', () => {
    const bus = new EventBus();
    const completed = [];
    bus.on('lap:completed', (payload) => completed.push(payload));
    const lapManager = new LapManager({ eventBus: bus });
    const vehicle = makeVehicle();
    lapManager.initVehicle(vehicle);

    const firstFinished = lapManager.handleGateEvents([lapEvent('player')], 30000, 3);
    expect(firstFinished).toEqual([]);
    expect(vehicle.lapsCompleted).toBe(1);
    expect(vehicle.lapTimesMs).toEqual([30000]);
    expect(vehicle.currentLapStartMs).toBe(30000);
    expect(vehicle.finished).toBe(false);

    // Fractional elapsed milliseconds are rounded before differencing.
    const secondFinished = lapManager.handleGateEvents([lapEvent('player')], 61500.4, 3);
    expect(secondFinished).toEqual([]);
    expect(vehicle.lapsCompleted).toBe(2);
    expect(vehicle.lapTimesMs).toEqual([30000, 31500]);
    expect(vehicle.currentLapStartMs).toBe(61500);
    expect(vehicle.finished).toBe(false);

    expect(completed).toEqual([
      { vehicleId: 'player', lapNumber: 1, lapTimeMs: 30000, isPlayer: true },
      { vehicleId: 'player', lapNumber: 2, lapTimeMs: 31500, isPlayer: true },
    ]);
  });

  it('marks the vehicle finished on its final lap and ignores later lap events', () => {
    const bus = new EventBus();
    const completed = [];
    bus.on('lap:completed', (payload) => completed.push(payload));
    const lapManager = new LapManager({ eventBus: bus });
    const player = makeVehicle('player', true);
    const rival = makeVehicle('rival-voss', false);
    lapManager.initVehicle(player);
    lapManager.initVehicle(rival);

    // Both cars complete their opening lap first.
    lapManager.handleGateEvents([lapEvent('player'), lapEvent('rival-voss')], 20000, 2);
    const finished = lapManager.handleGateEvents(
      [lapEvent('rival-voss'), lapEvent('player')],
      41000,
      2,
    );

    expect(finished).toEqual([rival, player]);
    expect(rival.finished).toBe(true);
    expect(rival.finishOrder).toBe(1);
    expect(rival.finishTimeMs).toBe(41000);
    expect(rival.lapsCompleted).toBe(2);
    expect(rival.lapTimesMs).toEqual([20000, 21000]);
    expect(player.finished).toBe(true);
    expect(player.finishOrder).toBe(2);
    expect(player.finishTimeMs).toBe(41000);
    expect(player.lapsCompleted).toBe(2);
    expect(player.lapTimesMs).toEqual([20000, 21000]);
    expect(completed.map((e) => [e.vehicleId, e.lapNumber, e.lapTimeMs, e.isPlayer])).toEqual([
      ['player', 1, 20000, true],
      ['rival-voss', 1, 20000, false],
      ['rival-voss', 2, 21000, false],
      ['player', 2, 21000, true],
    ]);

    // Further lap events for a finished car are ignored (no extra laps, no finishOrder change).
    const again = lapManager.handleGateEvents([lapEvent('rival-voss')], 60000, 2);
    expect(again).toEqual([]);
    expect(rival.lapsCompleted).toBe(2);
    expect(rival.finishOrder).toBe(1);
    expect(rival.lapTimesMs).toEqual([20000, 21000]);
    expect(completed).toHaveLength(4);

    // Another car finishing later gets the next finish order.
    const third = makeVehicle('rival-reyes', false);
    lapManager.initVehicle(third);
    third.lapsCompleted = 1;
    const finishedThird = lapManager.handleGateEvents([lapEvent('rival-reyes')], 70000, 2);
    expect(finishedThird).toEqual([third]);
    expect(third.finishOrder).toBe(3);
    expect(third.finishTimeMs).toBe(70000);
  });

  it('computes best lap helper from recorded lap times', () => {
    const lapManager = new LapManager();
    const vehicle = makeVehicle();
    lapManager.initVehicle(vehicle);
    expect(lapManager.getBestLapMs(vehicle)).toBeNull();
    lapManager.handleGateEvents([lapEvent('player')], 30000, 3);
    lapManager.handleGateEvents([lapEvent('player')], 58500, 3);
    lapManager.handleGateEvents([lapEvent('player')], 90500, 3);
    expect(lapManager.getBestLapMs(vehicle)).toBe(28500);
    expect(vehicle.finished).toBe(true);
    expect(vehicle.finishOrder).toBe(1);
  });
});
