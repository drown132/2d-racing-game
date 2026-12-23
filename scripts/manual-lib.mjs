// Temporary manual-validation helpers for T129 (deleted after the audit).
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { TrackManager } from '../src/tracks/TrackManager.js';
import { TrackCollision } from '../src/tracks/TrackCollision.js';

export const BASE_URL = process.env.MANUAL_URL || 'http://127.0.0.1:5174';
export const SHOTS_DIR =
  process.env.MANUAL_SHOTS || path.join(process.env.TEMP || '.', 'opencode', 'manual-shots');
fs.mkdirSync(SHOTS_DIR, { recursive: true });

export const trackManager = new TrackManager();
export const industrial = trackManager.getBuiltTrack('industrial-circuit');
export const trackCollision = new TrackCollision(industrial);
export const ROAD_LIMIT = industrial.roadWidth / 2 - 15 + 0.75;

const OBSERVER = () => {
  const m = {
    texts: [],
    imgs: [],
    audio: { created: [] },
    errors: [],
    clicks: [],
  };
  window.__manual = m;
  const FT = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function fillTextObserved(text, x, y, ...rest) {
    try {
      if (this.canvas && this.canvas.id === 'game-canvas') {
        m.texts.push({
          t: performance.now(),
          text: String(text),
          x,
          y,
          fill: String(this.fillStyle),
          align: this.textAlign,
        });
        if (m.texts.length > 12000) m.texts.splice(0, 6000);
      }
    } catch {
      /* ignore */
    }
    return FT.call(this, text, x, y, ...rest);
  };
  const DI = CanvasRenderingContext2D.prototype.drawImage;
  CanvasRenderingContext2D.prototype.drawImage = function drawImageObserved(...args) {
    try {
      if (this.canvas && this.canvas.id === 'game-canvas' && args.length === 5) {
        const dw = args[3];
        const dh = args[4];
        if (Math.abs(dw - 46) < 0.01 && Math.abs(dh - 26) < 0.01) {
          const tr = this.getTransform();
          m.imgs.push({
            t: performance.now(),
            x: tr.e,
            y: tr.f,
            angle: Math.atan2(tr.b, tr.a),
          });
          if (m.imgs.length > 18000) m.imgs.splice(0, 9000);
        }
      }
    } catch {
      /* ignore */
    }
    return DI.apply(this, args);
  };
  try {
    const Real = window.AudioContext || window.webkitAudioContext;
    if (Real) {
      const Observed = function ObservedAudioContext(...args) {
        const ctx = new Real(...args);
        const rec = {
          at: performance.now(),
          gains: 0,
          oscillators: 0,
          started: 0,
          buffers: 0,
          resumes: 0,
          getState: () => ctx.state,
          getSampleRate: () => ctx.sampleRate,
        };
        m.audio.created.push(rec);
        const wrap = (name, key) => {
          if (typeof ctx[name] !== 'function') return;
          const orig = ctx[name].bind(ctx);
          ctx[name] = (...a) => {
            rec[key] = (rec[key] || 0) + 1;
            const result = orig(...a);
            if (key === 'oscillators' && result && typeof result.start === 'function') {
              const start = result.start.bind(result);
              result.start = (...b) => {
                rec.started += 1;
                return start(...b);
              };
            }
            return result;
          };
        };
        wrap('createGain', 'gains');
        wrap('createOscillator', 'oscillators');
        wrap('createBufferSource', 'buffers');
        wrap('resume', 'resumes');
        const close = ctx.close.bind(ctx);
        ctx.close = (...a) => {
          rec.closed = true;
          return close(...a);
        };
        return ctx;
      };
      Observed.prototype = Real.prototype;
      window.AudioContext = Observed;
      if (window.webkitAudioContext) window.webkitAudioContext = Observed;
    }
  } catch {
    /* ignore */
  }
  window.addEventListener('error', (e) => m.errors.push(`error: ${e.message || e.error}`));
  window.addEventListener('unhandledrejection', (e) => m.errors.push(`rejection: ${e.reason}`));
  window.addEventListener(
    'pointerdown',
    (e) => {
      m.clicks.push({ t: performance.now(), target: e.target?.getAttribute?.('data-testid') || e.target?.tagName });
    },
    true,
  );
};

