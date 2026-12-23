import { test, expect } from '@playwright/test';
import config from '../../src/config/index.js';
import { createDefaultSave } from '../../src/systems/SaveManager.js';

const SAVE_KEY = 'top-down-racing.save';

const FAST_SOLO = {
  gameplay: {
    race: { laps: 1, aiCount: 0 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
};
const FAST_SIX_CAR = {
  gameplay: {
    race: { laps: 1, aiCount: 5 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
};
// Long enough to hold Space/W through the countdown and sample the frozen HUD.
const COUNTDOWN_NITRO = {
  gameplay: {
    race: { laps: 1, aiCount: 0 },
    countdown: { stepSeconds: 0.35, goDisplaySeconds: 0.1 },
  },
};
const CHAMPIONSHIP_OVERRIDES = {
  gameplay: {
    race: { aiCount: 5 },
    countdown: { stepSeconds: 0.05, goDisplaySeconds: 0.05 },
  },
  economy: {
    championship: {
      events: ['industrial-circuit', 'city-circuit', 'desert-speedway'],
      laps: 1,
    },
  },
};

const HUD_REGIONS = {
  bottomLeft: { xMin: 0, xMax: 460, yMin: 540, yMax: 720 },
  bottomRight: { xMin: 860, xMax: 1280, yMin: 540, yMax: 720 },
};

const DAMAGE_COLOURS = {
  clean: '#3fbf6b',
  minor: '#e6c229',
  heavy: '#f08a3c',
  critical: '#ff4b4a',
};

const SPARK_COLOURS = ['#fff1c2', '#ffd166', '#ff7b3a'];
const NITRO_TRAIL_COLOURS = ['#ffb347', '#ff7a1a', '#ffe08a'];

const DAMAGE_STATE_CASES = [
  {
    damage: 30,
    state: 'minor',
    overlay: 'rgba(20, 12, 8, 0.3)',
  },
  {
    damage: 60,
    state: 'heavy',
    overlay: 'rgba(20, 12, 8, 0.44)',
    puff: 'rgba(200, 206, 214, 0.55)',
    smoke: '#8a9099',
  },
  {
    damage: 100,
    state: 'critical',
    overlay: 'rgba(12, 7, 5, 0.6)',
    puff: 'rgba(40, 42, 48, 0.68)',
    ember: 'rgba(255, 138, 40, 0.9)',
    smoke: '#24262b',
  },
];

function stateForDamage(damage) {
  const rounded = Math.round(Math.max(0, Math.min(100, Number(damage) || 0)));
  const states = config.gameplay.damage.states;
  if (rounded <= states.clean.max) return 'clean';
  if (rounded <= states.minor.max) return 'minor';
  if (rounded <= states.heavy.max) return 'heavy';
  return 'critical';
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

// Canonical RGBA key so hex and rgb()/rgba() canvas serializations compare equal.
function colorKey(value) {
  const text = String(value || '').trim().toLowerCase().replace(/\s+/g, '');
  if (/^#[0-9a-f]{6}$/.test(text)) {
    const r = parseInt(text.slice(1, 3), 16);
    const g = parseInt(text.slice(3, 5), 16);
    const b = parseInt(text.slice(5, 7), 16);
    return `${r},${g},${b},1`;
  }
  if (/^#[0-9a-f]{3}$/.test(text)) {
    const r = parseInt(text[1] + text[1], 16);
    const g = parseInt(text[2] + text[2], 16);
    const b = parseInt(text[3] + text[3], 16);
    return `${r},${g},${b},1`;
  }
  const match = text.match(/^rgba?\(([^)]+)\)$/);
  if (match) {
    const parts = match[1].split(',');
    const r = Math.round(Number(parts[0]));
    const g = Math.round(Number(parts[1]));
    const b = Math.round(Number(parts[2]));
    let a = parts.length > 3 ? Number(parts[3]) : 1;
    if (!Number.isFinite(a)) a = 1;
    return `${r},${g},${b},${Math.round(a * 1000) / 1000}`;
  }
  return text;
}

function inRegion(call, region) {
  return (
    call.x >= region.xMin &&
    call.x <= region.xMax &&
    call.y >= region.yMin &&
    call.y <= region.yMax
  );
}

function hasText(log, pattern, region, { fill = null } = {}) {
  return log.texts.some(
    (call) =>
      call.canvasId === 'game-canvas' &&
      pattern.test(call.text) &&
      inRegion(call, region) &&
      (fill === null || colorKey(call.fillStyle) === colorKey(fill)),
  );
}

function hasFill(log, colour) {
  const target = colorKey(colour);
  return log.fills.some((entry) => colorKey(entry) === target);
}

function hasGradientStop(log, colour) {
  const target = colorKey(colour);
  return log.stops.some((stop) => colorKey(stop.colour) === target);
}

function collectErrors(page) {
  const errors = [];
  page.on('pageerror', (error) => errors.push(`pageerror: ${error.message}`));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`console: ${message.text()}`);
  });
  return errors;
}

async function installDrawRecorder(page) {
  await page.addInitScript(() => {
    window.__drawLog = { texts: [], fills: [], stops: [] };
    window.__storageWrites = [];
    const originalSetItem = Storage.prototype.setItem;
    Storage.prototype.setItem = function patchedSetItem(key, value) {
      try {
        window.__storageWrites.push({ key: String(key), value: String(value) });
      } catch {
        /* diagnostic only */
      }
      return originalSetItem.call(this, key, value);
    };
    const proto = CanvasRenderingContext2D.prototype;
    const originalFillText = proto.fillText;
    proto.fillText = function patchedFillText(text, x, y, ...rest) {
      try {
        const log = window.__drawLog;
        if (log) {
          log.texts.push({
            text: String(text),
            x,
            y,
            font: this.font || '',
            align: this.textAlign || 'start',
            fillStyle: String(this.fillStyle),
            canvasId: (this.canvas && this.canvas.id) || '',
          });
          if (log.texts.length > 6000) log.texts.splice(0, 3000);
        }
      } catch {
        /* diagnostic only */
      }
      return originalFillText.call(this, text, x, y, ...rest);
    };
    const originalFill = proto.fill;
    proto.fill = function patchedFill(...args) {
      try {
        const log = window.__drawLog;
        if (log) {
          log.fills.push(String(this.fillStyle));
          if (log.fills.length > 8000) log.fills.splice(0, 4000);
        }
      } catch {
        /* diagnostic only */
      }
      return originalFill.apply(this, args);
    };
    const gradientProto = CanvasGradient.prototype;
    const originalAddColorStop = gradientProto.addColorStop;
    gradientProto.addColorStop = function patchedAddColorStop(offset, colour) {
      try {
        const log = window.__drawLog;
        if (log) {
          log.stops.push({ offset, colour: String(colour) });
          if (log.stops.length > 2000) log.stops.splice(0, 1000);
        }
      } catch {
        /* diagnostic only */
      }
      return originalAddColorStop.call(this, offset, colour);
    };
  });
}

async function boot(page, { overrides = null, seedSave = null } = {}) {
  await installDrawRecorder(page);
  if (overrides) {
    await page.addInitScript((value) => {
      window.__RACE_TEST_OVERRIDES__ = value;
    }, overrides);
  }
  if (seedSave) {
    // First-boot-only seed so reloads exercise real persistence.
    await page.addInitScript(
      ({ key, save }) => {
        try {
          if (window.localStorage.getItem(key) === null) {
            window.localStorage.setItem(key, JSON.stringify(save));
          }
        } catch {
          /* ignore */
        }
      },
      { key: SAVE_KEY, save: seedSave },
    );
  }
  await page.goto('/?e2e=1');
  await expect(page.getByTestId('screen-main-menu')).toBeVisible();
  await clearStorageWrites(page);
}

async function clearStorageWrites(page) {
  await page.evaluate(() => {
    if (Array.isArray(window.__storageWrites)) window.__storageWrites.length = 0;
  });
}

async function readStorageWrites(page) {
  return page.evaluate(() =>
    Array.isArray(window.__storageWrites) ? window.__storageWrites.slice() : [],
  );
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

async function resetDrawLog(page) {
  await page.evaluate(() => {
    const log = window.__drawLog;
    if (!log) return;
    log.texts.length = 0;
    log.fills.length = 0;
    log.stops.length = 0;
  });
}

async function readDrawLog(page) {
  return page.evaluate(() => {
    const log = window.__drawLog || { texts: [], fills: [], stops: [] };
    return { texts: log.texts.slice(), fills: log.fills.slice(), stops: log.stops.slice() };
  });
}

async function sampleDrawLog(page, waitMs = 140) {
  await resetDrawLog(page);
  await page.waitForTimeout(waitMs);
  return readDrawLog(page);
}

async function enableAutopilot(page) {
  await page.evaluate(() => {
    window.__racingGame.test.setPlayerAutopilot(true);
  });
  const snapshot = await readSnapshot(page);
  expect(snapshot.autopilot).toBe(true);
}

async function openIndustrialCircuit(page) {
  await page.getByTestId('main-play').click();
  await expect(page.getByTestId('screen-mode-selection')).toBeVisible();
  await page.getByTestId('mode-circuit-select').click();
  await expect(page.getByTestId('screen-track-selection')).toBeVisible();
  await page.getByTestId('track-card-industrial-circuit').click();
  await expect(page.getByTestId('track-start')).toBeEnabled();
}

async function waitForRacing(page, { minElapsedMs = 0, timeout = 20000 } = {}) {
  await page.waitForFunction(
    (minElapsed) => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return (
        snapshot?.state === 'RACING' &&
        snapshot?.race?.status === 'racing' &&
        (snapshot.race.elapsedMs || 0) >= minElapsed
      );
    },
    minElapsedMs,
    { timeout },
  );
  return readSnapshot(page);
}

async function startIndustrialCircuit(page) {
  await openIndustrialCircuit(page);
  await page.getByTestId('track-start').click();
  await expect(page.getByTestId('screen-track-selection')).toBeHidden();
  await expect(page.getByTestId('game-view')).toBeVisible();
  return waitForRacing(page);
}

async function waitForResults(page, timeout = 120000) {
  await page.waitForFunction(
    () => {
      const snapshot = window.__racingGame?.getSnapshot?.();
      return (
        snapshot?.state === 'RESULTS' &&
        snapshot?.lastResult &&
        snapshot?.race?.status === 'finished'
      );
    },
    null,
    { timeout },
  );
  await expect(page.getByTestId('screen-results')).toBeVisible();
  return readSnapshot(page);
}

test.describe('US6 nitro boost, HUD, freeze rules and empty-meter refusal', () => {
  test('freezes nitro on the countdown HUD, boosts with Space, pauses frozen, refuses an empty meter and recharges', async ({
    page,
  }) => {
    test.setTimeout(90000);
    const errors = collectErrors(page);
    await boot(page, { overrides: COUNTDOWN_NITRO });
    await openIndustrialCircuit(page);
    await page.getByTestId('track-start').click();
    await expect(page.getByTestId('screen-track-selection')).toBeHidden();

    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        return (
          snapshot?.state === 'COUNTDOWN' &&
          snapshot?.race?.status === 'countdown' &&
          snapshot?.race?.countdown?.tick === 3
        );
      },
      null,
      { timeout: 8000 },
    );
    const countdownSnap = await readSnapshot(page);
    const countdownPlayer = playerOf(countdownSnap);
    expect(countdownSnap.race.elapsedMs).toBe(0);
    expect(countdownPlayer.nitro.energy).toBe(countdownPlayer.nitro.capacity);
    expect(countdownPlayer.nitro.active).toBe(false);

    // Hold throttle + Space through the countdown: no boost or drain yet.
    await page.keyboard.down('KeyW');
    await page.keyboard.down('Space');
    await page.waitForTimeout(90);
    const heldCountdown = await readSnapshot(page);
    expect(heldCountdown.state).toBe('COUNTDOWN');
    const heldPlayer = playerOf(heldCountdown);
    expect(heldPlayer.nitro.energy).toBe(heldPlayer.nitro.capacity);
    expect(heldPlayer.nitro.active).toBe(false);
    expect(heldPlayer.controls.nitro).toBe(false);
    expect(heldCountdown.race.elapsedMs).toBe(0);

    const hudCountdown = await sampleDrawLog(page, 140);
    expect(
      hasText(hudCountdown, /^NITRO$/, HUD_REGIONS.bottomLeft, { fill: '#eef1f5' }),
    ).toBe(true);
    expect(hasText(hudCountdown, /^100%$/, HUD_REGIONS.bottomLeft)).toBe(true);
    expect(
      hasText(hudCountdown, /^DMG 0%$/, HUD_REGIONS.bottomRight, { fill: '#3fbf6b' }),
    ).toBe(true);
    expect(hasGradientStop(hudCountdown, 'rgba(255, 244, 200, 0.98)')).toBe(false);

    // Racing begins with Space still held: boost activates and drains energy.
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        const player = snapshot?.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
        return (
          snapshot?.state === 'RACING' &&
          snapshot?.race?.status === 'racing' &&
          player?.nitro?.active === true
        );
      },
      null,
      { timeout: 8000 },
    );
    const boostingSnap = await readSnapshot(page);
    const boostingPlayer = playerOf(boostingSnap);
    expect(boostingPlayer.controls.nitro).toBe(true);
    expect(boostingPlayer.nitro.energy).toBeLessThan(boostingPlayer.nitro.capacity);
    expect(boostingPlayer.nitro.energy).toBeGreaterThan(0);

    const hudBoost = await sampleDrawLog(page, 180);
    expect(
      hasText(hudBoost, /^NITRO$/, HUD_REGIONS.bottomLeft, { fill: '#f5a524' }),
    ).toBe(true);
    expect(
      hudBoost.texts.some(
        (call) =>
          call.canvasId === 'game-canvas' &&
          /^\d+%$/.test(call.text) &&
          inRegion(call, HUD_REGIONS.bottomLeft) &&
          Number(call.text.replace('%', '')) < 100,
      ),
    ).toBe(true);
    expect(hasFill(hudBoost, '#f5a524')).toBe(true);
    // Boost flame gradient + pooled nitro trail particles are drawn while active.
    expect(hasGradientStop(hudBoost, 'rgba(255, 244, 200, 0.98)')).toBe(true);
    expect(hasGradientStop(hudBoost, 'rgba(255, 170, 50, 0.92)')).toBe(true);
    expect(hasGradientStop(hudBoost, 'rgba(255, 80, 20, 0)')).toBe(true);
    expect(NITRO_TRAIL_COLOURS.some((colour) => hasFill(hudBoost, colour))).toBe(true);

    // Pause while boosting: timer, energy, active state and delay stay frozen.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    const pausedSnap = await readSnapshot(page);
    expect(pausedSnap.state).toBe('PAUSED');
    const pausedPlayer = playerOf(pausedSnap);
    const pausedEnergy = pausedPlayer.nitro.energy;
    const pausedElapsed = pausedSnap.race.elapsedMs;
    const pausedDelay = pausedPlayer.nitro.rechargeDelayRemaining;
    expect(pausedPlayer.nitro.active).toBe(true);

    await page.waitForTimeout(450);
    const stillPaused = await readSnapshot(page);
    expect(stillPaused.state).toBe('PAUSED');
    expect(stillPaused.race.elapsedMs).toBe(pausedElapsed);
    const stillPlayer = playerOf(stillPaused);
    expect(stillPlayer.nitro.energy).toBe(pausedEnergy);
    expect(stillPlayer.nitro.active).toBe(true);
    expect(stillPlayer.nitro.rechargeDelayRemaining).toBe(pausedDelay);
    const hudPaused = await sampleDrawLog(page, 140);
    expect(
      hasText(hudPaused, /^NITRO$/, HUD_REGIONS.bottomLeft, { fill: '#f5a524' }),
    ).toBe(true);

    // Resume: input was reset on pause, so the boost stops without draining.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('screen-pause')).toBeHidden();
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        const player = snapshot?.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
        return snapshot?.state === 'RACING' && player && player.nitro.active === false;
      },
      null,
      { timeout: 5000 },
    );
    const resumedSnap = await readSnapshot(page);
    const resumedPlayer = playerOf(resumedSnap);
    expect(resumedSnap.state).toBe('RACING');
    expect(resumedSnap.race.elapsedMs).toBeGreaterThan(pausedElapsed);
    expect(resumedPlayer.nitro.energy).toBeGreaterThanOrEqual(pausedEnergy - 1e-6);
    expect(resumedPlayer.nitro.energy).toBeLessThanOrEqual(pausedEnergy + 0.25);
    expect(resumedPlayer.nitro.rechargeDelayRemaining).toBeGreaterThan(0);

    // Clear any stale physical key state, then boost again until the meter empties.
    await page.keyboard.up('KeyW').catch(() => {});
    await page.keyboard.up('Space').catch(() => {});
    await page.keyboard.down('KeyW');
    await page.keyboard.down('Space');
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        const player = snapshot?.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
        return (
          snapshot?.state === 'RACING' &&
          player &&
          player.nitro.energy <= 0 &&
          player.nitro.active === false
        );
      },
      null,
      { timeout: 10000 },
    );
    const emptySnap = await readSnapshot(page);
    const emptyPlayer = playerOf(emptySnap);
    expect(emptyPlayer.nitro.energy).toBe(0);
    expect(emptyPlayer.nitro.active).toBe(false);
    expect(emptyPlayer.nitro.rechargeDelayRemaining).toBeGreaterThan(0);

    // Holding Space on an empty meter does not boost or drain below zero.
    await page.waitForTimeout(250);
    const heldEmptySnap = await readSnapshot(page);
    expect(heldEmptySnap.state).toBe('RACING');
    const heldEmptyPlayer = playerOf(heldEmptySnap);
    expect(heldEmptyPlayer.controls.nitro).toBe(true);
    expect(heldEmptyPlayer.nitro.energy).toBe(0);
    expect(heldEmptyPlayer.nitro.active).toBe(false);

    const hudEmpty = await sampleDrawLog(page, 160);
    expect(
      hasText(hudEmpty, /^NITRO$/, HUD_REGIONS.bottomLeft, { fill: '#6b7685' }),
    ).toBe(true);
    expect(hasText(hudEmpty, /^0%$/, HUD_REGIONS.bottomLeft)).toBe(true);
    // Empty meter shows no active/normal bar fill and no boost flame.
    expect(hasFill(hudEmpty, '#4ea8ff')).toBe(false);
    expect(hasFill(hudEmpty, '#f5a524')).toBe(false);
    expect(hasGradientStop(hudEmpty, 'rgba(255, 244, 200, 0.98)')).toBe(false);

    // Releasing Space lets the meter recharge after the delay, then boost works again.
    await page.keyboard.up('Space');
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        const player = snapshot?.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
        return snapshot?.state === 'RACING' && player && player.nitro.energy > 5;
      },
      null,
      { timeout: 6000 },
    );
    const recharged = playerOf(await readSnapshot(page));
    expect(recharged.nitro.active).toBe(false);
    expect(recharged.nitro.energy).toBeGreaterThan(5);
    expect(recharged.nitro.energy).toBeLessThanOrEqual(recharged.nitro.capacity);

    await page.keyboard.down('Space');
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        const player = snapshot?.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
        return snapshot?.state === 'RACING' && player?.nitro?.active === true;
      },
      null,
      { timeout: 3000 },
    );
    const boostedAgain = playerOf(await readSnapshot(page));
    expect(boostedAgain.nitro.active).toBe(true);

    await page.keyboard.up('Space').catch(() => {});
    await page.keyboard.up('KeyW').catch(() => {});
    expect(errors).toEqual([]);
  });
});

