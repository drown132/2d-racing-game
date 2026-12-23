import { describe, it, expect, vi } from 'vitest';
import { EventBus } from '../../src/core/EventBus.js';
import { GameState, GAME_STATES, ALLOWED_TRANSITIONS, canTransition } from '../../src/core/GameState.js';
import { GameLoop } from '../../src/core/GameLoop.js';
import { computeViewMetrics, worldToScreen } from '../../src/core/Renderer.js';

describe('GameState enum and transitions', () => {
  it('is frozen with exactly eleven states', () => {
    expect(GAME_STATES).toEqual([
      'LOADING',
      'MAIN_MENU',
      'MODE_SELECTION',
      'TRACK_SELECTION',
      'CAR_SELECTION',
      'GARAGE',
      'COUNTDOWN',
      'RACING',
      'PAUSED',
      'RESULTS',
      'CHAMPIONSHIP_RESULTS',
    ]);
    expect(Object.isFrozen(GameState)).toBe(true);
    expect(Object.isFrozen(GAME_STATES)).toBe(true);
    expect(GAME_STATES).toHaveLength(11);
    for (const [key, value] of Object.entries(GameState)) expect(key).toBe(value);
  });

  it('encodes the complete allowed transition table', () => {
    const expected = {
      LOADING: ['MAIN_MENU'],
      MAIN_MENU: ['MODE_SELECTION', 'TRACK_SELECTION', 'CAR_SELECTION', 'GARAGE'],
      MODE_SELECTION: ['MAIN_MENU', 'TRACK_SELECTION', 'COUNTDOWN'],
      TRACK_SELECTION: ['MODE_SELECTION', 'MAIN_MENU', 'COUNTDOWN'],
      CAR_SELECTION: ['MAIN_MENU'],
      GARAGE: ['MAIN_MENU'],
      COUNTDOWN: ['RACING', 'PAUSED'],
      RACING: ['PAUSED', 'RESULTS'],
      PAUSED: ['COUNTDOWN', 'RACING', 'MAIN_MENU'],
      RESULTS: ['COUNTDOWN', 'CHAMPIONSHIP_RESULTS', 'MAIN_MENU'],
      CHAMPIONSHIP_RESULTS: ['COUNTDOWN', 'MAIN_MENU'],
    };
    for (const from of GAME_STATES) {
      expect(Array.from(ALLOWED_TRANSITIONS[from])).toEqual(expected[from]);
      for (const to of GAME_STATES) {
        expect(canTransition(from, to)).toBe(expected[from].includes(to));
      }
    }
    expect(canTransition('NOPE', 'MAIN_MENU')).toBe(false);
    expect(canTransition('MAIN_MENU', 'NOPE')).toBe(false);
  });
});

describe('EventBus', () => {
  it('delivers events synchronously and supports off/unsubscribe', () => {
    const bus = new EventBus();
    const calls = [];
    const handler = (payload) => calls.push(payload);
    const unsubscribe = bus.on('test', handler);
    bus.emit('test', { n: 1 });
    expect(calls).toEqual([{ n: 1 }]);
    unsubscribe();
    bus.emit('test', { n: 2 });
    expect(calls).toEqual([{ n: 1 }]);
    bus.on('test', handler);
    bus.off('test', handler);
    bus.emit('test', { n: 3 });
    expect(calls).toEqual([{ n: 1 }]);
    expect(typeof bus.on('noop', () => {})).toBe('function');
  });

  it('isolates listener errors and supports clear', () => {
    const bus = new EventBus();
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const seen = [];
    bus.on('e', () => {
      throw new Error('boom');
    });
    bus.on('e', (p) => seen.push(p));
    bus.emit('e', 42);
    expect(seen).toEqual([42]);
    expect(errorSpy).toHaveBeenCalled();
    errorSpy.mockRestore();

    // Unsubscribing during emit does not corrupt the snapshot iteration.
    const calls = [];
    const unsub = bus.on('x', () => {
      calls.push('a');
      unsub();
    });
    bus.on('x', () => calls.push('b'));
    bus.emit('x');
    bus.emit('x');
    expect(calls).toEqual(['a', 'b', 'b']);
    bus.clear('x');
    bus.emit('x');
    expect(calls).toEqual(['a', 'b', 'b']);
  });
});

