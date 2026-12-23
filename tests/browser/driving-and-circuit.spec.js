import { test, expect } from '@playwright/test';
import config from '../../src/config/index.js';
import { TrackManager } from '../../src/tracks/TrackManager.js';
import { TrackCollision } from '../../src/tracks/TrackCollision.js';

const NO_NEXT_TRACK_REASON =
  'No next unlocked track — unlock another track or return to the menu.';
const FAST_SIX_CAR = {
  gameplay: {
    race: { laps: 1, aiCount: 5 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
};
const FAST_SOLO = {
  gameplay: {
    race: { laps: 1, aiCount: 0 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
};
const PAUSE_OVERRIDES = {
  gameplay: {
    race: { laps: 1, aiCount: 5 },
    countdown: { stepSeconds: 0.2, goDisplaySeconds: 0.2 },
  },
};

const HUD_REGIONS = {
  topLeft: { xMin: 0, xMax: 420, yMin: 0, yMax: 140 },
  topCenter: { xMin: 420, xMax: 860, yMin: 0, yMax: 140 },
  topRight: { xMin: 860, xMax: 1280, yMin: 0, yMax: 140 },
  bottomLeft: { xMin: 0, xMax: 460, yMin: 540, yMax: 720 },
  bottomRight: { xMin: 860, xMax: 1280, yMin: 540, yMax: 720 },
  center: { xMin: 420, xMax: 860, yMin: 220, yMax: 500 },
};

const ACHIEVEMENT_LABELS = {
  win: 'Race Winner',
  podium: 'Podium Finish',
  'clean-race': 'Clean Race',
  'new-track-record': 'New Track Record',
  'new-lap-record': 'New Personal Best Lap',
  'championship-complete': 'Championship Complete',
};

function formatTimeMs(ms) {
  const total = Math.max(0, Math.round(Number(ms)));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

function ordinalOf(n) {
  if (n === 1) return '1st';
  if (n === 2) return '2nd';
  if (n === 3) return '3rd';
  return `${n}th`;
}

function hasHudText(calls, pattern, region) {
  return calls.some(
    (call) =>
      call.canvasId === 'game-canvas' &&
      pattern.test(call.text) &&
      call.x >= region.xMin &&
      call.x <= region.xMax &&
      call.y >= region.yMin &&
      call.y <= region.yMax,
  );
}

async function installCanvasTextRecorder(page) {
  await page.addInitScript(() => {
    window.__hudDrawCalls = [];
    const proto = CanvasRenderingContext2D.prototype;
    const original = proto.fillText;
    proto.fillText = function patchedFillText(text, x, y, ...rest) {
      try {
        const calls = window.__hudDrawCalls;
        calls.push({
          text: String(text),
          x,
          y,
          font: this.font || '',
          align: this.textAlign || 'start',
          canvasId: (this.canvas && this.canvas.id) || '',
        });
        if (calls.length > 4000) calls.splice(0, 2000);
      } catch {
        /* diagnostic only */
      }
      return original.call(this, text, x, y, ...rest);
    };
  });
}

async function sampleHudTexts(page, waitMs = 140) {
  await page.evaluate(() => {
    if (Array.isArray(window.__hudDrawCalls)) window.__hudDrawCalls.length = 0;
  });
  await page.waitForTimeout(waitMs);
  return page.evaluate(() => (Array.isArray(window.__hudDrawCalls) ? window.__hudDrawCalls.slice() : []));
}

const trackManager = new TrackManager();
const industrial = trackManager.getBuiltTrack('industrial-circuit');
const trackCollision = new TrackCollision(industrial);
const CAR_RADIUS = 15;
const ROAD_LIMIT = industrial.roadWidth / 2 - CAR_RADIUS + 0.75;

const FAST_COUNTDOWN = {
  gameplay: {
    race: { laps: 1, aiCount: 0 },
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

async function bootWithOverrides(page, overrides) {
  await installCanvasTextRecorder(page);
  if (overrides) {
    await page.addInitScript((value) => {
      window.__RACE_TEST_OVERRIDES__ = value;
    }, overrides);
  }
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('screen-main-menu')).toBeVisible();
}

async function openIndustrialCircuit(page, { difficulty = null } = {}) {
  await page.getByTestId('main-play').click();
  await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
  if (difficulty) {
    await page.getByTestId(`mode-difficulty-${difficulty}`).click();
    await expect(page.getByTestId(`mode-difficulty-${difficulty}`)).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  }
  await page.getByTestId('mode-circuit-select').click();
  await expect(page.getByTestId('screen-track-selection')).toBeVisible();
  await page.getByTestId('track-card-industrial-circuit').click();
  await expect(page.getByTestId('track-start')).toBeEnabled();
}

async function launchCircuitAndWaitForRacing(page, { difficulty = null } = {}) {
  await openIndustrialCircuit(page, { difficulty });
  await page.getByTestId('track-start').click();
  await expect(page.getByTestId('screen-track-selection')).toBeHidden();
  await expect(page.getByTestId('game-view')).toBeVisible();
  await page.waitForFunction(
    () => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return snapshot?.state === 'RACING' && snapshot?.race?.status === 'racing';
    },
    null,
    { timeout: 20000 },
  );
  return readSnapshot(page);
}

async function waitForResults(page, timeout = 90000) {
  await page.waitForFunction(
    () => {
      const snapshot = window.__racingGame.getSnapshot();
      return (
        snapshot.state === 'RESULTS' &&
        snapshot.lastResult &&
        snapshot.race?.status === 'finished'
      );
    },
    null,
    { timeout },
  );
  await expect(page.getByTestId('screen-results')).toBeVisible();
  return readSnapshot(page);
}

function assertVehiclesFrozen(beforeSnap, afterSnap) {
  expect(afterSnap.race.elapsedMs).toBe(0);
  expect(afterSnap.race.status).toBe('countdown');
  expect(afterSnap.race.vehicles).toHaveLength(beforeSnap.race.vehicles.length);
  beforeSnap.race.vehicles.forEach((beforeVehicle, index) => {
    const afterVehicle = afterSnap.race.vehicles[index];
    expect(afterVehicle.id).toBe(beforeVehicle.id);
    expect(afterVehicle.x).toBeCloseTo(beforeVehicle.x, 6);
    expect(afterVehicle.y).toBeCloseTo(beforeVehicle.y, 6);
    expect(afterVehicle.angle).toBeCloseTo(beforeVehicle.angle, 6);
    expect(afterVehicle.speed).toBe(0);
    expect(afterVehicle.controls).toMatchObject({ throttle: 0, brake: 0, steer: 0, nitro: false });
  });
}

async function assertCircuitVisible(page, width, height) {
  const layout = await page.evaluate(() => {
    const canvas = document.getElementById('game-canvas');
    const rect = canvas.getBoundingClientRect();
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
      scrollWidth: document.documentElement.scrollWidth,
      scrollHeight: document.documentElement.scrollHeight,
      backingWidth: canvas.width,
      backingHeight: canvas.height,
    };
  });
  expect(layout.innerWidth).toBe(width);
  expect(layout.innerHeight).toBe(height);
  expect(layout.left).toBe(0);
  expect(layout.top).toBe(0);
  expect(layout.width).toBe(width);
  expect(layout.height).toBe(height);
  expect(layout.backingWidth).toBeGreaterThanOrEqual(width);
  expect(layout.backingHeight).toBeGreaterThanOrEqual(height);
  expect(layout.scrollWidth).toBeLessThanOrEqual(width);
  expect(layout.scrollHeight).toBeLessThanOrEqual(height);

  // Fit-contain projection of the 1600x1000 world must lie wholly inside the viewport,
  // and every centreline sample of the circuit must fall inside the viewport.
  const world = industrial.world;
  const scale = Math.min(width / world.width, height / world.height);
  const offsetX = (width - world.width * scale) / 2;
  const offsetY = (height - world.height * scale) / 2;
  expect(offsetX).toBeGreaterThanOrEqual(0);
  expect(offsetY).toBeGreaterThanOrEqual(0);
  expect(offsetX + world.width * scale).toBeLessThanOrEqual(width + 1e-6);
  expect(offsetY + world.height * scale).toBeLessThanOrEqual(height + 1e-6);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const sample of industrial.samples) {
    const px = offsetX + sample.x * scale;
    const py = offsetY + sample.y * scale;
    if (px < minX) minX = px;
    if (px > maxX) maxX = px;
    if (py < minY) minY = py;
    if (py > maxY) maxY = py;
  }
  expect(minX).toBeGreaterThanOrEqual(0);
  expect(minY).toBeGreaterThanOrEqual(0);
  expect(maxX).toBeLessThanOrEqual(width);
  expect(maxY).toBeLessThanOrEqual(height);
  // The circuit covers a substantial part of the viewport at both resolutions.
  expect(maxX - minX).toBeGreaterThan(width * 0.45);
  expect(maxY - minY).toBeGreaterThan(height * 0.45);

  const rendered = await page.evaluate(() => {
    const canvas = document.getElementById('game-canvas');
    const ctx = canvas.getContext('2d');
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const seen = new Set();
    const step = Math.max(1, Math.floor(data.length / 4 / 4000));
    for (let i = 0; i < data.length; i += 4 * step) {
      seen.add(`${data[i]},${data[i + 1]},${data[i + 2]}`);
    }
    return { distinct: seen.size };
  });
  expect(rendered.distinct).toBeGreaterThan(4);
}

async function startIndustrialCircuit(page) {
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
      return snapshot?.state === 'RACING' && snapshot?.race?.status === 'racing';
    },
    null,
    { timeout: 20000 },
  );
}

async function readSnapshot(page) {
  return page.evaluate(() => window.__racingGame.getSnapshot());
}

// Keyboard pure-pursuit driver along the centreline, for both forward and
// reverse travel. Stops as soon as shouldStop(player, nearest, snapshot) is
// true and always releases every key it pressed.
async function driveAlongTrack(page, { reverse = false, shouldStop, timeoutMs = 30000 }) {
  const held = {};
  const deadline = Date.now() + timeoutMs;
  const speedLimit = reverse ? 85 : 150;
  const lookAhead = reverse ? 60 : 95;
  try {
    while (Date.now() < deadline) {
      const snapshot = await readSnapshot(page);
      const player = playerOf(snapshot);
      const nearest = trackCollision.nearestCenterlinePoint(player.x, player.y);
      if (shouldStop(player, nearest, snapshot)) return true;

      // First scrub off any motion in the opposite direction without steering
      // (steering is inverted while reversing, so only steer once aligned).
      if (reverse && player.vLong > 1.5) {
        await setHeld(page, 'ArrowRight', false, held);
        await setHeld(page, 'ArrowLeft', false, held);
        await setHeld(page, 'KeyW', false, held);
        await setHeld(page, 'KeyS', true, held);
        await page.waitForTimeout(25);
        continue;
      }
      if (!reverse && player.vLong < -1.5) {
        await setHeld(page, 'ArrowRight', false, held);
        await setHeld(page, 'ArrowLeft', false, held);
        await setHeld(page, 'KeyS', false, held);
        await setHeld(page, 'KeyW', true, held);
        await page.waitForTimeout(25);
        continue;
      }

      const sign = reverse ? -1 : 1;
      const target = pointAtArc(nearest.arcLength + sign * lookAhead);
      const travelHeading = Math.atan2(target.y - player.y, target.x - player.x);
      const desiredHeading = reverse ? travelHeading + Math.PI : travelHeading;
      const error = normalizeAngle(desiredHeading - player.angle);
      const steerSignal = reverse ? -error : error;
      const steerRight = steerSignal > 0.05;
      const steerLeft = steerSignal < -0.05;
      const travelSpeed = reverse ? -player.vLong : player.vLong;
      const tooFast =
        travelSpeed > speedLimit || (Math.abs(error) > 0.35 && travelSpeed > speedLimit * 0.65);

      await setHeld(page, 'ArrowRight', steerRight, held);
      await setHeld(page, 'ArrowLeft', steerLeft, held);
      if (reverse) {
        await setHeld(page, 'KeyW', false, held);
        await setHeld(page, 'KeyS', !tooFast, held);
      } else {
        await setHeld(page, 'KeyS', tooFast, held);
        await setHeld(page, 'KeyW', !tooFast, held);
      }
      await page.waitForTimeout(40);
    }
    return false;
  } finally {
    await releaseAll(page, held);
  }
}

function scaleRegion(region, factor) {
  return {
    xMin: region.xMin * factor,
    xMax: region.xMax * factor,
    yMin: region.yMin * factor,
    yMax: region.yMax * factor,
  };
}

function playerOf(snapshot) {
  expect(snapshot.race).toBeTruthy();
  const player = snapshot.race.vehicles.find((vehicle) => vehicle.isPlayer);
  expect(player).toBeTruthy();
  return player;
}

function pointAtArc(arc) {
  const samples = industrial.samples;
  const lapLength = industrial.lapLength;
  const normalized = ((arc % lapLength) + lapLength) % lapLength;
  const ds = lapLength / samples.length;
  const exact = normalized / ds;
  const i0 = Math.floor(exact) % samples.length;
  const i1 = (i0 + 1) % samples.length;
  const f = exact - Math.floor(exact);
  const a = samples[i0];
  const b = samples[i1];
  let tx = a.tangentX + (b.tangentX - a.tangentX) * f;
  let ty = a.tangentY + (b.tangentY - a.tangentY) * f;
  const len = Math.hypot(tx, ty) || 1;
  tx /= len;
  ty /= len;
  return {
    x: a.x + (b.x - a.x) * f,
    y: a.y + (b.y - a.y) * f,
    tangentX: tx,
    tangentY: ty,
  };
}

function normalizeAngle(angle) {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

async function setHeld(page, code, held, state) {
  if (state[code] === held) return;
  state[code] = held;
  if (held) await page.keyboard.down(code);
  else await page.keyboard.up(code);
}

async function releaseAll(page, state) {
  for (const code of Object.keys(state)) {
    if (state[code]) {
      state[code] = false;
      await page.keyboard.up(code).catch(() => {});
    }
  }
}

// Simple keyboard pursuit driver: follows the centerline and, near the target
// obstacle arc, hugs the outer edge so the car clips the protruding obstacle.
async function driveIntoObstacle(page, obstacle, timeoutMs = 45000) {
  const obstaclePoint = trackCollision.nearestCenterlinePoint(obstacle.x, obstacle.y);
  const obstacleArc = obstaclePoint.arcLength;
  const held = {};
  const deadline = Date.now() + timeoutMs;
  await setHeld(page, 'KeyW', true, held);

  try {
    while (Date.now() < deadline) {
      const snapshot = await readSnapshot(page);
      const player = playerOf(snapshot);
      if (player.collisions && player.collisions.obstacle > 0) return true;

      const nearest = trackCollision.nearestCenterlinePoint(player.x, player.y);
      const toObstacle = Math.hypot(obstacle.x - player.x, obstacle.y - player.y);
      const arcAhead = ((obstacleArc - nearest.arcLength) % industrial.lapLength + industrial.lapLength) %
        industrial.lapLength;
      const approaching = arcAhead < 300 || arcAhead > industrial.lapLength - 140;

      let target;
      if (toObstacle < 130) {
        target = { x: obstacle.x, y: obstacle.y };
      } else {
        const lookAhead = 95 + Math.min(85, player.speed * 0.3);
        const ahead = pointAtArc(nearest.arcLength + lookAhead);
        const bias = approaching ? 54 : 0;
        target = {
          x: ahead.x - ahead.tangentY * bias,
          y: ahead.y + ahead.tangentX * bias,
        };
      }

      const desired = Math.atan2(target.y - player.y, target.x - player.x);
      const error = normalizeAngle(desired - player.angle);
      const steerRight = error > 0.05;
      const steerLeft = error < -0.05;
      const tooFast = player.speed > 185 || (Math.abs(error) > 0.35 && player.speed > 120);

      await setHeld(page, 'ArrowRight', steerRight, held);
      await setHeld(page, 'ArrowLeft', steerLeft, held);
      await setHeld(page, 'KeyW', !tooFast, held);
      await setHeld(page, 'ArrowDown', tooFast, held);
      await page.waitForTimeout(60);
    }
  } finally {
    await releaseAll(page, held);
  }
  return false;
}

test.describe('US1 driving and Industrial Circuit', () => {
  test('starts Industrial Circuit from the visible Play path and drives with W and Arrow keys', async ({
    page,
  }) => {
    const errors = collectErrors(page);
    await bootWithOverrides(page, FAST_COUNTDOWN);
    await startIndustrialCircuit(page);

    const initial = await readSnapshot(page);
    expect(initial.state).toBe('RACING');
    expect(initial.race.mode).toBe('circuit');
    expect(initial.race.trackId).toBe('industrial-circuit');
    expect(initial.race.aiCount).toBe(0);
    expect(initial.race.vehicles).toHaveLength(1);
    expect(initial.race.status).toBe('racing');
    expect(initial.race.countdown).toMatchObject({ status: 'go' });

    const startPlayer = playerOf(initial);
    expect(startPlayer.speed).toBe(0);
    expect(startPlayer.controls).toMatchObject({ throttle: 0, brake: 0, steer: 0 });
    expect(startPlayer.nitro.energy).toBe(startPlayer.nitro.capacity);
    const startPos = { x: startPlayer.x, y: startPlayer.y };

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(650);
    const driving = playerOf(await readSnapshot(page));
    expect(driving.controls.throttle).toBe(1);
    expect(driving.speed).toBeGreaterThan(40);
    expect(driving.vLong).toBeGreaterThan(40);
    expect(Math.hypot(driving.x - startPos.x, driving.y - startPos.y)).toBeGreaterThan(20);

    await page.keyboard.up('KeyW');
    await page.waitForTimeout(120);
    const released = playerOf(await readSnapshot(page));
    expect(released.controls.throttle).toBe(0);
    const speedAtRelease = released.speed;
    await page.waitForTimeout(250);
    const coasting = playerOf(await readSnapshot(page));
    expect(coasting.speed).toBeLessThan(speedAtRelease);

    await page.keyboard.down('ArrowUp');
    await page.waitForTimeout(300);
    const reaccelerated = playerOf(await readSnapshot(page));
    expect(reaccelerated.controls.throttle).toBe(1);
    expect(reaccelerated.speed).toBeGreaterThan(coasting.speed + 15);
    await page.keyboard.up('ArrowUp');

    expect(errors).toEqual([]);
  });

  test('steers progressively, brakes, reverses and accepts simultaneous inputs', async ({ page }) => {
    const errors = collectErrors(page);
    await bootWithOverrides(page, FAST_COUNTDOWN);
    await startIndustrialCircuit(page);

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(450);
    const beforeTurn = playerOf(await readSnapshot(page));

    await page.keyboard.down('KeyD');
    await page.waitForTimeout(220);
    const turning = playerOf(await readSnapshot(page));
    expect(turning.controls.steer).toBe(1);
    expect(turning.angle).toBeGreaterThan(beforeTurn.angle + 0.04);
    await page.keyboard.up('KeyD');

    // Simultaneous throttle + left steer + nitro are all registered.
    await page.keyboard.down('KeyA');
    await page.keyboard.down('Space');
    await page.waitForTimeout(90);
    const combo = playerOf(await readSnapshot(page));
    expect(combo.controls).toMatchObject({ throttle: 1, brake: 0, steer: -1, nitro: true });
    await page.keyboard.up('Space');
    await page.keyboard.up('KeyA');

    // Brake to a stop, then keep holding to engage reverse.
    await page.keyboard.up('KeyW');
    await page.keyboard.down('KeyS');
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        const player = snapshot.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
        // Forward speed decelerates in ~10 px/s steps per frame, so waiting for
        // an exact near-zero sample can skip past the zero crossing; <= 2
        // captures the stop/reverse transition on the first frame past zero.
        return player && player.vLong <= 2;
      },
      null,
      { timeout: 8000 },
    );
    const stopped = playerOf(await readSnapshot(page));

    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        const player = snapshot.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
        return player && player.vLong < -15;
      },
      null,
      { timeout: 8000 },
    );
    await page.waitForTimeout(250);
    const reversing = playerOf(await readSnapshot(page));
    expect(reversing.controls.brake).toBe(1);
    expect(reversing.vLong).toBeLessThan(-15);
    expect(reversing.vLong).toBeGreaterThanOrEqual(-0.42 * 340 - 2);
    const along =
      (reversing.x - stopped.x) * Math.cos(reversing.angle) +
      (reversing.y - stopped.y) * Math.sin(reversing.angle);
    expect(along).toBeLessThan(-1);
    await page.keyboard.up('KeyS');

    expect(errors).toEqual([]);
  });

  test('collides with a barrier without leaving the drivable circuit', async ({ page }) => {
    const errors = collectErrors(page);
    await bootWithOverrides(page, FAST_COUNTDOWN);
    await startIndustrialCircuit(page);

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(250);
    await page.keyboard.down('KeyD');

    let hitBarrier = false;
    const deadline = Date.now() + 8000;
    while (Date.now() < deadline) {
      const snapshot = await readSnapshot(page);
      const player = playerOf(snapshot);
      const nearest = trackCollision.nearestCenterlinePoint(player.x, player.y);
      expect(nearest.distance).toBeLessThanOrEqual(ROAD_LIMIT);
      expect(player.x).toBeGreaterThanOrEqual(0);
      expect(player.x).toBeLessThanOrEqual(industrial.world.width);
      expect(player.y).toBeGreaterThanOrEqual(0);
      expect(player.y).toBeLessThanOrEqual(industrial.world.height);
      if (player.collisions && player.collisions.wall > 0) {
        hitBarrier = true;
        break;
      }
      await page.waitForTimeout(50);
    }

    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');
    expect(hitBarrier).toBe(true);
    const final = playerOf(await readSnapshot(page));
    expect(final.collisions.wall).toBeGreaterThan(0);
    expect(trackCollision.nearestCenterlinePoint(final.x, final.y).distance).toBeLessThanOrEqual(
      ROAD_LIMIT,
    );

    expect(errors).toEqual([]);
  });

  test('collides with a track obstacle while following the circuit', async ({ page }) => {
    const errors = collectErrors(page);
    await bootWithOverrides(page, FAST_COUNTDOWN);
    await startIndustrialCircuit(page);

    const obstacle = industrial.obstacles[0];
    const hit = await driveIntoObstacle(page, obstacle);
    const snapshot = await readSnapshot(page);
    const player = playerOf(snapshot);
    expect(hit).toBe(true);
    expect(player.collisions.obstacle).toBeGreaterThan(0);
    expect(trackCollision.nearestCenterlinePoint(player.x, player.y).distance).toBeLessThanOrEqual(
      ROAD_LIMIT + 1,
    );

    expect(errors).toEqual([]);
  });

  test('resizes during a race and releases stuck keys on window blur', async ({ page }) => {
    const errors = collectErrors(page);
    await bootWithOverrides(page, FAST_COUNTDOWN);
    await startIndustrialCircuit(page);

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(450);

    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.waitForTimeout(350);
    const layout = await page.evaluate(() => {
      const canvas = document.getElementById('game-canvas');
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        clientWidth: canvas.clientWidth,
        clientHeight: canvas.clientHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
      };
    });
    expect(layout.clientWidth).toBe(layout.innerWidth);
    expect(layout.clientHeight).toBe(layout.innerHeight);
    expect(layout.scrollWidth).toBeLessThanOrEqual(layout.innerWidth);
    expect(layout.scrollHeight).toBeLessThanOrEqual(layout.innerHeight);
    const resized = await readSnapshot(page);
    expect(resized.state).toBe('RACING');
    expect(playerOf(resized).speed).toBeGreaterThan(0);

    await page.keyboard.down('KeyD');
    await page.waitForTimeout(150);
    const beforeBlur = playerOf(await readSnapshot(page));
    expect(beforeBlur.controls.throttle).toBe(1);
    expect(beforeBlur.controls.steer).toBe(1);

    await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    await page.waitForTimeout(150);
    const afterBlur = playerOf(await readSnapshot(page));
    expect(afterBlur.controls).toMatchObject({ throttle: 0, brake: 0, steer: 0, nitro: false });
    const speedAtBlur = afterBlur.speed;
    await page.waitForTimeout(450);
    const coasting = playerOf(await readSnapshot(page));
    expect(coasting.speed).toBeLessThan(speedAtBlur);

    await page.keyboard.up('KeyD').catch(() => {});
    await page.keyboard.up('KeyW').catch(() => {});
    expect(errors).toEqual([]);
  });
});