test.describe('US6 damage states, collision visuals and 100%-damage drivability', () => {
  for (const stateCase of DAMAGE_STATE_CASES) {
    test(`shows ${stateCase.state} damage at ${stateCase.damage}% on the HUD and car`, async ({
      page,
    }) => {
      test.setTimeout(60000);
      const errors = collectErrors(page);
      const seeded = createDefaultSave(config);
      seeded.garage.damage['starter-gt'] = stateCase.damage;
      await boot(page, { overrides: FAST_SOLO, seedSave: seeded });
      await startIndustrialCircuit(page);

      const snap = await readSnapshot(page);
      const player = playerOf(snap);
      expect(player.damage).toBe(stateCase.damage);
      expect(player.damageState).toBe(stateCase.state);
      expect(player.nitro.energy).toBe(player.nitro.capacity);

      const log = await sampleDrawLog(page, 380);
      const dmgPattern = new RegExp(`^DMG ${stateCase.damage}%$`);
      expect(
        hasText(log, dmgPattern, HUD_REGIONS.bottomRight, {
          fill: DAMAGE_COLOURS[stateCase.state],
        }),
      ).toBe(true);
      // Distinct car damage visuals: scorch overlay, puffs and live effects.
      expect(hasFill(log, stateCase.overlay)).toBe(true);
      if (stateCase.puff) expect(hasFill(log, stateCase.puff)).toBe(true);
      if (stateCase.ember) expect(hasFill(log, stateCase.ember)).toBe(true);
      if (stateCase.smoke) expect(hasFill(log, stateCase.smoke)).toBe(true);

      if (stateCase.state === 'critical') {
        // Capped penalties apply through EffectiveStats, yet the car stays drivable.
        const def = config.vehicles['starter-gt'];
        const penalties = config.gameplay.damage.penalties;
        expect(player.effectiveStats.maxSpeed).toBeCloseTo(
          def.maxSpeed * (1 - penalties.maxSpeed),
          5,
        );
        expect(player.effectiveStats.acceleration).toBeCloseTo(
          def.acceleration * (1 - penalties.acceleration),
          5,
        );
        expect(player.effectiveStats.handlingBase).toBeCloseTo(
          def.handling * (1 - penalties.handling),
          5,
        );
        expect(player.effectiveStats.nitroCapacity).toBeCloseTo(def.nitroCapacity, 5);

        const startX = player.x;
        const startY = player.y;
        await page.keyboard.down('KeyW');
        await page.waitForFunction(
          () => {
            const snapshot = window.__racingGame?.getSnapshot?.();
            const current = snapshot?.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
            return snapshot?.state === 'RACING' && current && current.speed > 40;
          },
          null,
          { timeout: 6000 },
        );
        const moving = playerOf(await readSnapshot(page));
        expect(Math.hypot(moving.x - startX, moving.y - startY)).toBeGreaterThan(2);
        expect(moving.vLong).toBeGreaterThan(20);
        expect(moving.damage).toBe(100);
        expect(moving.damageState).toBe('critical');

        await page.keyboard.down('KeyA');
        await page.waitForTimeout(380);
        const steered = playerOf(await readSnapshot(page));
        expect(Math.abs(steered.angle - moving.angle)).toBeGreaterThan(0.05);
        expect(steered.controls.throttle).toBe(1);
        expect(steered.controls.steer).toBe(-1);
        expect(steered.speed).toBeGreaterThan(20);
        expect(steered.damage).toBe(100);
        expect(steered.damageState).toBe('critical');
        await page.keyboard.up('KeyA');
        await page.keyboard.up('KeyW');
      }
      expect(errors).toEqual([]);
    });
  }

  test('adds damage with sparks and HUD updates on a barrier collision, but abandoning writes nothing', async ({
    page,
  }) => {
    test.setTimeout(90000);
    const errors = collectErrors(page);
    await boot(page, { overrides: FAST_SOLO });
    const rawBefore = await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY);
    await startIndustrialCircuit(page);
    await resetDrawLog(page);

    await page.keyboard.down('KeyW');
    await page.waitForTimeout(250);
    await page.keyboard.down('KeyD');
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        const player = snapshot?.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
        return (
          snapshot?.state === 'RACING' &&
          player &&
          player.damage > 0 &&
          player.collisions.wall > 0
        );
      },
      null,
      { timeout: 10000 },
    );
    await page.keyboard.up('KeyD');
    await page.keyboard.up('KeyW');

    // Collision sparks from the shared effects layer were drawn at the impact.
    const accumulated = await readDrawLog(page);
    expect(SPARK_COLOURS.some((colour) => hasFill(accumulated, colour))).toBe(true);
    // Racing and colliding never write the save before scored settlement.
    expect(await readStorageWrites(page)).toEqual([]);

    // Let the car settle so the displayed damage value is stable.
    await page
      .waitForFunction(
        () => {
          const snapshot = window.__racingGame?.getSnapshot?.();
          const player = snapshot?.race?.vehicles?.find((vehicle) => vehicle.isPlayer);
          return snapshot?.state === 'RACING' && player && player.speed < 2;
        },
        null,
        { timeout: 4000 },
      )
      .catch(() => {});
    await page.waitForTimeout(200);
    const beforeSample = playerOf(await readSnapshot(page));
    const hud = await sampleDrawLog(page, 140);
    const afterSample = playerOf(await readSnapshot(page));
    const damagedSnap = await readSnapshot(page);
    expect(beforeSample.damage).toBeGreaterThan(0);
    expect(afterSample.damage).toBeGreaterThanOrEqual(beforeSample.damage);
    expect(afterSample.damageState).toBe(stateForDamage(afterSample.damage));
    expect(damagedSnap.save.garage.damage['starter-gt']).toBe(0);

    const dmgCalls = hud.texts.filter(
      (call) =>
        call.canvasId === 'game-canvas' &&
        /^DMG \d+%$/.test(call.text) &&
        inRegion(call, HUD_REGIONS.bottomRight),
    );
    expect(dmgCalls.length).toBeGreaterThan(0);
    const minDmg = Math.round(Math.min(beforeSample.damage, afterSample.damage));
    const maxDmg = Math.round(Math.max(beforeSample.damage, afterSample.damage));
    let matchedHudDamage = false;
    for (const call of dmgCalls) {
      const shown = Number(call.text.match(/^DMG (\d+)%$/)[1]);
      expect(colorKey(call.fillStyle)).toBe(
        colorKey(DAMAGE_COLOURS[stateForDamage(shown)]),
      );
      if (shown >= minDmg && shown <= maxDmg) matchedHudDamage = true;
    }
    expect(matchedHudDamage).toBe(true);

    // Abandon from Pause: no damage, rewards or save writes persist.
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('screen-pause')).toBeVisible();
    await page.getByTestId('pause-return-menu').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-ok').click();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();

    const abandoned = await readSnapshot(page);
    expect(abandoned.state).toBe('MAIN_MENU');
    expect(abandoned.race).toBeNull();
    expect(abandoned.lastResult).toBeNull();
    expect(abandoned.save.garage.damage['starter-gt']).toBe(0);
    expect(abandoned.save.player.totalRaces).toBe(0);
    expect(abandoned.save.player.coins).toBe(0);
    expect(abandoned.save.player.xp).toBe(0);
    expect(abandoned.save.transactions).toEqual([]);
    expect(abandoned.save.claimedRewards).toEqual([]);
    expect(await readStorageWrites(page)).toEqual([]);
    const rawAfter = await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY);
    expect(rawAfter).toBe(rawBefore);
    expect(errors).toEqual([]);
  });
});