describe('GameLoop fixed-step determinism', () => {
  function makeLoop(overrides = {}) {
    const updateCalls = [];
    const renderCalls = [];
    const loop = new GameLoop({
      update: (dt) => updateCalls.push(dt),
      render: () => renderCalls.push(Date.now()),
      fixedStep: 1 / 120,
      maxFrameDelta: 0.05,
      maxStepsPerFrame: 6,
      ...overrides,
    });
    return { loop, updateCalls, renderCalls };
  }

  it('runs fixed steps from clamped delta and renders once per frame', () => {
    const { loop, updateCalls, renderCalls } = makeLoop();
    expect(loop.frame(1000)).toBe(0); // first frame establishes baseline
    expect(updateCalls).toHaveLength(0);
    expect(renderCalls).toHaveLength(1);

    // 16ms -> 1 step of 1/120 (8.333ms), accumulator keeps remainder.
    expect(loop.frame(1016)).toBe(1);
    expect(updateCalls).toHaveLength(1);
    expect(updateCalls[0]).toBeCloseTo(1 / 120, 10);
    expect(renderCalls).toHaveLength(2);

    // Next 16ms -> accumulated ~32ms -> 2 more steps (total 3) with remainder.
    expect(loop.frame(1032)).toBe(2);
    expect(updateCalls).toHaveLength(3);
    expect(renderCalls).toHaveLength(3);
  });

  it('clamps large frame gaps to 0.05s and caps at six steps', () => {
    const { loop, updateCalls, renderCalls } = makeLoop();
    loop.frame(0);
    const steps = loop.frame(10000);
    expect(steps).toBe(6);
    expect(updateCalls).toHaveLength(6);
    expect(renderCalls).toHaveLength(2);
    expect(loop.accumulator).toBeLessThan(1 / 120);
    // Another immediate frame at same timestamp does not run steps.
    expect(loop.frame(10000)).toBe(0);
  });

  it('ignores negative/non-finite deltas and drops excess accumulator', () => {
    const { loop, updateCalls } = makeLoop();
    loop.frame(100);
    expect(loop.frame(90)).toBe(0);
    expect(updateCalls).toHaveLength(0);
    expect(loop.frame(Number.NaN)).toBe(0);
  });

  it('replays identical frame(nowMs) timestamp sequences deterministically', () => {
    const timestamps = [0, 7, 16, 16, 33, 120, 121, 250, 251, 1000, 1004];
    const run = () => {
      const { loop, updateCalls, renderCalls } = makeLoop();
      const steps = timestamps.map((now) => loop.frame(now));
      return { steps, updateCalls: updateCalls.slice(), renders: renderCalls.length };
    };
    const first = run();
    const second = run();
    expect(second.steps).toEqual(first.steps);
    expect(second.updateCalls).toEqual(first.updateCalls);
    expect(second.renders).toBe(first.renders);
    // Same timestamp with zero delta never advances simulation state.
    expect(first.steps[3]).toBe(0);
    // A long pause is clamped to the 0.05s budget and capped at six 1/120 steps.
    expect(first.steps[9]).toBe(6);
    expect(first.updateCalls.every((dt) => dt === 1 / 120)).toBe(true);
  });

  it('start/pause/resume/stop schedule a single rAF loop without duplicates', () => {
    let pending = [];
    let nextId = 1;
    const requestFrame = (cb) => {
      const id = nextId++;
      pending.push({ id, cb });
      return id;
    };
    const cancelFrame = (id) => {
      pending = pending.filter((p) => p.id !== id);
    };
    let now = 0;
    const { loop, updateCalls } = makeLoop({ requestFrame, cancelFrame, now: () => now });
    loop.start();
    loop.start(); // duplicate start ignored
    expect(pending).toHaveLength(1);
    expect(loop.isRunning()).toBe(true);
    const first = pending.shift();
    now = 16;
    first.cb(now); // first frame establishes baseline, schedules next
    expect(pending).toHaveLength(1);
    expect(updateCalls).toHaveLength(0);
    const second = pending.shift();
    now = 32;
    second.cb(now);
    expect(updateCalls).toHaveLength(1);
    expect(pending).toHaveLength(1);

    loop.pause();
    expect(loop.isRunning()).toBe(false);
    expect(pending).toHaveLength(0);
    loop.pause(); // idempotent

    loop.resume();
    expect(loop.isRunning()).toBe(true);
    expect(pending).toHaveLength(1);
    loop.stop();
    expect(loop.isRunning()).toBe(false);
    expect(pending).toHaveLength(0);
  });
});

describe('Renderer view metrics', () => {
  it('fits the 1600x1000 world with letterboxing and caps DPR at 2', () => {
    const wide = computeViewMetrics(1920, 1080, { width: 1600, height: 1000 }, 2);
    expect(wide.scale).toBeCloseTo(1080 / 1000, 6);
    expect(wide.offsetX).toBeCloseTo((1920 - 1600 * 1.08) / 2, 6);
    expect(wide.offsetY).toBe(0);

    const ultrawide = computeViewMetrics(2560, 1440, { width: 1600, height: 1000 }, 2);
    expect(ultrawide.scale).toBeCloseTo(1.44, 6);
    expect(ultrawide.offsetY).toBe(0);

    const tall = computeViewMetrics(1280, 720, { width: 1600, height: 1000 }, 2);
    expect(tall.scale).toBeCloseTo(0.72, 6);
    expect(tall.offsetX).toBeCloseTo(64, 6);
    expect(tall.offsetY).toBe(0);

    const worldScreen = worldToScreen(tall, 800, 500);
    expect(worldScreen.x).toBeCloseTo(1280 / 2, 5);
    expect(worldScreen.y).toBeCloseTo(720 / 2, 5);

    // Metrics are independent of window.document/window in Node (dpr defaults to 1).
    expect(tall.dpr).toBe(1);
  });
});
