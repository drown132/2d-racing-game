import { test, expect } from '@playwright/test';

// T125 performance and stability coverage:
// - frame pacing sampled through the gated `?e2e=1` debug API
// - full 5-lap, 6-car autopilot circuit race
// - viewport resize with DPR-capped backing store and live rendering
// - long-run RAF responsiveness and JS heap sanity

const FIVE_LAP_SIX_CAR = {
  gameplay: {
    race: { laps: 5, aiCount: 5 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
};

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function readSnapshot(page) {
  return page.evaluate(() => window.__racingGame.getSnapshot());
}

function playerOf(snapshot) {
  expect(snapshot.race).toBeTruthy();
  const player = snapshot.race.vehicles.find((vehicle) => vehicle.isPlayer);
  expect(player).toBeTruthy();
  return player;
}

async function boot(page) {
  await page.addInitScript((value) => {
    window.__RACE_TEST_OVERRIDES__ = value;
  }, FIVE_LAP_SIX_CAR);
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('screen-main-menu')).toBeVisible();
  await page.evaluate(() => {
    window.__racingGame.test.setPlayerAutopilot(true);
  });
  const snapshot = await readSnapshot(page);
  expect(snapshot.autopilot).toBe(true);
}

async function startFiveLapCircuit(page) {
  await page.getByTestId('main-play').click();
  await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
  await page.getByTestId('mode-circuit-select').click();
  await expect(page.getByTestId('screen-track-selection')).toBeVisible();
  await page.getByTestId('track-card-industrial-circuit').click();
  await expect(page.getByTestId('track-start')).toBeEnabled();
  await page.getByTestId('track-start').click();
  await expect(page.getByTestId('screen-track-selection')).toBeHidden();
  await expect(page.getByTestId('game-view')).toBeVisible();
  await page.waitForFunction(
    () => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return (
        snapshot?.state === 'RACING' &&
        snapshot?.race?.status === 'racing' &&
        (snapshot.race.elapsedMs || 0) > 100
      );
    },
    null,
    { timeout: 25000 },
  );
  return readSnapshot(page);
}

function assertPerfShape(sample, expectedFrames) {
  expect(sample.frames).toBe(expectedFrames);
  expect(Number.isFinite(sample.averageMs)).toBe(true);
  expect(Number.isFinite(sample.p95Ms)).toBe(true);
  expect(Number.isFinite(sample.fps)).toBe(true);
  expect(sample.averageMs).toBeGreaterThan(0);
  expect(sample.p95Ms).toBeGreaterThan(0);
  expect(sample.fps).toBeCloseTo(1000 / sample.averageMs, 5);
}

// Hardware-tolerant bounds: desktop GPUs should hold ~60 FPS, while headless
// software rendering is allowed a wider floor without hiding real stalls.
function assertSmooth(
  sample,
  label,
  { maxAverageMs = 50, maxP95Ms = 250, minFps = 20 } = {},
) {
  expect(
    sample.averageMs,
    `${label}: average frame time ${sample.averageMs.toFixed(2)}ms exceeds ${maxAverageMs}ms`,
  ).toBeLessThan(maxAverageMs);
  expect(
    sample.p95Ms,
    `${label}: p95 frame time ${sample.p95Ms.toFixed(2)}ms exceeds ${maxP95Ms}ms`,
  ).toBeLessThan(maxP95Ms);
  expect(sample.fps, `${label}: fps ${sample.fps.toFixed(1)} below floor`).toBeGreaterThan(minFps);
}

async function canvasStats(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('game-canvas');
    const rect = canvas.getBoundingClientRect();
    const ctx = canvas.getContext('2d');
    const colours = new Set();
    for (let gy = 0; gy < 4; gy += 1) {
      for (let gx = 0; gx < 4; gx += 1) {
        const sx = Math.floor(((gx + 0.5) / 4) * Math.max(1, canvas.width - 8));
        const sy = Math.floor(((gy + 0.5) / 4) * Math.max(1, canvas.height - 8));
        const data = ctx.getImageData(sx, sy, 8, 8).data;
        for (let i = 0; i < data.length; i += 4) {
          colours.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
        }
      }
    }
    const rawDpr = Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
    const dpr = Math.max(0.5, Math.min(2, rawDpr || 1));
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      backingWidth: canvas.width,
      backingHeight: canvas.height,
      expectedBackingWidth: Math.round(window.innerWidth * dpr),
      expectedBackingHeight: Math.round(window.innerHeight * dpr),
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      distinctColours: colours.size,
    };
  });
}