test.describe('US6 damage persistence at scored settlement', () => {
  test('persists damage after a scored six-car race and carries it into the next session', async ({
    page,
  }) => {
    test.setTimeout(150000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.garage.damage['starter-gt'] = 40;
    await boot(page, { overrides: FAST_SIX_CAR, seedSave: seeded });
    await enableAutopilot(page);
    await openIndustrialCircuit(page);
    await page.getByTestId('track-start').click();
    await expect(page.getByTestId('screen-track-selection')).toBeHidden();
    await waitForRacing(page);
    await clearStorageWrites(page);

    const resultsSnap = await waitForResults(page);
    const result = resultsSnap.lastResult;
    expect(result.scored).toBe(true);
    expect(result.isUnscoredRetry).toBe(false);
    expect(result.mode).toBe('circuit');
    expect(result.player.damageAtEnd).toBeGreaterThanOrEqual(40);
    expect(result.player.damageAtEnd).toBeLessThanOrEqual(100);
    const racePlayer = playerOf(resultsSnap);
    expect(racePlayer.damage).toBe(result.player.damageAtEnd);

    // Exactly one save write at scored settlement, carrying the runtime damage.
    const writes = await readStorageWrites(page);
    expect(writes).toHaveLength(1);
    expect(writes[0].key).toBe(SAVE_KEY);
    const persisted = round2(result.player.damageAtEnd);
    expect(persisted).toBeGreaterThanOrEqual(40);
    expect(resultsSnap.save.garage.damage['starter-gt']).toBe(persisted);
    const rawAfterRace = JSON.parse(
      await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY),
    );
    expect(rawAfterRace.garage.damage['starter-gt']).toBe(persisted);

    // Reload: persisted damage survives and is carried into the next race car.
    await page.reload();
    await expect(page.getByTestId('screen-main-menu')).toBeVisible();
    await clearStorageWrites(page);
    const reloaded = await readSnapshot(page);
    expect(reloaded.save.garage.damage['starter-gt']).toBe(persisted);
    const rawAfterReload = JSON.parse(
      await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY),
    );
    expect(rawAfterReload.garage.damage['starter-gt']).toBe(persisted);

    await openIndustrialCircuit(page);
    await page.getByTestId('track-start').click();
    await page.waitForFunction(
      () => {
        const snapshot = window.__racingGame?.getSnapshot?.();
        return snapshot?.state === 'COUNTDOWN' && snapshot?.race?.status === 'countdown';
      },
      null,
      { timeout: 8000 },
    );
    const nextRace = await readSnapshot(page);
    const carried = playerOf(nextRace);
    expect(carried.damage).toBe(persisted);
    expect(carried.damageState).toBe(stateForDamage(persisted));
    expect(carried.nitro.energy).toBe(carried.nitro.capacity);
    expect(await readStorageWrites(page)).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('persists no damage or save changes for an unscored championship retry', async ({
    page,
  }) => {
    test.setTimeout(240000);
    const errors = collectErrors(page);
    const seeded = createDefaultSave(config);
    seeded.garage.damage['starter-gt'] = 40;
    await boot(page, { overrides: CHAMPIONSHIP_OVERRIDES, seedSave: seeded });
    await enableAutopilot(page);

    await page.getByTestId('main-championship').click();
    await page.getByTestId('mode-championship-start').click();
    await waitForRacing(page);
    await clearStorageWrites(page);
    let snap = await waitForResults(page);
    const scored = snap.lastResult;
    expect(scored.scored).toBe(true);
    expect(scored.championship.eventIndex).toBe(0);
    expect(scored.player.damageAtEnd).toBeGreaterThanOrEqual(40);
    const savedDamage = round2(scored.player.damageAtEnd);
    expect(snap.save.garage.damage['starter-gt']).toBe(savedDamage);
    const savedAfterScored = snap.save;
    const rawAfterScored = await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY);
    const scoredWrites = await readStorageWrites(page);
    expect(scoredWrites).toHaveLength(1);
    expect(scoredWrites[0].key).toBe(SAVE_KEY);

    // Unscored practice retry of the already-scored event.
    await clearStorageWrites(page);
    await page.getByTestId('results-retry').click();
    await waitForRacing(page);
    snap = await waitForResults(page);
    const retry = snap.lastResult;
    expect(retry.scored).toBe(false);
    expect(retry.isUnscoredRetry).toBe(true);
    expect(retry.championship).toMatchObject({
      runId: scored.championship.runId,
      eventIndex: 0,
    });
    expect(retry.player.damageAtEnd).toBeGreaterThanOrEqual(savedDamage);
    expect(retry.player.damageAtEnd).toBeLessThanOrEqual(100);
    // The retry writes nothing at all: save data and stored bytes are untouched.
    expect(await readStorageWrites(page)).toEqual([]);
    expect(snap.save).toEqual(savedAfterScored);
    expect(snap.save.garage.damage['starter-gt']).toBe(savedDamage);
    const rawAfterRetry = await page.evaluate((key) => localStorage.getItem(key), SAVE_KEY);
    expect(rawAfterRetry).toBe(rawAfterScored);
    await expect(page.getByTestId('results-unscored-notice')).toHaveText(
      'Unscored retry — official championship result and rewards are unchanged.',
    );
    expect(errors).toEqual([]);
  });
});