export function createAuditor(label) {
  const results = [];
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  function check(name, condition, detail = '') {
    const ok = Boolean(condition);
    results.push({ name, ok, detail });
    console.log(`${ok ? 'PASS' : 'FAIL'} [${label}] ${name}${detail ? ` — ${detail}` : ''}`);
    return ok;
  }
  function info(message) {
    console.log(`INFO [${label}] ${message}`);
  }
  async function launch({ headless = true, viewport = { width: 1280, height: 720 } } = {}) {
    const browser = await chromium.launch({ headless });
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    await context.addInitScript(OBSERVER);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on('pageerror', (error) => pageErrors.push(`pageerror: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error') consoleErrors.push(`console: ${message.text()}`);
    });
    page.on('requestfailed', (request) => {
      failedRequests.push(`${request.method()} ${request.url()} ${request.failure()?.errorText || ''}`);
    });
    return { browser, context, page };
  }
  function summary() {
    const failed = results.filter((r) => !r.ok);
    console.log(
      `SUMMARY [${label}] ${results.length - failed.length}/${results.length} checks passed; pageErrors=${pageErrors.length} consoleErrors=${consoleErrors.length} failedRequests=${failedRequests.length}`,
    );
    if (pageErrors.length) console.log(`PAGE ERRORS: ${pageErrors.join(' | ')}`);
    if (consoleErrors.length) console.log(`CONSOLE ERRORS: ${consoleErrors.join(' | ')}`);
    if (failedRequests.length) console.log(`FAILED REQUESTS: ${failedRequests.join(' | ')}`);
    if (failed.length) console.log(`FAILED CHECKS: ${failed.map((f) => f.name).join(' | ')}`);
    return {
      results,
      pageErrors,
      consoleErrors,
      failedRequests,
      failed: failed.length,
    };
  }
  return {
    results,
    pageErrors,
    consoleErrors,
    failedRequests,
    check,
    info,
    launch,
    summary,
  };
}

export async function screenshot(page, name) {
  const file = path.join(SHOTS_DIR, `${name}.png`);
  await page.screenshot({ path: file });
  console.log(`SHOT ${file}`);
  return file;
}

export function loc(page, testId) {
  return page.locator(`[data-testid="${testId}"]`);
}

export async function waitVisible(page, testId, timeout = 15000) {
  await loc(page, testId).first().waitFor({ state: 'visible', timeout });
}

export async function waitHidden(page, testId, timeout = 15000) {
  await loc(page, testId).first().waitFor({ state: 'hidden', timeout });
}

export async function text(page, testId) {
  return (await loc(page, testId).first().textContent())?.trim() ?? '';
}

export async function attr(page, testId, name) {
  return await loc(page, testId).first().getAttribute(name);
}

export async function click(page, testId, options = {}) {
  await loc(page, testId).first().click(options);
}

export async function currentScreen(page) {
  return page.evaluate(() => {
    const screens = [...document.querySelectorAll('.ui-screens [data-testid^="screen-"]')];
    const visible = screens.filter((el) => {
      const style = getComputedStyle(el);
      return style.display !== 'none' && style.visibility !== 'hidden' && !el.hidden;
    });
    return visible.map((el) => el.getAttribute('data-testid'));
  });
}

export async function isVisible(page, testId) {
  const count = await loc(page, testId).count();
  if (count === 0) return false;
  return loc(page, testId).first().isVisible();
}

export async function clearSaveAndReload(page, { e2e = false } = {}) {
  await page.goto(`${BASE_URL}/`);
  await page.evaluate(() => localStorage.clear());
  await page.goto(`${BASE_URL}/${e2e ? '?e2e=1' : ''}`);
  await waitVisible(page, 'screen-main-menu');
}

export async function getSave(page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('top-down-racing.save');
    return raw ? JSON.parse(raw) : null;
  });
}

export async function setSave(page, save) {
  await page.evaluate((value) => {
    localStorage.setItem('top-down-racing.save', JSON.stringify(value));
  }, save);
  await page.reload();
  await waitVisible(page, 'screen-main-menu');
}

export async function freshMainMenu(page, options = {}) {
  await clearSaveAndReload(page, options);
}

export async function openModeSelection(page) {
  await click(page, 'main-play');
  await waitVisible(page, 'screen-mode-selection');
}

export async function startIndustrialCircuit(page, { difficulty = null, from = 'play' } = {}) {
  if (from === 'play') {
    await openModeSelection(page);
    if (difficulty) {
      await click(page, `mode-difficulty-${difficulty}`);
    }
    await click(page, 'mode-circuit-select');
  } else if (from === 'track') {
    await click(page, 'main-track-selection');
    if (difficulty) {
      await click(page, `track-difficulty-${difficulty}`);
    }
  }
  await waitVisible(page, 'screen-track-selection');
  await click(page, 'track-card-industrial-circuit');
  await waitVisible(page, 'track-start');
  await click(page, 'track-start');
  await waitHidden(page, 'screen-track-selection');
  await waitVisible(page, 'game-view');
}

export async function startTimeTrialIndustrial(page) {
  await click(page, 'main-time-trial');
  await waitVisible(page, 'screen-track-selection');
  await click(page, 'track-card-industrial-circuit');
  await click(page, 'track-start');
  await waitHidden(page, 'screen-track-selection');
  await waitVisible(page, 'game-view');
}

// ---- Canvas observer readers ----

export async function latestHud(page) {
  return page.evaluate(() => {
    const texts = window.__manual?.texts || [];
    const out = {};
    const set = (key, value) => {
      if (out[key] === undefined) out[key] = value;
    };
    for (let i = texts.length - 1; i >= 0; i -= 1) {
      const entry = texts[i];
      const s = entry.text;
      if (/^TIME \d\d:\d\d\.\d\d$/.test(s)) set('timer', s);
      else if (/^\d+ KM\/H$/.test(s)) set('speedText', s);
      else if (/^DMG \d+%$/.test(s)) set('damageText', s);
      else if (/^POS \d+\/\d+$/.test(s)) set('position', s);
      else if (s === 'SOLO') set('position', s);
      else if (/^LAP \d+\/\d+$/.test(s)) set('lap', s);
      else if (/^COINS /.test(s)) set('coins', s);
      else if (/^LAP \d+:\d\d\.\d\d$/.test(s)) set('ttLap', s);
      else if (/^BEST /.test(s)) set('ttBest', s);
      else if (/^LAST /.test(s)) set('ttLast', s);
      else if (s === 'GO!') set('go', entry.t);
      else if (/^[321]$/.test(s) && entry.x > 600 && entry.x < 680) set('tick', s);
      else if (/^\d+%$/.test(s) && entry.x < 460 && entry.y > 500) set('nitro', s);
    }
    return out;
  });
}

export function parseClock(textValue) {
  const m = /^TIME (\d\d):(\d\d)\.(\d\d)$/.exec(textValue || '');
  if (!m) return null;
  return Number(m[1]) * 60000 + Number(m[2]) * 1000 + Number(m[3]) * 10;
}

export async function playerTransform(page, cars = 6) {
  return page.evaluate((carCount) => {
    const imgs = window.__manual?.imgs || [];
    if (imgs.length === 0) return null;
    if (carCount === 1) {
      const p = imgs[imgs.length - 1];
      return { ...p };
    }
    // Group consecutive car draws by frame (gaps > 4ms separate frames).
    let end = imgs.length;
    while (end > 0) {
      let start = end - 1;
      while (start > 0 && imgs[start].t - imgs[start - 1].t <= 4) start -= 1;
      const group = imgs.slice(start, end);
      if (group.length === carCount) {
        const p = group[group.length - 1];
        return { ...p };
      }
      end = start;
    }
    return null;
  }, cars);
}

export async function allCarTransforms(page, cars = 6) {
  return page.evaluate((carCount) => {
    const imgs = window.__manual?.imgs || [];
    let end = imgs.length;
    while (end > 0) {
      let start = end - 1;
      while (start > 0 && imgs[start].t - imgs[start - 1].t <= 4) start -= 1;
      const group = imgs.slice(start, end);
      if (group.length === carCount) return group.map((p) => ({ ...p }));
      end = start;
    }
    return [];
  }, cars);
}

export async function firstPlayerMovementTime(page, fromPerf, cars = 6, startBehind = 0) {
  return page.evaluate(
    ({ from, carCount, behind }) => {
      const imgs = window.__manual?.imgs || [];
      // Establish the player's initial grid position from draws at/after `from`.
      const frameGroups = [];
      let i = 0;
      while (i < imgs.length) {
        if (imgs[i].t < from) {
          i += 1;
          continue;
        }
        let j = i + 1;
        while (j < imgs.length && imgs[j].t - imgs[j - 1].t <= 4) j += 1;
        if (j - i === carCount) frameGroups.push(imgs.slice(i, j));
        i = j;
      }
      if (frameGroups.length === 0) return null;
      const playerAt = (group) => group[group.length - 1];
      // Allow a frame or two for the first rendered draw after the query point.
      const origin = playerAt(frameGroups[0]);
      const startIndex = Math.min(frameGroups.length - 1, behind + 1);
      const base = playerAt(frameGroups[startIndex]);
      for (let k = startIndex + 1; k < frameGroups.length; k += 1) {
        const p = playerAt(frameGroups[k]);
        if (Math.hypot(p.x - base.x, p.y - base.y) > 0.5) {
          return { t: p.t, x: p.x, y: p.y, dx: p.x - base.x, dy: p.y - base.y, origin };
        }
      }
      return null;
    },
    { from: fromPerf, carCount: cars, behind: startBehind },
  );
}

export async function firstSpeedMovementTime(page, fromPerf) {
  return page.evaluate((from) => {
    const texts = window.__manual?.texts || [];
    for (const entry of texts) {
      if (entry.t < from) continue;
      const m = /^(\d+) KM\/H$/.exec(entry.text);
      if (m && Number(m[1]) > 0) return { t: entry.t, speed: Number(m[1]) };
    }
    return null;
  }, fromPerf);
}

export async function textHistory(page, regexSource, flags = '', fromPerf = 0) {
  return page.evaluate(
    ({ source, fl, from }) => {
      const re = new RegExp(source, fl);
      return (window.__manual?.texts || [])
        .filter((e) => e.t >= from && re.test(e.text))
        .map((e) => ({ t: e.t, text: e.text, x: e.x, y: e.y, fill: e.fill }));
    },
    { source: regexSource, fl: flags, from: fromPerf },
  );
}

export async function audioSummary(page) {
  return page.evaluate(() => {
    const created = window.__manual?.audio?.created || [];
    return created.map((r) => ({
      at: r.at,
      gains: r.gains,
      oscillators: r.oscillators,
      started: r.started,
      buffers: r.buffers,
      resumes: r.resumes,
      state: typeof r.getState === 'function' ? r.getState() : 'unknown',
      sampleRate: typeof r.getSampleRate === 'function' ? r.getSampleRate() : 0,
      closed: Boolean(r.closed),
    }));
  });
}

export async function canvasSample(page, testId = 'game-canvas', grid = 5) {
  return page.evaluate(
    ({ id, n }) => {
      const canvas = document.querySelector(`[data-testid="${id}"]`) || document.getElementById(id);
      if (!canvas) return null;
      const rect = canvas.getBoundingClientRect();
      const ctx = canvas.getContext('2d');
      const colours = new Set();
      let nonBlank = 0;
      for (let gy = 0; gy < n; gy += 1) {
        for (let gx = 0; gx < n; gx += 1) {
          const sx = Math.min(canvas.width - 2, Math.floor(((gx + 0.5) / n) * canvas.width));
          const sy = Math.min(canvas.height - 2, Math.floor(((gy + 0.5) / n) * canvas.height));
          const data = ctx.getImageData(sx, sy, 2, 2).data;
          for (let i = 0; i < data.length; i += 4) {
            const key = `${data[i]},${data[i + 1]},${data[i + 2]},${data[i + 3]}`;
            colours.add(key);
            if (data[i] + data[i + 1] + data[i + 2] > 20) nonBlank += 1;
          }
        }
      }
      return {
        width: canvas.width,
        height: canvas.height,
        clientWidth: canvas.clientWidth,
        clientHeight: canvas.clientHeight,
        rectWidth: rect.width,
        rectHeight: rect.height,
        distinctColours: colours.size,
        nonBlank,
      };
    },
    { id: testId, n: grid },
  );
}

export async function pageMetrics(page) {
  return page.evaluate(() => ({
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    scrollHeight: document.documentElement.scrollHeight,
    bodyScrollWidth: document.body.scrollWidth,
    bodyScrollHeight: document.body.scrollHeight,
    canvas: (() => {
      const c = document.getElementById('game-canvas');
      if (!c) return null;
      const r = c.getBoundingClientRect();
      return {
        width: c.width,
        height: c.height,
        clientWidth: c.clientWidth,
        clientHeight: c.clientHeight,
        rectWidth: r.width,
        rectHeight: r.height,
        left: r.left,
        top: r.top,
      };
    })(),
    dpr: window.devicePixelRatio,
  }));
}

// ---- Keyboard helpers and pursuit driving ----

export function normalizeAngle(angle) {
  let value = angle;
  while (value > Math.PI) value -= Math.PI * 2;
  while (value < -Math.PI) value += Math.PI * 2;
  return value;
}

export async function setHeld(page, code, down, held) {
  if (held[code] === down) return;
  held[code] = down;
  if (down) await page.keyboard.down(code);
  else await page.keyboard.up(code).catch(() => {});
}

export async function releaseAll(page, held) {
  for (const code of Object.keys(held)) {
    if (held[code]) {
      held[code] = false;
      await page.keyboard.up(code).catch(() => {});
    }
  }
}

export function pointAtArc(arc) {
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

export async function playerStateFromObserver(page, cars = 6) {
  return playerTransform(page, cars);
}

// Drives along the Industrial Circuit centerline toward an optional target
// obstacle, using only real keyboard events. Uses observer transforms for car
// position/angle and estimates speed from frame-to-frame displacement.
export async function driveIntoObstacleObserver(page, obstacle, { cars = 6, timeoutMs = 45000, damageBefore = 0 } = {}) {
  const obstaclePoint = trackCollision.nearestCenterlinePoint(obstacle.x, obstacle.y);
  const obstacleArc = obstaclePoint.arcLength;
  const held = {};
  const deadline = Date.now() + timeoutMs;
  let prev = await playerStateFromObserver(page, cars);
  let prevT = Date.now();
  await setHeld(page, 'KeyW', true, held);
  try {
    while (Date.now() < deadline) {
      const player = await playerStateFromObserver(page, cars);
      if (!player) {
        await page.waitForTimeout(20);
        continue;
      }
      const now = Date.now();
      const dt = Math.max(1, now - prevT) / 1000;
      const speed = prev ? Math.hypot(player.x - prev.x, player.y - prev.y) / dt : 0;
      prev = player;
      prevT = now;
      const hud = await latestHud(page);
      const dmg = Number(/^DMG (\d+)%$/.exec(hud.damageText || '')?.[1] || 0);
      if (dmg > damageBefore) return true;

      const nearest = trackCollision.nearestCenterlinePoint(player.x, player.y);
      const toObstacle = Math.hypot(obstacle.x - player.x, obstacle.y - player.y);
      const arcAhead =
        ((obstacleArc - nearest.arcLength) % industrial.lapLength + industrial.lapLength) %
        industrial.lapLength;
      const approaching = arcAhead < 300 || arcAhead > industrial.lapLength - 140;

      let target;
      if (toObstacle < 130) {
        target = { x: obstacle.x, y: obstacle.y };
      } else {
        const lookAhead = 95 + Math.min(85, speed * 0.3);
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
      const tooFast = speed > 185 || (Math.abs(error) > 0.35 && speed > 120);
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

export async function driveToBarrierObserver(page, { cars = 6, timeoutMs = 10000, damageBefore = 0 } = {}) {
  const held = {};
  const deadline = Date.now() + timeoutMs;
  await setHeld(page, 'KeyW', true, held);
  try {
    await page.waitForTimeout(250);
    await setHeld(page, 'KeyD', true, held);
    while (Date.now() < deadline) {
      const hud = await latestHud(page);
      const dmg = Number(/^DMG (\d+)%$/.exec(hud.damageText || '')?.[1] || 0);
      if (dmg > damageBefore) return true;
      await page.waitForTimeout(50);
    }
  } finally {
    await releaseAll(page, held);
  }
  return false;
}

export async function waitForHud(page, predicate, { timeout = 10000, poll = 60 } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const hud = await latestHud(page);
    if (predicate(hud)) return hud;
    await page.waitForTimeout(poll);
  }
  return latestHud(page);
}

export async function waitForAnyText(page, regexSource, { fromPerf = 0, timeout = 10000 } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const found = await textHistory(page, regexSource, '', fromPerf);
    if (found.length > 0) return found[found.length - 1];
    await page.waitForTimeout(30);
  }
  return null;
}

export async function waitForScreen(page, testId, timeout = 15000) {
  await waitVisible(page, testId, timeout);
}

export async function waitForGameRestartReady(page, timeout = 15000) {
  await waitVisible(page, 'game-view', timeout);
}

export async function e2eSnapshot(page) {
  return page.evaluate(() => window.__racingGame?.getSnapshot?.() || null);
}

export async function waitForE2e(page, predicate, { timeout = 120000, arg = null, poll = 100 } = {}) {
  const deadline = Date.now() + timeout;
  while (Date.now() < deadline) {
    const snapshot = await e2eSnapshot(page);
    if (snapshot && predicate(snapshot)) return snapshot;
    await page.waitForTimeout(poll);
  }
  return null;
}

export async function releaseAllKeys(page, keys) {
  for (const key of keys) await page.keyboard.up(key).catch(() => {});
}

export async function pressEscape(page) {
  await page.keyboard.press('Escape');
}

export async function overlayVisible(page, screenTestId = null) {
  if (screenTestId) return isVisible(page, screenTestId);
  return page.evaluate(() => [...document.querySelectorAll('[data-testid^="screen-"]')].some((el) => {
    const s = getComputedStyle(el);
    return s.display !== 'none' && s.visibility !== 'hidden' && !el.hidden && el.classList.contains('overlay-scrim');
  }));
}

export async function visibleToasts(page) {
  return page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="toast"]')].map((el) => ({
      kind: el.getAttribute('data-kind'),
      text: (el.textContent || '').trim(),
    })),
  );
}