test.describe('US2 full Circuit race, results and launch timing', () => {
  test('runs a six-car grid through the default 3-2-1-GO countdown and draws every HUD region', async ({
    page,
  }) => {
    test.setTimeout(90000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, { gameplay: { race: { laps: 1, aiCount: 5 } } });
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
          snapshot?.state === 'COUNTDOWN' &&
          snapshot?.race?.countdown?.status === 'counting' &&
          snapshot?.race?.countdown?.tick === 3
        );
      },
      null,
      { timeout: 10000 },
    );

    const snap3 = await readSnapshot(page);
    expect(snap3.race.mode).toBe('circuit');
    expect(snap3.race.trackId).toBe('industrial-circuit');
    expect(snap3.race.difficulty).toBe('normal');
    expect(snap3.race.laps).toBe(1);
    expect(snap3.race.aiCount).toBe(5);
    expect(snap3.race.status).toBe('countdown');
    expect(snap3.race.elapsedMs).toBe(0);
    expect(snap3.race.vehicles).toHaveLength(6);
    expect(snap3.race.countdown).toMatchObject({ status: 'counting', tick: 3 });

    const aiCars = snap3.race.vehicles.filter((vehicle) => vehicle.isAI);
    expect(aiCars).toHaveLength(5);
    aiCars.forEach((car, index) => {
      const rival = config.economy.rivals[index];
      const slot = industrial.gridSlots[index];
      expect(car.id).toBe(rival.id);
      expect(car.rivalId).toBe(rival.id);
      expect(car.name).toBe(rival.name);
      expect(car.vehicleId).toBe(rival.vehicleId);
      expect(car.x).toBeCloseTo(slot.x, 4);
      expect(car.y).toBeCloseTo(slot.y, 4);
      expect(car.angle).toBeCloseTo(slot.angle, 4);
      expect(car.speed).toBe(0);
      expect(car.nitro.energy).toBe(0);
      expect(car.damage).toBe(0);
    });
    const gridPlayer = playerOf(snap3);
    const playerSlot = industrial.gridSlots[5];
    expect(gridPlayer.x).toBeCloseTo(playerSlot.x, 4);
    expect(gridPlayer.y).toBeCloseTo(playerSlot.y, 4);
    expect(gridPlayer.angle).toBeCloseTo(playerSlot.angle, 4);
    expect(gridPlayer.speed).toBe(0);
    expect(gridPlayer.nitro.energy).toBe(gridPlayer.nitro.capacity);
    for (const vehicle of snap3.race.vehicles) {
      expect(vehicle.speed).toBe(0);
    }

    // HUD countdown tick "3" is centred on the canvas.
    const hud3 = await sampleHudTexts(page, 140);
    expect(
      hud3.some(
        (call) =>
          call.canvasId === 'game-canvas' &&
          call.text === '3' &&
          call.align === 'center' &&
          Math.abs(call.x - 640) < 2 &&
          Math.abs(call.y - 360) < 2,
      ),
    ).toBe(true);

    for (const tick of [2, 1]) {
      await page.waitForFunction(
        (expected) => {
          const snapshot = window.__racingGame?.getSnapshot?.();
          return snapshot?.state === 'COUNTDOWN' && snapshot?.race?.countdown?.tick === expected;
        },
        tick,
        { timeout: 5000 },
      );
      const snapTick = await readSnapshot(page);
      expect(snapTick.race.status).toBe('countdown');
      expect(snapTick.race.elapsedMs).toBe(0);
      assertVehiclesFrozen(snap3, snapTick);
      const hudTick = await sampleHudTexts(page, 140);
      expect(hasHudText(hudTick, new RegExp(`^${tick}$`), HUD_REGIONS.center)).toBe(true);
    }

    // Clear the recorder just before GO so the sample only contains GO + racing HUD frames.
    await page.evaluate(() => {
      if (Array.isArray(window.__hudDrawCalls)) window.__hudDrawCalls.length = 0;
    });
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        return snapshot?.state === 'RACING' && snapshot?.race?.status === 'racing';
      },
      null,
      { timeout: 5000 },
    );
    const goSnap = await readSnapshot(page);
    expect(goSnap.race.countdown).toMatchObject({ status: 'go' });
    expect(goSnap.race.vehicles).toHaveLength(6);
    expect(goSnap.race.elapsedMs).toBeGreaterThanOrEqual(0);
    expect(goSnap.race.elapsedMs).toBeLessThan(600);
    expect(playerOf(goSnap).speed).toBe(0);

    // All DOM screens are hidden while the canvas HUD renders.
    await expect(page.locator('#ui-root .screen:visible')).toHaveCount(0);
    await expect(page.locator('#ui-root button:visible')).toHaveCount(0);
    await expect(page.getByTestId('screen-track-selection')).toBeHidden();
    await expect(page.getByTestId('screen-pause')).toBeHidden();
    await expect(page.getByTestId('screen-results')).toBeHidden();

    await page.waitForTimeout(150);
    const hudGo = await page.evaluate(() =>
      Array.isArray(window.__hudDrawCalls) ? window.__hudDrawCalls.slice() : [],
    );
    expect(hasHudText(hudGo, /^GO!$/, HUD_REGIONS.center)).toBe(true);
    expect(hasHudText(hudGo, /^POS 6\/6$/, HUD_REGIONS.topLeft)).toBe(true);
    expect(hasHudText(hudGo, /^TIME 00:0[0-2]\.\d{2}$/, HUD_REGIONS.topCenter)).toBe(true);
    expect(hasHudText(hudGo, /^LAP 1\/1$/, HUD_REGIONS.topRight)).toBe(true);
    expect(hasHudText(hudGo, /^COINS 0\s+·\s+LV 1$/, HUD_REGIONS.topRight)).toBe(true);
    expect(hasHudText(hudGo, /^NITRO$/, HUD_REGIONS.bottomLeft)).toBe(true);
    expect(hasHudText(hudGo, /^100%$/, HUD_REGIONS.bottomLeft)).toBe(true);
    expect(hasHudText(hudGo, /^\d+ KM\/H$/, HUD_REGIONS.bottomRight)).toBe(true);
    expect(hasHudText(hudGo, /^DMG 0%$/, HUD_REGIONS.bottomRight)).toBe(true);

    await page.waitForTimeout(500);
    const later = await readSnapshot(page);
    expect(later.state).toBe('RACING');
    expect(later.race.elapsedMs).toBeGreaterThan(goSnap.race.elapsedMs + 300);
    expect(later.race.vehicles.filter((vehicle) => vehicle.isAI).some((vehicle) => vehicle.speed > 5)).toBe(
      true,
    );
    expect(playerOf(later).speed).toBe(0);
    expect(errors).toEqual([]);
  });

  for (const difficulty of ['easy', 'normal', 'hard']) {
    test(`all five AI rivals finish a 1-lap race on ${difficulty} difficulty`, async ({ page }) => {
      test.setTimeout(120000);
      const errors = collectErrors(page);
      await bootWithOverrides(page, FAST_SIX_CAR);
      await openIndustrialCircuit(page, { difficulty });
      await page.getByTestId('track-start').click();
      await expect(page.getByTestId('screen-track-selection')).toBeHidden();
      await page.waitForFunction(
        () => {
          const snapshot = window.__racingGame?.getSnapshot?.();
          return snapshot?.state === 'RACING' && snapshot?.race?.status === 'racing';
        },
        null,
        { timeout: 15000 },
      );
      const start = await readSnapshot(page);
      expect(start.race.difficulty).toBe(difficulty);
      expect(start.race.laps).toBe(1);
      expect(start.race.aiCount).toBe(5);
      expect(start.race.vehicles).toHaveLength(6);
      expect(playerOf(start).isPlayer).toBe(true);

      await page.waitForFunction(
        () => {
          const snapshot = window.__racingGame?.getSnapshot?.();
          const race = snapshot?.race;
          if (!race) return false;
          const ai = race.vehicles.filter((vehicle) => vehicle.isAI);
          return ai.length === 5 && ai.every((vehicle) => vehicle.finished === true);
        },
        null,
        { timeout: 80000 },
      );

      const done = await readSnapshot(page);
      expect(done.state).toBe('RACING');
      expect(done.race.status).toBe('racing');
      const finishedAi = done.race.vehicles.filter((vehicle) => vehicle.isAI);
      expect(finishedAi).toHaveLength(5);
      expect(finishedAi.map((vehicle) => vehicle.finishOrder).sort((a, b) => a - b)).toEqual([
        1, 2, 3, 4, 5,
      ]);
      for (const car of finishedAi) {
        expect(car.finished).toBe(true);
        expect(car.lapsCompleted).toBeGreaterThanOrEqual(1);
        expect(car.lapTimesMs.length).toBeGreaterThanOrEqual(1);
        expect(car.finishTimeMs).toBeGreaterThan(0);
        expect(car.finishOrder).toBeGreaterThanOrEqual(1);
        expect(car.finishOrder).toBeLessThanOrEqual(5);
      }
      const byOrder = finishedAi.slice().sort((a, b) => a.finishOrder - b.finishOrder);
      for (let i = 1; i < byOrder.length; i += 1) {
        expect(byOrder[i].finishTimeMs).toBeGreaterThanOrEqual(byOrder[i - 1].finishTimeMs);
      }
      expect(done.race.elapsedMs).toBeGreaterThanOrEqual(byOrder[4].finishTimeMs);
      const idlePlayer = playerOf(done);
      expect(idlePlayer.finished).toBe(false);
      expect(idlePlayer.position).toBe(6);
      expect(idlePlayer.lapsCompleted).toBe(0);
      expect(errors).toEqual([]);
    });
  }

  test('rejects repeated finish-line crossings when checkpoints were skipped', async ({ page }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, FAST_SOLO);
    await launchCircuitAndWaitForRacing(page);
    const lapLength = industrial.lapLength;

    // 1. Cross the finish line forward straight from the grid (no checkpoints).
    const crossedForward = await driveAlongTrack(page, {
      shouldStop: (player, nearest) => nearest.arcLength < lapLength / 2,
      timeoutMs: 30000,
    });
    expect(crossedForward).toBe(true);
    const afterFirst = await readSnapshot(page);
    const firstPlayer = playerOf(afterFirst);
    expect(afterFirst.state).toBe('RACING');
    expect(
      trackCollision.nearestCenterlinePoint(firstPlayer.x, firstPlayer.y).arcLength,
    ).toBeLessThan(lapLength / 2);
    expect(firstPlayer.nextGateIndex).toBe(1);
    expect(firstPlayer.lapsCompleted).toBe(0);
    expect(firstPlayer.lapTimesMs).toEqual([]);
    expect(firstPlayer.finished).toBe(false);

    // 2. Reverse back behind the finish line.
    const crossedBackward = await driveAlongTrack(page, {
      reverse: true,
      shouldStop: (player, nearest) => nearest.arcLength > lapLength - 45,
      timeoutMs: 30000,
    });
    expect(crossedBackward).toBe(true);
    const behindSnap = await readSnapshot(page);
    const behind = playerOf(behindSnap);
    const behindArc = trackCollision.nearestCenterlinePoint(behind.x, behind.y).arcLength;
    expect(behindArc).toBeGreaterThan(lapLength - 200);
    expect(behindArc).toBeLessThanOrEqual(lapLength);
    expect(behind.nextGateIndex).toBe(1);
    expect(behind.lapsCompleted).toBe(0);

    // 3. Cross the finish line forward a second time: still no lap without checkpoints.
    const crossedAgain = await driveAlongTrack(page, {
      shouldStop: (player, nearest) => nearest.arcLength < lapLength / 2,
      timeoutMs: 30000,
    });
    expect(crossedAgain).toBe(true);
    const finalSnap = await readSnapshot(page);
    const finalPlayer = playerOf(finalSnap);
    const finalArc = trackCollision.nearestCenterlinePoint(finalPlayer.x, finalPlayer.y).arcLength;
    expect(finalArc).toBeLessThan(lapLength / 2);
    expect(finalPlayer.nextGateIndex).toBe(1);
    expect(finalPlayer.lapsCompleted).toBe(0);
    expect(finalPlayer.lapTimesMs).toEqual([]);
    expect(finalPlayer.finished).toBe(false);
    expect(finalSnap.state).toBe('RACING');
    expect(finalSnap.race.status).toBe('racing');
    expect(errors).toEqual([]);
  });

  test('pauses, resumes, restarts and abandons without saving unfinished progress', async ({
    page,
  }) => {
    test.setTimeout(90000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, PAUSE_OVERRIDES);
    await page.evaluate(() => window.__racingGame.test.setPlayerAutopilot(true));
    await launchCircuitAndWaitForRacing(page);
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        return snapshot?.state === 'RACING' && (snapshot.race?.elapsedMs || 0) > 800;
      },
      null,
      { timeout: 15000 },
    );
    const beforePause = await readSnapshot(page);
    const oldRaceId = beforePause.race.raceId;
    expect(oldRaceId).toBeTruthy();

    // Pause with Escape: overlay, subtitle, controls and a completely frozen race.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    await expect(
      page.getByTestId('screen-pause').getByRole('heading', { name: 'Paused' }),
    ).toBeVisible();
    await expect(page.getByTestId('pause-subtitle')).toHaveText('Circuit Racing — Industrial Circuit');
    await expect(page.getByTestId('pause-resume')).toBeVisible();
    await expect(page.getByTestId('pause-resume')).toHaveText('Resume');
    await expect(page.getByTestId('pause-restart')).toBeVisible();
    await expect(page.getByTestId('pause-restart')).toHaveText('Restart Race');
    await expect(page.getByTestId('pause-return-menu')).toBeVisible();
    await expect(page.getByTestId('pause-return-menu')).toHaveText('Return to Menu');
    await expect(page.getByTestId('pause-settings')).toBeVisible();
    await expect(page.getByTestId('pause-settings')).toHaveText('Settings');
    await expect(page.getByTestId('pause-standings')).toHaveCount(0);

    const paused1 = await readSnapshot(page);
    expect(paused1.state).toBe('PAUSED');
    expect(paused1.race.status).toBe('racing');
    expect(paused1.race.raceId).toBe(oldRaceId);
    await page.waitForTimeout(500);
    const paused2 = await readSnapshot(page);
    expect(paused2.state).toBe('PAUSED');
    expect(paused2.race.raceId).toBe(oldRaceId);
    expect(paused2.race.elapsedMs).toBe(paused1.race.elapsedMs);
    expect(paused2.race.vehicles).toHaveLength(6);
    paused1.race.vehicles.forEach((vehicle, index) => {
      const after = paused2.race.vehicles[index];
      expect(after.x).toBeCloseTo(vehicle.x, 9);
      expect(after.y).toBeCloseTo(vehicle.y, 9);
      expect(after.angle).toBeCloseTo(vehicle.angle, 9);
      expect(after.speed).toBeCloseTo(vehicle.speed, 9);
      expect(after.lapsCompleted).toBe(vehicle.lapsCompleted);
    });

    // Escape resumes the same race and the timer advances again.
    await page.keyboard.press('Escape');
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        return snapshot.state === 'RACING' && snapshot.race?.status === 'racing';
      },
      null,
      { timeout: 5000 },
    );
    await expect(page.getByTestId('screen-pause')).toBeHidden();
    await page.waitForFunction(
      (baseline) => {
        const snapshot = window.__racingGame.getSnapshot();
        return snapshot.state === 'RACING' && snapshot.race.elapsedMs > baseline + 250;
      },
      paused2.race.elapsedMs,
      { timeout: 5000 },
    );
    const resumed = await readSnapshot(page);
    expect(resumed.race.raceId).toBe(oldRaceId);
    expect(resumed.race.elapsedMs).toBeGreaterThan(paused2.race.elapsedMs + 250);

    // Restart from pause: fresh countdown, new raceId, identical setup, grid reset.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    const beforeRestart = await readSnapshot(page);
    expect(beforeRestart.state).toBe('PAUSED');
    await page.getByTestId('pause-restart').click();
    await page.waitForFunction(
      (previousId) => {
        const snapshot = window.__racingGame.getSnapshot();
        const race = snapshot.race;
        return (
          snapshot.state === 'COUNTDOWN' &&
          race &&
          race.raceId !== previousId &&
          race.status === 'countdown'
        );
      },
      oldRaceId,
      { timeout: 5000 },
    );
    const restarted = await readSnapshot(page);
    expect(restarted.state).toBe('COUNTDOWN');
    expect(restarted.race.raceId).not.toBe(oldRaceId);
    expect(restarted.race.mode).toBe('circuit');
    expect(restarted.race.trackId).toBe('industrial-circuit');
    expect(restarted.race.difficulty).toBe(beforeRestart.race.difficulty);
    expect(restarted.race.laps).toBe(1);
    expect(restarted.race.aiCount).toBe(5);
    expect(restarted.race.elapsedMs).toBe(0);
    expect(restarted.race.vehicles).toHaveLength(6);
    restarted.race.vehicles.forEach((vehicle, index) => {
      const slot = industrial.gridSlots[index < 5 ? index : 5];
      expect(vehicle.x).toBeCloseTo(slot.x, 3);
      expect(vehicle.y).toBeCloseTo(slot.y, 3);
      expect(vehicle.speed).toBe(0);
      expect(vehicle.lapsCompleted).toBe(0);
      expect(vehicle.finishOrder).toBeNull();
    });
    await expect(page.getByTestId('screen-pause')).toBeHidden();
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame.getSnapshot();
        return snapshot.state === 'RACING' && snapshot.race?.status === 'racing';
      },
      null,
      { timeout: 5000 },
    );

    // Abandon from pause: cancel keeps the race paused, confirm returns to the menu.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    const pausedBeforeAbandon = await readSnapshot(page);
    const restartRaceId = pausedBeforeAbandon.race.raceId;

    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await expect(page.getByTestId('confirm-title')).toHaveText('Abandon Race?');
    await expect(page.getByTestId('confirm-message')).toHaveText(
      'Return to the menu? This unfinished race will not award coins, XP or championship progress.',
    );
    await expect(page.getByTestId('confirm-ok')).toHaveText('Abandon');
    await expect(page.getByTestId('confirm-cancel')).toHaveText('Stay');

    await page.getByTestId('confirm-cancel').click();
    await expect(page.getByTestId('confirm-dialog')).toBeHidden();
    await page.waitForTimeout(300);
    const stillPaused = await readSnapshot(page);
    expect(stillPaused.state).toBe('PAUSED');
    expect(stillPaused.race.raceId).toBe(restartRaceId);
    expect(stillPaused.race.elapsedMs).toBe(pausedBeforeAbandon.race.elapsedMs);
    await expect(page.getByTestId('screen-pause')).toBeVisible();

    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'MAIN_MENU', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('screen-pause')).toBeHidden();
    await expect(page.getByTestId('game-canvas')).toBeVisible();
    const abandoned = await readSnapshot(page);
    expect(abandoned.state).toBe('MAIN_MENU');
    expect(abandoned.race).toBeNull();
    expect(abandoned.lastResult).toBeNull();
    expect(abandoned.save.player.coins).toBe(0);
    expect(abandoned.save.player.xp).toBe(0);
    expect(abandoned.save.player.level).toBe(1);
    expect(abandoned.save.player.totalRaces).toBe(0);
    expect(abandoned.save.transactions).toEqual([]);
    expect(abandoned.save.claimedRewards).toEqual([]);
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 0');
    expect(errors).toEqual([]);
  });

  test('settles a solo 1-lap race exactly once, retries, advances to the next unlocked track and persists after reload', async ({
    page,
  }) => {
    test.setTimeout(150000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, FAST_SOLO);
    await page.evaluate(() => window.__racingGame.test.setPlayerAutopilot(true));
    expect((await readSnapshot(page)).autopilot).toBe(true);
    await launchCircuitAndWaitForRacing(page);

    // ---- First scored solo race (Normal, Industrial, 1 lap) ----
    const snapA = await waitForResults(page, 90000);
    const resultA = snapA.lastResult;
    const raceIdA = resultA.raceId;
    expect(snapA.race.status).toBe('finished');
    expect(snapA.race.result).toEqual(resultA);
    expect(resultA.mode).toBe('circuit');
    expect(resultA.trackId).toBe('industrial-circuit');
    expect(resultA.difficulty).toBe('normal');
    expect(resultA.laps).toBe(1);
    expect(resultA.scored).toBe(true);
    expect(resultA.isUnscoredRetry).toBe(false);
    expect(resultA.championship).toBeNull();
    expect(resultA.player.position).toBe(1);
    expect(resultA.player.vehicleId).toBe('starter-gt');
    expect(resultA.player.damageAtEnd).toBe(0);
    expect(resultA.player.totalTimeMs).toBeGreaterThan(0);
    expect(resultA.player.lapTimesMs).toHaveLength(1);
    expect(Number.isInteger(resultA.player.lapTimesMs[0])).toBe(true);
    expect(resultA.player.bestLapMs).toBe(resultA.player.lapTimesMs[0]);
    expect(resultA.player.totalTimeMs).toBe(resultA.player.lapTimesMs[0]);
    expect(resultA.standings).toEqual([
      {
        competitorId: 'player',
        name: config.vehicles['starter-gt'].name,
        vehicleId: 'starter-gt',
        position: 1,
        lapsCompleted: 1,
        totalTimeMs: resultA.player.totalTimeMs,
        isPlayer: true,
      },
    ]);
    expect(resultA.achievements).toEqual(['win', 'podium', 'clean-race', 'new-track-record']);
    expect(resultA.rewards.coins).toEqual([
      { category: 'race-completion', amount: 30, refId: `race:${raceIdA}:completion` },
      { category: 'race-lap', amount: 8, refId: `race:${raceIdA}:laps` },
      { category: 'race-win', amount: 60, refId: `race:${raceIdA}:win` },
      { category: 'level-up', amount: 50, refId: 'level:2' },
    ]);
    expect(resultA.rewards.xp).toEqual([
      { category: 'race-xp', amount: 100, refId: `race:${raceIdA}:xp` },
    ]);
    expect(resultA.rewards.totalCoins).toBe(148);
    expect(resultA.rewards.totalXp).toBe(100);
    expect(resultA.levelUps).toEqual([
      {
        previousLevel: 1,
        level: 2,
        coinReward: 50,
        unlockedTracks: ['city-circuit'],
        unlockedVehicles: [],
      },
    ]);
    expect(resultA.unlocks).toEqual({ tracks: ['city-circuit'], vehicles: [] });
    expect(resultA.newRecords).toEqual([
      { trackId: 'industrial-circuit', previousBestMs: null, newBestMs: resultA.player.bestLapMs },
    ]);
    expect(resultA.nextRace).toEqual({
      available: true,
      mode: 'circuit',
      trackId: 'city-circuit',
      difficulty: 'normal',
      label: 'Next Race',
      reason: null,
    });

    // ---- Results DOM: header, summary, lap rows ----
    await expect(page.getByTestId('results-title')).toHaveText('Race Complete');
    await expect(page.getByTestId('results-subtitle')).toContainText('Industrial Circuit');
    await expect(page.getByTestId('results-subtitle')).toContainText('Circuit Racing');
    await expect(page.getByTestId('results-subtitle')).toContainText('1 lap');
    await expect(page.getByTestId('results-subtitle')).toContainText('Normal difficulty');
    await expect(page.getByTestId('results-unscored-notice')).toHaveCount(0);
    await expect(page.getByTestId('results-position')).toHaveText('1st / 1');
    await expect(page.getByTestId('results-position')).toHaveAttribute('data-value', '1');
    await expect(page.getByTestId('results-total-time')).toHaveAttribute(
      'data-ms',
      String(resultA.player.totalTimeMs),
    );
    await expect(page.getByTestId('results-total-time')).toHaveText(
      formatTimeMs(resultA.player.totalTimeMs),
    );
    await expect(page.getByTestId('results-best-lap')).toHaveAttribute(
      'data-ms',
      String(resultA.player.bestLapMs),
    );
    await expect(page.getByTestId('results-best-lap')).toHaveText(
      formatTimeMs(resultA.player.bestLapMs),
    );
    await expect(page.getByTestId('results-laps')).toBeVisible();
    await expect(page.locator('[data-testid^="results-lap-"]')).toHaveCount(1);
    await expect(page.getByTestId('results-lap-1')).toHaveAttribute(
      'data-ms',
      String(resultA.player.lapTimesMs[0]),
    );
    await expect(page.getByTestId('results-lap-1')).toHaveAttribute('data-best', 'true');
    await expect(page.getByTestId('results-lap-1')).toContainText('Lap 1');
    await expect(page.getByTestId('results-lap-1')).toContainText(
      formatTimeMs(resultA.player.lapTimesMs[0]),
    );

    // ---- Results DOM: coin and XP breakdowns ----
    await expect(page.getByTestId('results-coins-total')).toHaveText('148');
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute('data-value', '148');
    await expect(page.locator('[data-testid^="results-coin-row-"]')).toHaveCount(4);
    const expectedCoinRowsA = [
      ['race-completion', 'Race Completion', '30'],
      ['race-lap', 'Race Laps', '8'],
      ['race-win', 'Race Win', '60'],
      ['level-up', 'Level-up Reward', '50'],
    ];
    for (let i = 0; i < expectedCoinRowsA.length; i += 1) {
      const [category, label, amount] = expectedCoinRowsA[i];
      const row = page.getByTestId(`results-coin-row-${i}`);
      await expect(row).toHaveAttribute('data-category', category);
      await expect(row).toHaveAttribute('data-amount', amount);
      await expect(row).toContainText(label);
      await expect(row).toContainText(`+${amount}`);
    }
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute('data-value', '148');
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 148 coins');

    await expect(page.getByTestId('results-xp-total')).toHaveText('100');
    await expect(page.getByTestId('results-xp-total')).toHaveAttribute('data-value', '100');
    await expect(page.locator('[data-testid^="results-xp-row-"]')).toHaveCount(1);
    await expect(page.getByTestId('results-xp-row-0')).toHaveAttribute('data-category', 'race-xp');
    await expect(page.getByTestId('results-xp-row-0')).toHaveAttribute('data-amount', '100');
    await expect(page.getByTestId('results-xp-row-0')).toContainText('Race XP');
    await expect(page.getByTestId('results-xp-row-0')).toContainText('+100');

    // ---- Results DOM: level-up, unlocks, record, achievements, actions ----
    await expect(page.getByTestId('results-level-up')).toBeVisible();
    await expect(page.getByTestId('results-levelup-2')).toHaveText('Level 2 reached! +50 coins');
    await expect(page.getByTestId('results-unlocks')).toContainText('Track unlocked: City Circuit');
    await expect(page.getByTestId('results-unlocks')).not.toContainText('Vehicle unlocked');
    await expect(page.getByTestId('results-new-record')).toBeVisible();
    await expect(page.getByTestId('results-new-record')).toHaveAttribute(
      'data-ms',
      String(resultA.player.bestLapMs),
    );
    await expect(page.getByTestId('results-new-record')).toHaveText(
      `New track record — ${formatTimeMs(resultA.player.bestLapMs)}`,
    );

    const achievementItemsA = page.getByTestId('results-achievements').locator('li[data-achievement]');
    await expect(achievementItemsA).toHaveCount(4);
    const tokensA = await achievementItemsA.evaluateAll((items) =>
      items.map((item) => item.dataset.achievement),
    );
    expect(tokensA).toEqual(['win', 'podium', 'clean-race', 'new-track-record']);
    for (const token of tokensA) {
      await expect(
        page.getByTestId('results-achievements').locator(`li[data-achievement="${token}"]`),
      ).toHaveText(ACHIEVEMENT_LABELS[token]);
    }

    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
    await expect(page.getByTestId('results-next-reason')).toBeHidden();
    await expect(page.getByTestId('results-retry')).toBeEnabled();
    await expect(page.getByTestId('results-retry')).toHaveText('Retry');
    await expect(page.getByTestId('results-menu')).toBeVisible();
    await expect(page.getByTestId('results-menu')).toHaveText('Return to Menu');
    await expect(page.getByTestId('results-standings')).toHaveCount(0);
    await expect(page.getByTestId('results-retry-note')).toHaveCount(0);

    // ---- First save: exactly-once settlement ----
    const saveA = snapA.save;
    expect(saveA.player.coins).toBe(148);
    expect(saveA.player.xp).toBe(100);
    expect(saveA.player.level).toBe(2);
    expect(saveA.player.totalRaces).toBe(1);
    expect(saveA.player.totalWins).toBe(1);
    expect(saveA.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(saveA.records.bestLaps['industrial-circuit']).toEqual({
      timeMs: resultA.player.bestLapMs,
      vehicleId: 'starter-gt',
      mode: 'circuit',
      achievedAt: expect.any(Number),
    });
    expect(
      saveA.transactions.map((tx) => [tx.category, tx.amount, tx.balanceAfter, tx.refId]),
    ).toEqual([
      ['race-completion', 30, 30, `race:${raceIdA}:completion`],
      ['race-lap', 8, 38, `race:${raceIdA}:laps`],
      ['race-win', 60, 98, `race:${raceIdA}:win`],
      ['level-up', 50, 148, 'level:2'],
    ]);
    expect(saveA.claimedRewards).toEqual([
      `race:${raceIdA}:completion`,
      `race:${raceIdA}:laps`,
      `race:${raceIdA}:win`,
      `race:${raceIdA}:xp`,
      'level:2',
    ]);
    expect(new Set(saveA.transactions.map((tx) => tx.refId)).size).toBe(saveA.transactions.length);
    expect(new Set(saveA.claimedRewards).size).toBe(saveA.claimedRewards.length);

    // Waiting and resizing the Results view must not re-settle or re-save anything.
    await page.waitForTimeout(600);
    await page.setViewportSize({ width: 1280, height: 760 });
    await page.waitForTimeout(250);
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.waitForTimeout(250);
    const afterWait = await readSnapshot(page);
    expect(afterWait.state).toBe('RESULTS');
    expect(afterWait.race.raceId).toBe(raceIdA);
    expect(afterWait.lastResult).toEqual(resultA);
    expect(afterWait.save).toEqual(saveA);

    // ---- Retry: a brand new scored race with its own raceId and no duplicate grants ----
    await page.getByTestId('results-retry').click();
    await page.waitForFunction(
      (previousId) => {
        const snapshot = window.__racingGame.getSnapshot();
        return (
          snapshot.race &&
          snapshot.race.raceId !== previousId &&
          (snapshot.state === 'COUNTDOWN' || snapshot.state === 'RACING')
        );
      },
      raceIdA,
      { timeout: 10000 },
    );
    const retryStart = await readSnapshot(page);
    expect(retryStart.race.raceId).not.toBe(raceIdA);
    expect(retryStart.race.mode).toBe('circuit');
    expect(retryStart.race.trackId).toBe('industrial-circuit');
    expect(retryStart.race.difficulty).toBe('normal');
    expect(retryStart.race.laps).toBe(1);
    expect(retryStart.race.aiCount).toBe(0);
    expect(retryStart.race.scored).toBe(true);
    expect(retryStart.race.vehicles).toHaveLength(1);
    expect(retryStart.autopilot).toBe(true);
    expect(retryStart.save.player.coins).toBe(148);
    expect(retryStart.save.transactions).toHaveLength(4);
    await expect(page.getByTestId('screen-results')).toBeHidden();

    const snapB = await waitForResults(page, 90000);
    const resultB = snapB.lastResult;
    const raceIdB = resultB.raceId;
    expect(raceIdB).not.toBe(raceIdA);
    expect(snapB.state).toBe('RESULTS');
    expect(resultB.scored).toBe(true);
    expect(resultB.player.position).toBe(1);
    expect(resultB.player.lapTimesMs).toHaveLength(1);
    expect(resultB.rewards.coins).toEqual([
      { category: 'race-completion', amount: 30, refId: `race:${raceIdB}:completion` },
      { category: 'race-lap', amount: 8, refId: `race:${raceIdB}:laps` },
      { category: 'race-win', amount: 60, refId: `race:${raceIdB}:win` },
    ]);
    expect(resultB.rewards.xp).toEqual([
      { category: 'race-xp', amount: 100, refId: `race:${raceIdB}:xp` },
    ]);
    expect(resultB.rewards.totalCoins).toBe(98);
    expect(resultB.rewards.totalXp).toBe(100);
    expect(resultB.levelUps).toEqual([]);
    expect(resultB.unlocks).toEqual({ tracks: [], vehicles: [] });
    expect(resultB.nextRace).toEqual({
      available: true,
      mode: 'circuit',
      trackId: 'city-circuit',
      difficulty: 'normal',
      label: 'Next Race',
      reason: null,
    });
    const recordBeforeB = saveA.records.bestLaps['industrial-circuit'].timeMs;
    const improvedRecord = resultB.player.bestLapMs < recordBeforeB;
    const expectedRecordsB = improvedRecord
      ? [
          {
            trackId: 'industrial-circuit',
            previousBestMs: recordBeforeB,
            newBestMs: resultB.player.bestLapMs,
          },
        ]
      : [];
    const expectedAchievementsB = ['win', 'podium', 'clean-race'];
    if (improvedRecord) expectedAchievementsB.push('new-track-record');
    expect(resultB.newRecords).toEqual(expectedRecordsB);
    expect(resultB.achievements).toEqual(expectedAchievementsB);

    await expect(page.getByTestId('results-coins-total')).toHaveText('98');
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute('data-value', '98');
    await expect(page.locator('[data-testid^="results-coin-row-"]')).toHaveCount(3);
    await expect(page.getByTestId('results-coin-row-2')).toHaveAttribute('data-category', 'race-win');
    await expect(page.getByTestId('results-coin-row-2')).toHaveAttribute('data-amount', '60');
    await expect(page.getByTestId('results-coins-balance')).toHaveText('Balance: 246 coins');
    await expect(page.getByTestId('results-coins-balance')).toHaveAttribute('data-value', '246');
    await expect(page.getByTestId('results-xp-total')).toHaveText('100');
    await expect(page.locator('[data-testid^="results-xp-row-"]')).toHaveCount(1);
    await expect(page.getByTestId('results-level-up')).toHaveCount(0);
    await expect(page.getByTestId('results-new-record')).toHaveCount(expectedRecordsB.length);
    const achievementItemsB = page.getByTestId('results-achievements').locator('li[data-achievement]');
    await expect(achievementItemsB).toHaveCount(expectedAchievementsB.length);
    const tokensB = await achievementItemsB.evaluateAll((items) =>
      items.map((item) => item.dataset.achievement),
    );
    expect(tokensB).toEqual(expectedAchievementsB);
    await expect(page.getByTestId('results-next-race')).toBeEnabled();
    await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');

    const saveB = snapB.save;
    expect(saveB.player.coins).toBe(246);
    expect(saveB.player.xp).toBe(200);
    expect(saveB.player.level).toBe(2);
    expect(saveB.player.totalRaces).toBe(2);
    expect(saveB.player.totalWins).toBe(2);
    expect(saveB.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(saveB.transactions).toHaveLength(7);
    expect(saveB.transactions.slice(0, 4)).toEqual(saveA.transactions);
    expect(
      saveB.transactions.slice(4).map((tx) => [tx.category, tx.amount, tx.balanceAfter, tx.refId]),
    ).toEqual([
      ['race-completion', 30, 178, `race:${raceIdB}:completion`],
      ['race-lap', 8, 186, `race:${raceIdB}:laps`],
      ['race-win', 60, 246, `race:${raceIdB}:win`],
    ]);
    expect(saveB.claimedRewards).toEqual([
      ...saveA.claimedRewards,
      `race:${raceIdB}:completion`,
      `race:${raceIdB}:laps`,
      `race:${raceIdB}:win`,
      `race:${raceIdB}:xp`,
    ]);
    expect(new Set(saveB.transactions.map((tx) => tx.refId)).size).toBe(7);
    expect(new Set(saveB.claimedRewards).size).toBe(saveB.claimedRewards.length);
    expect(saveB.records.bestLaps['industrial-circuit'].timeMs).toBe(
      Math.min(recordBeforeB, resultB.player.bestLapMs),
    );
    if (improvedRecord) {
      expect(saveB.records.bestLaps['industrial-circuit']).toEqual({
        timeMs: resultB.player.bestLapMs,
        vehicleId: 'starter-gt',
        mode: 'circuit',
        achievedAt: expect.any(Number),
      });
    } else {
      expect(saveB.records.bestLaps['industrial-circuit']).toEqual(
        saveA.records.bestLaps['industrial-circuit'],
      );
    }

    // ---- Next Race launches the next unlocked track (City Circuit) with the same settings ----
    await page.getByTestId('results-next-race').click();
    await page.waitForFunction(
      (previousId) => {
        const snapshot = window.__racingGame.getSnapshot();
        return (
          snapshot.race &&
          snapshot.race.raceId !== previousId &&
          (snapshot.state === 'COUNTDOWN' || snapshot.state === 'RACING')
        );
      },
      raceIdB,
      { timeout: 10000 },
    );
    const nextStart = await readSnapshot(page);
    expect(nextStart.race.mode).toBe('circuit');
    expect(nextStart.race.trackId).toBe('city-circuit');
    expect(nextStart.race.difficulty).toBe('normal');
    expect(nextStart.race.laps).toBe(1);
    expect(nextStart.race.aiCount).toBe(0);
    expect(nextStart.race.vehicles).toHaveLength(1);
    expect(nextStart.save).toEqual(saveB);
    await expect(page.getByTestId('screen-results')).toBeHidden();

    // Abandon the City Circuit launch from pause: nothing extra is saved.
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'PAUSED', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    await expect(page.getByTestId('pause-subtitle')).toHaveText('Circuit Racing — City Circuit');
    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await page.waitForFunction(() => window.__racingGame.getSnapshot().state === 'MAIN_MENU', null, {
      timeout: 5000,
    });
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 246');
    await expect(page.getByTestId('main-coins')).toHaveAttribute('data-value', '246');
    await expect(page.getByTestId('main-level')).toHaveText('Level 2');
    await expect(page.getByTestId('main-level')).toHaveAttribute('data-value', '2');
    const afterAbandon = await readSnapshot(page);
    expect(afterAbandon.race).toBeNull();
    expect(afterAbandon.save).toEqual(saveB);

    // ---- Reload: the saved profile is restored once, with no duplicated rewards ----
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await page.waitForFunction(() => !!window.__racingGame?.getSnapshot?.());
    await expect(page.getByTestId('main-coins')).toHaveText('Coins: 246');
    await expect(page.getByTestId('main-level')).toHaveText('Level 2');
    await expect(page.getByTestId('main-xp')).toHaveAttribute('data-value', '200');
    const reloaded = await readSnapshot(page);
    expect(reloaded.state).toBe('MAIN_MENU');
    expect(reloaded.save.player.coins).toBe(246);
    expect(reloaded.save.player.xp).toBe(200);
    expect(reloaded.save.player.level).toBe(2);
    expect(reloaded.save.player.totalRaces).toBe(2);
    expect(reloaded.save.player.totalWins).toBe(2);
    expect(reloaded.save.tracks.unlocked).toEqual(['industrial-circuit', 'city-circuit']);
    expect(reloaded.save.transactions).toHaveLength(7);
    expect(reloaded.save.claimedRewards).toHaveLength(9);
    expect(reloaded.save.records.bestLaps['industrial-circuit']).toEqual(
      saveB.records.bestLaps['industrial-circuit'],
    );
    expect(new Set(reloaded.save.transactions.map((tx) => tx.refId)).size).toBe(7);
    expect(errors).toEqual([]);
  });

  test('finishes a full six-car Circuit race with position-based rewards and Next Race availability', async ({
    page,
  }) => {
    test.setTimeout(120000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, FAST_SIX_CAR);
    await page.evaluate(() => window.__racingGame.test.setPlayerAutopilot(true));
    await launchCircuitAndWaitForRacing(page);

    const snap = await waitForResults(page, 100000);
    const result = snap.lastResult;
    const player = result.player;
    expect(result.mode).toBe('circuit');
    expect(result.trackId).toBe('industrial-circuit');
    expect(result.difficulty).toBe('normal');
    expect(result.laps).toBe(1);
    expect(result.scored).toBe(true);
    expect(result.isUnscoredRetry).toBe(false);
    expect(result.standings).toHaveLength(6);
    expect(result.standings.map((row) => row.position).sort((a, b) => a - b)).toEqual([
      1, 2, 3, 4, 5, 6,
    ]);
    expect(Number.isInteger(player.position)).toBe(true);
    expect(player.position).toBeGreaterThanOrEqual(1);
    expect(player.position).toBeLessThanOrEqual(6);
    expect(player.lapTimesMs).toHaveLength(1);
    expect(player.lapTimesMs[0]).toBeGreaterThan(0);
    expect(player.bestLapMs).toBe(player.lapTimesMs[0]);
    expect(player.totalTimeMs).toBe(player.lapTimesMs[0]);
    const playerRow = result.standings.find((row) => row.isPlayer);
    expect(playerRow).toMatchObject({
      competitorId: 'player',
      vehicleId: 'starter-gt',
      position: player.position,
      lapsCompleted: 1,
      totalTimeMs: player.totalTimeMs,
    });
    const rivalIds = new Set(config.economy.rivals.map((rival) => rival.id));
    const aiRows = result.standings.filter((row) => !row.isPlayer);
    expect(aiRows).toHaveLength(5);
    for (const row of aiRows) {
      expect(rivalIds.has(row.competitorId)).toBe(true);
      if (row.position < player.position) {
        expect(row.lapsCompleted).toBeGreaterThanOrEqual(1);
        expect(row.totalTimeMs).toBeGreaterThan(0);
        expect(row.totalTimeMs).toBeLessThanOrEqual(player.totalTimeMs);
      } else {
        expect(row.totalTimeMs === null || row.totalTimeMs >= 0).toBe(true);
      }
    }

    const pos = player.position;
    const expectedCoinRows = [
      { category: 'race-completion', amount: 30 },
      { category: 'race-lap', amount: 8 },
    ];
    if (pos === 1) {
      expectedCoinRows.push({ category: 'race-win', amount: 60 }, { category: 'level-up', amount: 50 });
    }
    expect(result.rewards.coins.map(({ category, amount }) => ({ category, amount }))).toEqual(
      expectedCoinRows,
    );
    const expectedXp =
      25 + config.economy.raceRewards.xpPosition[pos - 1] + (pos === 1 ? 15 : 0);
    expect(result.rewards.xp).toEqual([
      { category: 'race-xp', amount: expectedXp, refId: `race:${result.raceId}:xp` },
    ]);
    const expectedCoinsTotal = expectedCoinRows.reduce((sum, row) => sum + row.amount, 0);
    expect(result.rewards.totalCoins).toBe(expectedCoinsTotal);
    expect(result.rewards.totalXp).toBe(expectedXp);
    expect(result.levelUps).toHaveLength(pos === 1 ? 1 : 0);
    expect(result.unlocks).toEqual(
      pos === 1 ? { tracks: ['city-circuit'], vehicles: [] } : { tracks: [], vehicles: [] },
    );
    expect(result.newRecords).toEqual([
      { trackId: 'industrial-circuit', previousBestMs: null, newBestMs: player.bestLapMs },
    ]);
    const expectedAchievements = [];
    if (pos === 1) expectedAchievements.push('win');
    if (pos <= 3) expectedAchievements.push('podium');
    if (player.damageAtEnd <= 1e-6) expectedAchievements.push('clean-race');
    expectedAchievements.push('new-track-record');
    expect(result.achievements).toEqual(expectedAchievements);
    expect(result.nextRace).toEqual(
      pos === 1
        ? {
            available: true,
            mode: 'circuit',
            trackId: 'city-circuit',
            difficulty: 'normal',
            label: 'Next Race',
            reason: null,
          }
        : {
            available: false,
            mode: 'circuit',
            trackId: null,
            difficulty: 'normal',
            label: 'Next Race',
            reason: NO_NEXT_TRACK_REASON,
          },
    );

    await expect(page.getByTestId('results-position')).toHaveText(`${ordinalOf(pos)} / 6`);
    await expect(page.getByTestId('results-position')).toHaveAttribute('data-value', String(pos));
    await expect(page.getByTestId('results-coins-total')).toHaveAttribute(
      'data-value',
      String(expectedCoinsTotal),
    );
    await expect(page.locator('[data-testid^="results-coin-row-"]')).toHaveCount(
      expectedCoinRows.length,
    );
    await expect(page.getByTestId('results-xp-total')).toHaveAttribute(
      'data-value',
      String(expectedXp),
    );
    if (pos === 1) {
      await expect(page.getByTestId('results-next-race')).toBeEnabled();
      await expect(page.getByTestId('results-next-reason')).toBeHidden();
      await expect(page.getByTestId('results-level-up')).toBeVisible();
    } else {
      await expect(page.getByTestId('results-next-race')).toBeDisabled();
      await expect(page.getByTestId('results-next-race')).toHaveText('Next Race');
      await expect(page.getByTestId('results-next-reason')).toBeVisible();
      await expect(page.getByTestId('results-next-reason')).toHaveText(NO_NEXT_TRACK_REASON);
      await expect(page.getByTestId('results-retry')).toHaveAttribute('data-autofocus', '');
    }

    const save = snap.save;
    expect(save.player.coins).toBe(expectedCoinsTotal);
    expect(save.player.xp).toBe(expectedXp);
    expect(save.player.level).toBe(pos === 1 ? 2 : 1);
    expect(save.player.totalRaces).toBe(1);
    expect(save.player.totalWins).toBe(pos === 1 ? 1 : 0);
    expect(save.transactions).toHaveLength(expectedCoinRows.length);
    expect(save.transactions.map((tx) => tx.category)).toEqual(
      expectedCoinRows.map((row) => row.category),
    );
    expect(new Set(save.transactions.map((tx) => tx.refId)).size).toBe(expectedCoinRows.length);
    expect(errors).toEqual([]);
  });

  test('SC-001: launch-to-first-movement is under 30 seconds on a fresh profile with the whole circuit visible at 1280x720 and 2560x1440', async ({
    page,
  }) => {
    test.setTimeout(90000);
    const errors = collectErrors(page);
    await bootWithOverrides(page, null);
    const fresh = await readSnapshot(page);
    expect(fresh.state).toBe('MAIN_MENU');
    expect(fresh.save.player.coins).toBe(0);
    expect(fresh.save.player.level).toBe(1);

    const grid = industrial.gridSlots[5];
    const startedAt = Date.now();
    await page.getByTestId('main-play').click();
    await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
    await page.getByTestId('mode-circuit-select').click();
    await expect(page.getByTestId('screen-track-selection')).toBeVisible();
    await page.getByTestId('track-card-industrial-circuit').click();
    await expect(page.getByTestId('track-start')).toBeEnabled();
    await page.getByTestId('track-start').click();
    await expect(page.getByTestId('screen-track-selection')).toBeHidden();
    await expect(page.getByTestId('game-view')).toBeVisible();

    // The player waits on the sixth grid slot while the default countdown runs.
    await page.waitForFunction(
      (expected) => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        const race = snapshot?.race;
        if (!snapshot || !race || snapshot.state !== 'COUNTDOWN') return false;
        const player = race.vehicles.find((vehicle) => vehicle.isPlayer);
        return !!player && Math.hypot(player.x - expected.x, player.y - expected.y) < 0.5;
      },
      grid,
      { timeout: 10000 },
    );

    await page.keyboard.down('KeyW');
    await page.waitForFunction(
      (expected) => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        const race = snapshot?.race;
        if (!snapshot || !race || snapshot.state !== 'RACING') return false;
        const player = race.vehicles.find((vehicle) => vehicle.isPlayer);
        return (
          !!player &&
          (Math.hypot(player.x - expected.x, player.y - expected.y) > 2 || player.speed > 1)
        );
      },
      grid,
      { timeout: 15000 },
    );
    const elapsedMs = Date.now() - startedAt;
    await page.keyboard.up('KeyW');
    const moving = await readSnapshot(page);
    expect(moving.state).toBe('RACING');
    expect(playerOf(moving).speed).toBeGreaterThan(0);
    expect(elapsedMs).toBeLessThan(30000);

    await page.waitForTimeout(120);
    await assertCircuitVisible(page, 1280, 720);

    await page.setViewportSize({ width: 2560, height: 1440 });
    await page.waitForTimeout(350);
    await assertCircuitVisible(page, 2560, 1440);
    const beforeHud = playerOf(await readSnapshot(page));
    const hudWide = await sampleHudTexts(page, 160);
    const afterHud = playerOf(await readSnapshot(page));
    expect(hasHudText(hudWide, /^POS \d+\/6$/, scaleRegion(HUD_REGIONS.topLeft, 2))).toBe(true);
    expect(
      hasHudText(hudWide, /^TIME \d{2}:\d{2}\.\d{2}$/, scaleRegion(HUD_REGIONS.topCenter, 2)),
    ).toBe(true);
    expect(hasHudText(hudWide, /^LAP 1\/5$/, scaleRegion(HUD_REGIONS.topRight, 2))).toBe(true);
    expect(hasHudText(hudWide, /^NITRO$/, scaleRegion(HUD_REGIONS.bottomLeft, 2))).toBe(true);
    expect(
      hasHudText(hudWide, /^\d+ KM\/H$/, scaleRegion(HUD_REGIONS.bottomRight, 2)),
    ).toBe(true);
    // Damage is live from the launch: a rival bump adds damage, so the HUD
    // must show the rounded damage of the car during the sample window.
    const dmgRegion = scaleRegion(HUD_REGIONS.bottomRight, 2);
    const minDmg = Math.round(Math.min(beforeHud.damage, afterHud.damage));
    const maxDmg = Math.round(Math.max(beforeHud.damage, afterHud.damage));
    let sawDamageHud = false;
    for (let value = minDmg; value <= maxDmg; value += 1) {
      if (hasHudText(hudWide, new RegExp(`^DMG ${value}%$`), dmgRegion)) sawDamageHud = true;
    }
    expect(sawDamageHud).toBe(true);
    expect(errors).toEqual([]);
  });
});
