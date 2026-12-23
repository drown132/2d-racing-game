import { describe, it, expect } from 'vitest';
import { EventBus } from '../../src/core/EventBus.js';
import { CountdownManager } from '../../src/racing/CountdownManager.js';

function collect(bus) {
  const log = [];
  for (const name of ['countdown:tick', 'race:go']) {
    bus.on(name, (payload) => log.push({ name, payload }));
  }
  return log;
}

describe('CountdownManager', () => {
  it('is idle before start and after reset', () => {
    const cm = new CountdownManager();
    expect(cm.getSnapshot()).toEqual({
      status: 'idle',
      tick: null,
      stepRemainingMs: 0,
      goRemainingMs: 0,
    });
    expect(cm.update(0.5)).toMatchObject({ status: 'idle', go: false });

    cm.start(1, 0.8, 'race-1');
    expect(cm.getSnapshot().status).toBe('counting');
    const reset = cm.reset();
    expect(reset).toEqual({ status: 'idle', tick: null, stepRemainingMs: 0, goRemainingMs: 0 });
    expect(cm.update(0.5)).toMatchObject({ status: 'idle', go: false });
  });

  it('sequences 3 -> 2 -> 1 -> GO over stepSeconds and starts the GO display timer', () => {
    const bus = new EventBus();
    const log = collect(bus);
    const cm = new CountdownManager({ eventBus: bus });

    const started = cm.start(1.0, 0.8, 'race-42');
    expect(started).toEqual({
      status: 'counting',
      tick: 3,
      stepRemainingMs: 1000,
      goRemainingMs: 0,
    });
    expect(log).toEqual([{ name: 'countdown:tick', payload: { tick: 3 } }]);

    // Halfway through the 3 tick nothing changes.
    let res = cm.update(0.5);
    expect(res).toMatchObject({ status: 'counting', tick: 3, go: false });
    expect(cm.getSnapshot().stepRemainingMs).toBeCloseTo(500, 6);

    // Exactly reaching the end of the 3 step advances to tick 2.
    res = cm.update(0.5);
    expect(res).toMatchObject({ status: 'counting', tick: 2, go: false });
    expect(cm.getSnapshot().stepRemainingMs).toBeCloseTo(1000, 6);
    expect(log.map((e) => e.name + ':' + (e.payload.tick ?? ''))).toEqual([
      'countdown:tick:3',
      'countdown:tick:2',
    ]);

    res = cm.update(1.0);
    expect(res).toMatchObject({ status: 'counting', tick: 1, go: false });
    expect(cm.getSnapshot().stepRemainingMs).toBeCloseTo(1000, 6);
    expect(cm.update(0.999).go).toBe(false);

    // Final step ends the countdown: go event emitted and GO display timer armed.
    res = cm.update(0.002);
    expect(res).toMatchObject({ status: 'go', tick: null, go: true });
    expect(cm.getSnapshot()).toMatchObject({
      status: 'go',
      tick: null,
      stepRemainingMs: 0,
      goRemainingMs: 800,
    });
    const goEvents = log.filter((e) => e.name === 'race:go');
    expect(goEvents).toEqual([{ name: 'race:go', payload: { raceId: 'race-42' } }]);
    expect(log.filter((e) => e.name === 'countdown:tick').map((e) => e.payload.tick)).toEqual([
      3, 2, 1,
    ]);

    // GO display timer counts down while racing; no second go event.
    res = cm.update(0.3);
    expect(res).toMatchObject({ status: 'go', go: false });
    expect(cm.getSnapshot().goRemainingMs).toBeCloseTo(500, 6);
    cm.update(1.0);
    expect(cm.getSnapshot().goRemainingMs).toBe(0);
    expect(log.filter((e) => e.name === 'race:go')).toHaveLength(1);
  });

  it('crosses multiple ticks inside one large update without emitting GO early', () => {
    const bus = new EventBus();
    const log = collect(bus);
    const cm = new CountdownManager({ eventBus: bus });
    cm.start(0.5, 0.4, 'race-big');

    // 1.2s = 1200ms: step 3 ends at 500, step 2 at 1000, leaves 300ms on tick 1.
    const res = cm.update(1.2);
    expect(res).toMatchObject({ status: 'counting', tick: 1, go: false });
    expect(cm.getSnapshot().stepRemainingMs).toBeCloseTo(300, 6);
    expect(log.map((e) => e.name)).toEqual([
      'countdown:tick',
      'countdown:tick',
      'countdown:tick',
    ]);
    expect(log.map((e) => e.payload.tick)).toEqual([3, 2, 1]);

    const go = cm.update(0.3);
    expect(go).toMatchObject({ status: 'go', go: true });
    expect(log.filter((e) => e.name === 'race:go')).toHaveLength(1);
  });

  it('ignores non-positive or non-finite dt', () => {
    const cm = new CountdownManager();
    cm.start(0.5, 0.5, 'race-x');
    expect(cm.update(0)).toMatchObject({ status: 'counting', tick: 3, go: false });
    expect(cm.update(-1)).toMatchObject({ status: 'counting', tick: 3, go: false });
    expect(cm.update(NaN)).toMatchObject({ status: 'counting', tick: 3, go: false });
    expect(cm.getSnapshot().stepRemainingMs).toBe(500);
  });
});