test.describe('Performance and stability (T125)', () => {
  test('5-lap 6-car race holds frame pacing, survives resize and stays responsive with bounded memory', async ({
    page,
  }) => {
    test.setTimeout(300000);
    const errors = collectErrors(page);
    await boot(page);

    // Gated debug API remains exactly the contracted surface.
    const apiShape = await page.evaluate(() => ({
      topLevel: Object.keys(window.__racingGame).sort(),
      test: Object.keys(window.__racingGame.test).sort(),
    }));
    expect(apiShape.topLevel).toEqual(['getSnapshot', 'getState', 'test']);
    expect(apiShape.test).toEqual(['getPerfSample', 'setPlayerAutopilot']);

    const started = await startFiveLapCircuit(page);
    expect(started.race.mode).toBe('circuit');
    expect(started.race.trackId).toBe('industrial-circuit');
    expect(started.race.laps).toBe(5);
    expect(started.race.vehicles).toHaveLength(6);
    expect(started.race.vehicles.filter((vehicle) => vehicle.isAI)).toHaveLength(5);
    expect(started.race.vehicles.filter((vehicle) => vehicle.isPlayer)).toHaveLength(1);
    expect(started.autopilot).toBe(true);

    // ---- 1280x720 frame pacing during the live race ----
    const baseline = await page.evaluate(() =>
      window.__racingGame.test.getPerfSample(120),
    );
    assertPerfShape(baseline, 120);
    assertSmooth(baseline, '1280x720 baseline', { maxAverageMs: 50, maxP95Ms: 250 });

    const atBase = await canvasStats(page);
    expect(atBase.innerWidth).toBe(1280);
    expect(atBase.innerHeight).toBe(720);
    expect(atBase.width).toBe(1280);
    expect(atBase.height).toBe(720);
    expect(atBase.left).toBe(0);
    expect(atBase.top).toBe(0);
    expect(atBase.backingWidth).toBe(atBase.expectedBackingWidth);
    expect(atBase.backingHeight).toBe(atBase.expectedBackingHeight);
    expect(atBase.backingWidth).toBeLessThanOrEqual(2560);
    expect(atBase.backingHeight).toBeLessThanOrEqual(1440);
    expect(atBase.scrollWidth).toBeLessThanOrEqual(atBase.innerWidth);
    expect(atBase.scrollHeight).toBeLessThanOrEqual(atBase.innerHeight);
    expect(atBase.distinctColours).toBeGreaterThan(6);

    // ---- Resize handling: larger viewport, DPR-capped backing store ----
    const beforeResize = await readSnapshot(page);
    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.waitForFunction(
      () => {
        const canvas = document.getElementById('game-canvas');
        if (!canvas) return false;
        const rawDpr = Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
        const dpr = Math.max(0.5, Math.min(2, rawDpr || 1));
        return (
          canvas.width === Math.round(window.innerWidth * dpr) &&
          canvas.height === Math.round(window.innerHeight * dpr)
        );
      },
      null,
      { timeout: 8000 },
    );
    await page.waitForTimeout(300);

    const atWide = await canvasStats(page);
    expect(atWide.innerWidth).toBe(2560);
    expect(atWide.innerHeight).toBe(1440);
    expect(atWide.width).toBe(2560);
    expect(atWide.height).toBe(1440);
    expect(atWide.backingWidth).toBe(atWide.expectedBackingWidth);
    expect(atWide.backingHeight).toBe(atWide.expectedBackingHeight);
    // DPR is capped at 2, so the backing store never exceeds 2560x1440.
    expect(atWide.backingWidth).toBeLessThanOrEqual(5120);
    expect(atWide.backingHeight).toBeLessThanOrEqual(2880);
    expect(atWide.scrollWidth).toBeLessThanOrEqual(atWide.innerWidth);
    expect(atWide.scrollHeight).toBeLessThanOrEqual(atWide.innerHeight);
    expect(atWide.distinctColours).toBeGreaterThan(6);

    const wideSample = await page.evaluate(() =>
      window.__racingGame.test.getPerfSample(90),
    );
    assertPerfShape(wideSample, 90);
    assertSmooth(wideSample, '2560x1440 wide', {
      maxAverageMs: 65,
      maxP95Ms: 300,
      minFps: 15,
    });
    const afterWide = await readSnapshot(page);
    expect(afterWide.state).toBe('RACING');
    expect(afterWide.race.elapsedMs).toBeGreaterThan(beforeResize.race.elapsedMs);
    expect(
      playerOf(afterWide).lapsCompleted * 1e9 + playerOf(afterWide).raceProgress,
    ).not.toBe(
      playerOf(beforeResize).lapsCompleted * 1e9 + playerOf(beforeResize).raceProgress,
    );

    // Shrink back and confirm the canvas and simulation keep running.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForFunction(
      () => {
        const canvas = document.getElementById('game-canvas');
        const rawDpr = Number.isFinite(window.devicePixelRatio) ? window.devicePixelRatio : 1;
        const dpr = Math.max(0.5, Math.min(2, rawDpr || 1));
        return (
          !!canvas &&
          canvas.width === Math.round(window.innerWidth * dpr) &&
          canvas.height === Math.round(window.innerHeight * dpr)
        );
      },
      null,
      { timeout: 8000 },
    );
    await page.waitForTimeout(250);
    const shrunk = await canvasStats(page);
    expect(shrunk.innerWidth).toBe(1280);
    expect(shrunk.innerHeight).toBe(720);
    expect(shrunk.width).toBe(1280);
    expect(shrunk.height).toBe(720);
    expect(shrunk.backingWidth).toBe(shrunk.expectedBackingWidth);
    expect(shrunk.backingHeight).toBe(shrunk.expectedBackingHeight);
    expect(shrunk.distinctColours).toBeGreaterThan(6);

    const afterShrinkSample = await page.evaluate(() =>
      window.__racingGame.test.getPerfSample(60),
    );
    assertPerfShape(afterShrinkSample, 60);
    assertSmooth(afterShrinkSample, '1280x720 after resize', {
      maxAverageMs: 55,
      maxP95Ms: 250,
    });

    // ---- Long-run RAF / memory sanity while the 5-lap race continues ----
    const elapsedBeforeLongRun = (await readSnapshot(page)).race.elapsedMs;
    const longRun = await page.evaluate(async () => {
      const memory = performance.memory || null;
      const memoryBefore = memory ? memory.usedJSHeapSize : null;
      const samples = [];
      for (let i = 0; i < 2; i += 1) {
        samples.push(await window.__racingGame.test.getPerfSample(180));
      }
      const memoryAfter = memory ? memory.usedJSHeapSize : null;
      return { memoryBefore, memoryAfter, samples };
    });
    for (const sample of longRun.samples) {
      assertPerfShape(sample, 180);
      assertSmooth(sample, 'long-run RAF', {
        maxAverageMs: 65,
        maxP95Ms: 300,
        minFps: 15,
      });
    }
    if (longRun.memoryBefore !== null && longRun.memoryAfter !== null) {
      expect(Number.isFinite(longRun.memoryBefore)).toBe(true);
      expect(Number.isFinite(longRun.memoryAfter)).toBe(true);
      expect(longRun.memoryAfter).toBeLessThan(768 * 1024 * 1024);
      expect(longRun.memoryAfter - longRun.memoryBefore).toBeLessThan(128 * 1024 * 1024);
    }
    const afterLongRun = await readSnapshot(page);
    expect(afterLongRun.race.elapsedMs).toBeGreaterThan(elapsedBeforeLongRun);

    // ---- Finish the full 5-lap, 6-car race ----
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        return (
          snapshot.state === 'RESULTS' &&
          snapshot.race?.status === 'finished' &&
          !!snapshot.lastResult
        );
      },
      null,
      { timeout: 240000, polling: 300 },
    );
    await expect(page.getByTestId('screen-results')).toBeVisible();
    const finished = await readSnapshot(page);
    expect(finished.lastResult.mode).toBe('circuit');
    expect(finished.lastResult.trackId).toBe('industrial-circuit');
    expect(finished.lastResult.laps).toBe(5);
    expect(finished.lastResult.standings).toHaveLength(6);
    expect(playerOf(finished).lapsCompleted).toBe(5);
    expect(Number.isFinite(playerOf(finished).finishTimeMs)).toBe(true);

    // Responsiveness after the full race is still healthy and no errors occurred.
    const postRace = await page.evaluate(async () => {
      const start = performance.now();
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      return performance.now() - start;
    });
    expect(Number.isFinite(postRace)).toBe(true);
    expect(errors).toEqual([]);
  });
});
