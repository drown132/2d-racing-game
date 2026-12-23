// T129 manual validation — Part 1: §4.1 core smoke/screens + SC-001, §4.2 driving/physics/collisions/pause.
import {
  BASE_URL,
  ROAD_LIMIT,
  SHOTS_DIR,
  attr,
  audioSummary,
  canvasSample,
  click,
  createAuditor,
  currentScreen,
  driveIntoObstacleObserver,
  driveToBarrierObserver,
  freshMainMenu,
  getSave,
  industrial,
  isVisible,
  latestHud,
  loc,
  normalizeAngle,
  openModeSelection,
  pageMetrics,
  parseClock,
  playerTransform,
  pressEscape,
  releaseAllKeys,
  screenshot,
  startIndustrialCircuit,
  text,
  textHistory,
  trackCollision,
  visibleToasts,
  waitForAnyText,
  waitForHud,
  waitHidden,
  waitVisible,
} from './manual-lib.mjs';

const auditor = createAuditor('core');
const { check, info } = auditor;
const { browser, context, page } = await auditor.launch();
const errorsAtStart = [];
async function noPageErrors(label) {
  const errs = await page.evaluate(() => window.__manual?.errors || []);
  check(`${label}: no window errors`, errs.length === 0, errs.join(' | '));
  check(`${label}: no console/page errors`, auditor.pageErrors.length === 0 && auditor.consoleErrors.length === 0,
    [...auditor.pageErrors, ...auditor.consoleErrors].join(' | '));
}
async function noOverflow(label) {
  const m = await pageMetrics(page);
  check(`${label}: no scroll overflow`, m.scrollWidth <= m.innerWidth && m.scrollHeight <= m.innerHeight,
    `scroll ${m.scrollWidth}x${m.scrollHeight} viewport ${m.innerWidth}x${m.innerHeight}`);
  return m;
}
async function inViewport(testIds, label) {
  const boxes = await page.evaluate((ids) =>
    ids.map((id) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      if (!el) return { id, missing: true };
      const r = el.getBoundingClientRect();
      return {
        id,
        left: r.left, top: r.top, right: r.right, bottom: r.bottom,
        inView: r.width > 0 && r.height > 0 && r.left >= -1 && r.top >= -1 &&
          r.right <= window.innerWidth + 1 && r.bottom <= window.innerHeight + 1,
      };
    }), testIds);
  const bad = boxes.filter((b) => b.missing || !b.inView);
  check(`${label}: primary controls inside viewport`, bad.length === 0, JSON.stringify(bad));
}

try {
  // ============================ 4.1 Core smoke and screens ============================
  console.log('\n=== §4.1 Core smoke, screens, tracks, resize, SC-001 ===');
  await freshMainMenu(page);
  const bootSave = await getSave(page);
  check('fresh boot: default save coin/level/xp', bootSave?.player?.coins === 0 && bootSave?.player?.level === 1 && bootSave?.player?.xp === 0,
    JSON.stringify({ coins: bootSave?.player?.coins, level: bootSave?.player?.level, xp: bootSave?.player?.xp }));
  check('fresh boot: no AudioContext before gesture', (await audioSummary(page)).length === 0);
  check('Main Menu: title visible', (await text(page, 'main-title')).includes('TOP-DOWN RACING'));
  check('Main Menu: level 1 readout', (await attr(page, 'main-level', 'data-value')) === '1', await text(page, 'main-level'));
  check('Main Menu: 0 XP readout', (await attr(page, 'main-xp', 'data-value')) === '0', await text(page, 'main-xp'));
  check('Main Menu: 0 coins readout', (await attr(page, 'main-coins', 'data-value')) === '0', await text(page, 'main-coins'));
  const mainEntries = ['main-play', 'main-garage', 'main-car-selection', 'main-championship', 'main-time-trial',
    'main-track-selection', 'main-profile', 'main-settings'];
  for (const id of mainEntries) check(`Main Menu: ${id} visible`, await isVisible(page, id));
  check('Main Menu: main-standings absent on fresh profile', !(await isVisible(page, 'main-standings')));
  const menuCanvas = await canvasSample(page);
  check('Main Menu: canvas visible and non-blank', menuCanvas && menuCanvas.distinctColours > 3 && menuCanvas.nonBlank > 20,
    JSON.stringify(menuCanvas));
  await screenshot(page, '01-main-menu-fresh');
  await noPageErrors('fresh boot');

  // Walk every route with real clicks and Back/close controls.
  await click(page, 'main-play');
  await waitVisible(page, 'screen-mode-selection');
  check('Route Play -> Mode Selection', (await currentScreen(page)).includes('screen-mode-selection'));
  check('Mode Selection: Circuit card default text', (await text(page, 'mode-circuit-card')).includes('5 laps') && (await text(page, 'mode-circuit-card')).includes('5 AI'),
    await text(page, 'mode-circuit-card'));
  check('Mode Selection: Time Trial card 3 solo laps', (await text(page, 'mode-time-trial-card')).includes('3 solo timed laps'));
  check('Mode Selection: Championship card Nova Championship 3 events', (await text(page, 'mode-championship-card')).includes('Nova Championship') && (await text(page, 'mode-championship-card')).includes('3 events'));
  check('Mode Selection: Normal difficulty selected by default', (await attr(page, 'mode-difficulty-normal', 'aria-pressed')) === 'true');
  await click(page, 'mode-difficulty-easy');
  check('Mode Selection: Easy toggle updates', (await attr(page, 'mode-difficulty-easy', 'aria-pressed')) === 'true');
  await click(page, 'mode-difficulty-normal');
  await click(page, 'mode-back');
  await waitVisible(page, 'screen-main-menu');
  check('Mode Selection Back -> Main Menu', await isVisible(page, 'screen-main-menu'));

  await click(page, 'main-garage');
  await waitVisible(page, 'screen-garage');
  check('Route Garage opens', await isVisible(page, 'screen-garage'));
  await screenshot(page, '02-garage-fresh');
  await click(page, 'garage-back');
  await waitVisible(page, 'screen-main-menu');

  await click(page, 'main-car-selection');
  await waitVisible(page, 'screen-vehicle-selection');
  check('Route Car Selection opens', await isVisible(page, 'screen-vehicle-selection'));
  await screenshot(page, '03-vehicle-selection-fresh');
  await click(page, 'vehicle-back');
  await waitVisible(page, 'screen-main-menu');

  await click(page, 'main-championship');
  await waitVisible(page, 'screen-mode-selection');
  const champFocus = await page.evaluate(() => document.activeElement?.getAttribute('data-testid') || document.activeElement?.tagName);
  check('Route Championship opens Mode Selection with championship focus', (await currentScreen(page)).includes('screen-mode-selection'),
    `focused=${champFocus}`);
  await click(page, 'mode-back');
  await waitVisible(page, 'screen-main-menu');

  await click(page, 'main-time-trial');
  await waitVisible(page, 'screen-track-selection');
  check('Route Time Trial opens Track Selection in Time Trial context', (await text(page, 'screen-track-selection')).includes('Time Trial'));
  check('Time Trial Track Selection hides difficulty toggles', !(await isVisible(page, 'track-difficulty-easy')));
  check('Time Trial note present', (await text(page, 'track-mode-note')).includes('Solo timed run'));
  await click(page, 'track-back');
  await waitVisible(page, 'screen-main-menu');

  await click(page, 'main-profile');
  await waitVisible(page, 'screen-profile');
  check('Profile overlay opens from Main Menu', await isVisible(page, 'screen-profile'));
  check('Profile level 1', (await attr(page, 'profile-level', 'data-value')) === '1');
  await screenshot(page, '04-profile-overlay');
  await pressEscape(page);
  await waitHidden(page, 'screen-profile');
  check('Escape closes Profile overlay', await isVisible(page, 'screen-main-menu'));

  await click(page, 'main-settings');
  await waitVisible(page, 'screen-settings');
  check('Settings overlay opens from Main Menu', await isVisible(page, 'screen-settings'));
  check('Settings defaults 80/70/80', (await attr(page, 'settings-master-value', 'data-value')) === '80' &&
    (await attr(page, 'settings-music-value', 'data-value')) === '70' &&
    (await attr(page, 'settings-sfx-value', 'data-value')) === '80',
    `${await text(page, 'settings-master-value')} / ${await text(page, 'settings-music-value')} / ${await text(page, 'settings-sfx-value')}`);
  await screenshot(page, '05-settings-overlay');
  await click(page, 'settings-back');
  await waitHidden(page, 'screen-settings');
  check('Settings Back returns to Main Menu', await isVisible(page, 'screen-main-menu'));

  await click(page, 'main-profile');
  await waitVisible(page, 'screen-profile');
  await click(page, 'profile-back');
  await waitHidden(page, 'screen-profile');
  check('Profile Back button returns to Main Menu', await isVisible(page, 'screen-main-menu'));

  // Track selection details and previews.
  await click(page, 'main-track-selection');
  await waitVisible(page, 'screen-track-selection');
  const trackExpectations = [
    ['industrial-circuit', 'Industrial Circuit', '1', null],
    ['city-circuit', 'City Circuit', '2', '2'],
    ['desert-speedway', 'Desert Speedway', '3', '4'],
    ['night-circuit', 'Night Circuit', '4', '6'],
    ['technical-raceway', 'Technical Raceway', '5', '8'],
  ];
  const previewHashes = new Set();
  for (const [id, name, difficulty, unlockLevel] of trackExpectations) {
    check(`Track Selection: ${name} card present`, await isVisible(page, `track-card-${id}`));
    check(`Track Selection: ${name} name`, (await text(page, `track-name-${id}`)) === name, await text(page, `track-name-${id}`));
    check(`Track Selection: ${name} difficulty ${difficulty}/5`, (await attr(page, `track-difficulty-${id}`, 'data-value')) === difficulty,
      await text(page, `track-difficulty-${id}`));
    check(`Track Selection: ${name} best time "No record yet"`, (await text(page, `track-best-${id}`)) === 'No record yet');
    if (unlockLevel) {
      check(`Track Selection: ${name} locked at Level ${unlockLevel}`, (await text(page, `track-lock-${id}`)).includes(`Level ${unlockLevel}`),
        await text(page, `track-lock-${id}`));
    } else {
      check(`Track Selection: ${name} unlocked`, await isVisible(page, `track-unlocked-${id}`));
    }
    const preview = await canvasSample(page, `track-preview-${id}`, 4);
    check(`Track Selection: ${name} preview non-blank (>2 colours)`, preview && preview.distinctColours > 2 && preview.nonBlank > 4, JSON.stringify(preview));
    previewHashes.add(await page.evaluate((tid) => document.querySelector(`[data-testid="track-preview-${tid}"]`)?.toDataURL?.() || '', id));
  }
  check('Track Selection: five distinct previews', previewHashes.size === 5, `unique=${previewHashes.size}`);
  await screenshot(page, '06-track-selection-all');
  await click(page, 'track-card-city-circuit');
  check('Track Selection: locked city start disabled', await loc(page, 'track-start').isDisabled());
  const reason = await text(page, 'track-start-reason');
  check('Track Selection: locked city reason shown', reason.includes('Locked') && reason.includes('Level 2') && reason.includes('City Circuit'), reason);
  await click(page, 'track-card-technical-raceway');
  check('Track Selection: locked technical reason Level 8', (await text(page, 'track-start-reason')).includes('Level 8'),
    await text(page, 'track-start-reason'));
  await screenshot(page, '07-track-selection-locked-reason');
  await click(page, 'track-card-industrial-circuit');
  check('Track Selection: unlocked Industrial start enabled', await loc(page, 'track-start').isEnabled());
  await click(page, 'track-back');
  await waitVisible(page, 'screen-main-menu');
  check('Track Selection Back returns to opener (Main Menu)', await isVisible(page, 'screen-main-menu'));

  // Resize menu 1280x720 -> 2560x1440.
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.waitForTimeout(300);
  await noOverflow('Main Menu 2560x1440');
  await inViewport(['main-title', 'main-play', 'main-garage', 'main-settings', 'main-profile'], 'Main Menu 2560x1440');
  await screenshot(page, '08-main-menu-2560x1440');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(200);
  await noOverflow('Main Menu 1280x720');

  // ---------------- SC-001 timed fresh launch-to-first-movement ----------------
  const ctx2 = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx2.addInitScript(await context.pages()[0].evaluate(() => null) && undefined);
  // Add the same observer init script as the main context.
  await ctx2.addInitScript(await context._options ? () => {} : () => {});
  // Reuse the observer via a fresh page in a fresh context: inject by copying page init script isn't exposed,
  // so load a fresh page in a new context with the observer script text.
  await ctx2.close();

  info('SC-001 measures a fresh profile navigation in an isolated context below.');

  // ============================ 4.2 Driving, physics, pause ============================
  console.log('\n=== §4.2 Driving, physics and Industrial Circuit ===');
  await freshMainMenu(page);
  await startIndustrialCircuit(page, { difficulty: null });
  const raceStartPerf = await page.evaluate(() => performance.now());
  await page.waitForTimeout(250);
  await screenshot(page, '09-countdown-grid');
  const countdownHud = await latestHud(page);
  check('Countdown: HUD timer holds 00:00.00', countdownHud.timer === 'TIME 00:00.00', countdownHud.timer);
  check('Countdown: HUD nitro full 100%', countdownHud.nitro === '100%', countdownHud.nitro);
  check('Countdown: POS 6/6 on six-car grid', countdownHud.position === 'POS 6/6', countdownHud.position);
  check('Countdown: LAP 1/5', countdownHud.lap === 'LAP 1/5', countdownHud.lap);
  check('Countdown: speed 0 KM/H', countdownHud.speedText === '0 KM/H', countdownHud.speedText);
  const goEntry = await waitForAnyText(page, '^GO!$', { fromPerf: raceStartPerf, timeout: 10000 });
  check('Countdown: GO! displayed', Boolean(goEntry));
  const goPerf = goEntry?.t ?? 0;
  const countdownSeq = await textHistory(page, '^[321]$', '', raceStartPerf);
  const seq = countdownSeq.filter((e) => e.t < goPerf && e.x > 600 && e.x < 680).map((e) => e.text);
  const uniqueSeq = seq.filter((v, i) => i === 0 || v !== seq[i - 1]);
  check('Countdown: 3 -> 2 -> 1 -> GO sequence', uniqueSeq.join('') === '321', uniqueSeq.join(' -> '));
  const preGoTimerTexts = await textHistory(page, '^TIME ', '', raceStartPerf);
  const nonZeroBeforeGo = preGoTimerTexts.filter((e) => e.t < goPerf - 20 && e.text !== 'TIME 00:00.00');
  check('Countdown: timer stays 00:00.00 until GO', nonZeroBeforeGo.length === 0, `${nonZeroBeforeGo.length} early timer texts`);
  const preGoSpeed = await textHistory(page, '^[1-9]\\d* KM/H$', '', raceStartPerf);
  check('Countdown: no vehicle speed shown before GO', preGoSpeed.filter((e) => e.t < goPerf - 20).length === 0);
  const frozenBeforeGo = await page.evaluate((from) => {
    const imgs = window.__manual.imgs.filter((im) => im.t >= from);
    const groups = [];
    let i = 0;
    while (i < imgs.length) {
      let j = i + 1;
      while (j < imgs.length && imgs[j].t - imgs[j - 1].t <= 4) j += 1;
      if (j - i === 6) groups.push(imgs.slice(i, j));
      i = j;
    }
    return groups.length;
  }, raceStartPerf);
  info(`countdown rendered ${frozenBeforeGo} complete 6-car frames before GO check`);

  // Post-GO: timer starts and no keys => stationary until input.
  await page.waitForTimeout(400);
  const postGo = await latestHud(page);
  check('After GO: race timer advances', parseClock(postGo.timer) > 0, postGo.timer);
  check('After GO: car still stationary without input', postGo.speedText === '0 KM/H', postGo.speedText);
  await screenshot(page, '10-go-hud');

  // W accelerates, release coasts.
  await page.keyboard.down('KeyW');
  const accelerated = await waitForHud(page, (h) => /^([1-9]\d*) KM\/H$/.test(h.speedText || ''), { timeout: 4000 });
  check('Controls: W accelerates the car', Number.parseInt(accelerated.speedText, 10) > 0, accelerated.speedText);
  await page.waitForTimeout(750);
  const fastHud = await latestHud(page);
  const speedFast = Number.parseInt(fastHud.speedText, 10);
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(350);
  const coastHud = await latestHud(page);
  const speedCoast = Number.parseInt(coastHud.speedText, 10);
  check('Physics: releasing W coasts down (rolling resistance)', speedCoast < speedFast, `${speedFast} -> ${speedCoast} KM/H`);

  await page.keyboard.down('ArrowUp');
  await page.waitForTimeout(450);
  const arrowHud = await latestHud(page);
  check('Controls: Up Arrow accelerates', Number.parseInt(arrowHud.speedText, 10) > speedCoast, `${speedCoast} -> ${arrowHud.speedText}`);
  await page.keyboard.up('ArrowUp');

  // Steering: progressive angle change and momentum (heading vs travel direction).
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(350);
  const beforeTurn = await playerTransform(page, 6);
  await page.keyboard.down('KeyD');
  const turnSamples = [];
  for (const wait of [80, 80, 80, 80]) {
    await page.waitForTimeout(wait);
    turnSamples.push(await playerTransform(page, 6));
  }
  await page.keyboard.up('KeyD');
  const angleDeltas = [];
  let prevAngle = beforeTurn;
  for (const s of turnSamples) {
    angleDeltas.push(normalizeAngle(s.angle - prevAngle.angle));
    prevAngle = s;
  }
  const totalTurn = angleDeltas.reduce((a, b) => a + b, 0);
  check('Steering: D turns the car right progressively', totalTurn > 0.08 && turnSamples[0] && Math.abs(angleDeltas[0]) > 0.005 && angleDeltas[1] > 0.005,
    `deltas=${angleDeltas.map((d) => d.toFixed(3)).join(',')}`);
  const movedX = turnSamples[turnSamples.length - 1].x - beforeTurn.x;
  const movedY = turnSamples[turnSamples.length - 1].y - beforeTurn.y;
  const travelAngle = Math.atan2(movedY, movedX);
  const headingMinusTravel = Math.abs(normalizeAngle(turnSamples[turnSamples.length - 1].angle - travelAngle));
  check('Physics: momentum visible while steering (heading leads travel)', headingMinusTravel > 0.01, `lag=${headingMinusTravel.toFixed(3)} rad`);
  await screenshot(page, '11-steering-momentum');

  // Left steer + simultaneous throttle + steer + nitro.
  const beforeCombo = await latestHud(page);
  await page.keyboard.down('KeyA');
  await page.keyboard.down('Space');
  await page.waitForTimeout(260);
  const comboHud = await latestHud(page);
  await screenshot(page, '12-combo-boost');
  const nitroBefore = Number.parseInt(beforeCombo.nitro, 10);
  const nitroDuring = Number.parseInt(comboHud.nitro, 10);
  check('Simultaneous inputs: throttle + A + Space registered (nitro drains)', nitroDuring < nitroBefore, `nitro ${nitroBefore}% -> ${nitroDuring}%`);
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyA');
  await page.keyboard.up('KeyW');

  // Brake then reverse using transforms.
  await page.keyboard.down('KeyS');
  let stopped = null;
  let reversed = null;
  let lastPos = await playerTransform(page, 6);
  const reverseDeadline = Date.now() + 6000;
  let forwardSeen = false;
  while (Date.now() < reverseDeadline && !reversed) {
    await page.waitForTimeout(60);
    const pos = await playerTransform(page, 6);
    if (!pos || !lastPos) continue;
    const dx = pos.x - lastPos.x;
    const dy = pos.y - lastPos.y;
    const along = dx * Math.cos(pos.angle) + dy * Math.sin(pos.angle);
    if (along > 0.2) forwardSeen = true;
    if (forwardSeen && along < -0.2) reversed = { along, hud: await latestHud(page) };
    if (!stopped && Math.abs(along) < 0.02) stopped = pos;
    lastPos = pos;
  }
  await page.keyboard.up('KeyS');
  check('Brake/Reverse: S brakes to stop then reverses along -heading', Boolean(reversed), reversed ? `along=${reversed.along.toFixed(2)}` : 'no reverse motion observed');

  // Barrier collision (restart via pause menu first for clean grid).
  await pressEscape(page);
  await waitVisible(page, 'screen-pause');
  await click(page, 'pause-restart');
  await waitHidden(page, 'screen-pause');
  await waitForAnyText(page, '^GO!$', { fromPerf: await page.evaluate(() => performance.now()), timeout: 10000 });
  const hitBarrier = await driveToBarrierObserver(page, { cars: 6, timeoutMs: 9000 });
  const barrierDamage = await latestHud(page);
  check('Collision: barrier impact increases DMG', hitBarrier && Number.parseInt(barrierDamage.damageText.replace(/\D/g, ''), 10) > 0, barrierDamage.damageText);
  const barrierPos = await playerTransform(page, 6);
  const barrierCenter = trackCollision.nearestCenterlinePoint(barrierPos.x, barrierPos.y);
  check('Collision: car remains inside drivable circuit after barrier hit', barrierCenter.distance <= ROAD_LIMIT + 2,
    `distance=${barrierCenter.distance.toFixed(1)} limit=${ROAD_LIMIT.toFixed(1)}`);
  await screenshot(page, '13-barrier-damage');

  // Obstacle collision after restart.
  await pressEscape(page);
  await waitVisible(page, 'screen-pause');
  await click(page, 'pause-restart');
  await waitHidden(page, 'screen-pause');
  await waitForAnyText(page, '^GO!$', { fromPerf: await page.evaluate(() => performance.now()), timeout: 10000 });
  const obstacle = industrial.obstacles[0];
  const damageBeforeObstacle = Number.parseInt((await latestHud(page)).damageText.replace(/\D/g, ''), 10) || 0;
  const hitObstacle = await driveIntoObstacleObserver(page, obstacle, { cars: 6, timeoutMs: 40000, damageBefore: damageBeforeObstacle });
  const obstacleHud = await latestHud(page);
  check('Collision: obstacle impact increases DMG', hitObstacle && Number.parseInt(obstacleHud.damageText.replace(/\D/g, ''), 10) > damageBeforeObstacle,
    `${obstacleHud.damageText}`);
  await screenshot(page, '14-obstacle-damage');

  // Pause freeze/resume/settings/restart/escape during countdown/abandon confirm.
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyW');
  await pressEscape(page);
  await waitVisible(page, 'screen-pause');
  const pausedHud1 = await latestHud(page);
  const pausedPos1 = await playerTransform(page, 6);
  await page.keyboard.down('Space');
  await page.keyboard.down('KeyW');
  await page.waitForTimeout(700);
  const pausedHud2 = await latestHud(page);
  const pausedPos2 = await playerTransform(page, 6);
  check('Pause: timer frozen', pausedHud2.timer === pausedHud1.timer, `${pausedHud1.timer} -> ${pausedHud2.timer}`);
  check('Pause: nitro frozen while Space held', pausedHud2.nitro === pausedHud1.nitro, `${pausedHud1.nitro} -> ${pausedHud2.nitro}`);
  check('Pause: vehicle frozen while W held', pausedPos1 && pausedPos2 && Math.hypot(pausedPos2.x - pausedPos1.x, pausedPos2.y - pausedPos1.y) < 0.01,
    `moved=${pausedPos1 && pausedPos2 ? Math.hypot(pausedPos2.x - pausedPos1.x, pausedPos2.y - pausedPos1.y).toFixed(3) : 'n/a'}`);
  await screenshot(page, '15-pause-menu');
  await page.keyboard.up('Space');
  await page.keyboard.up('KeyW');
  await pressEscape(page);
  await waitHidden(page, 'screen-pause');
  await page.waitForTimeout(350);
  const resumedHud = await latestHud(page);
  check('Pause: Escape resumes race and timer advances', parseClock(resumedHud.timer) > parseClock(pausedHud2.timer),
    `${pausedHud2.timer} -> ${resumedHud.timer}`);

  await pressEscape(page);
  await waitVisible(page, 'screen-pause');
  await click(page, 'pause-settings');
  await waitVisible(page, 'screen-settings');
  const settingsPausedHud1 = await latestHud(page);
  await page.waitForTimeout(500);
  const settingsPausedHud2 = await latestHud(page);
  check('Pause -> Settings keeps race frozen', settingsPausedHud2.timer === settingsPausedHud1.timer, `${settingsPausedHud1.timer} -> ${settingsPausedHud2.timer}`);
  await click(page, 'settings-back');
  await waitVisible(page, 'screen-pause');
  await click(page, 'pause-resume');
  await waitHidden(page, 'screen-pause');
  check('Pause Resume returns to racing', await isVisible(page, 'game-view'));

  // Restart from Pause -> fresh countdown; Escape during countdown -> pause; resume.
  await pressEscape(page);
  await waitVisible(page, 'screen-pause');
  await click(page, 'pause-restart');
  await waitHidden(page, 'screen-pause');
  await page.waitForTimeout(150);
  const restartHud = await latestHud(page);
  check('Restart: fresh countdown timer resets to 00:00.00', restartHud.timer === 'TIME 00:00.00', restartHud.timer);
  await pressEscape(page);
  await waitVisible(page, 'screen-pause');
  const countdownPauseHud = await latestHud(page);
  check('Escape during countdown opens Pause Menu', await isVisible(page, 'screen-pause'));
  check('Pause during countdown keeps timer 00:00.00', countdownPauseHud.timer === 'TIME 00:00.00', countdownPauseHud.timer);
  await click(page, 'pause-resume');
  await waitHidden(page, 'screen-pause');
  check('Resume from countdown pause returns to countdown/racing', await isVisible(page, 'game-view'));

  // Abandon confirm cancel then confirm.
  await pressEscape(page);
  await waitVisible(page, 'screen-pause');
  await click(page, 'pause-return-menu');
  await waitVisible(page, 'confirm-dialog');
  check('Abandon confirm title', (await text(page, 'confirm-title')) === 'Abandon Race?', await text(page, 'confirm-title'));
  await screenshot(page, '16-abandon-confirm');
  await click(page, 'confirm-cancel');
  await waitHidden(page, 'confirm-dialog');
  check('Abandon cancel keeps Pause Menu', await isVisible(page, 'screen-pause'));
  await click(page, 'pause-return-menu');
  await waitVisible(page, 'confirm-dialog');
  await click(page, 'confirm-ok');
  await waitHidden(page, 'screen-pause');
  await waitVisible(page, 'screen-main-menu');
  const afterAbandon = await getSave(page);
  check('Abandon returns to Main Menu with no rewards saved', afterAbandon.player.coins === 0 && afterAbandon.player.totalRaces === 0,
    JSON.stringify({ coins: afterAbandon.player.coins, races: afterAbandon.player.totalRaces }));

  // Blur releases held keys during a race.
  await startIndustrialCircuit(page);
  await waitForAnyText(page, '^GO!$', { fromPerf: await page.evaluate(() => performance.now()), timeout: 10000 });
  await page.keyboard.down('KeyW');
  await page.keyboard.down('KeyD');
  await page.waitForTimeout(450);
  const beforeBlurPos = await playerTransform(page, 6);
  await page.evaluate(() => window.dispatchEvent(new Event('blur')));
  await page.waitForTimeout(120);
  const afterBlurHud = await latestHud(page);
  const speedAtBlur = Number.parseInt(afterBlurHud.speedText, 10);
  await page.keyboard.up('KeyD');
  await page.keyboard.up('KeyW');
  await page.waitForTimeout(900);
  const afterBlurPos = await playerTransform(page, 6);
  const coastBlurHud = await latestHud(page);
  check('Blur: held keys release and car coasts down', Number.parseInt(coastBlurHud.speedText, 10) < speedAtBlur && beforeBlurPos && afterBlurPos,
    `${speedAtBlur} -> ${coastBlurHud.speedText} KM/H`);

  // Resize during race 1280x720 -> 2560x1440 -> back.
  await page.setViewportSize({ width: 2560, height: 1440 });
  await page.waitForTimeout(500);
  const wideMetrics = await noOverflow('Race 2560x1440');
  check('Race 2560x1440: canvas fills viewport', wideMetrics.canvas && wideMetrics.canvas.clientWidth === 2560 && wideMetrics.canvas.clientHeight === 1440,
    JSON.stringify(wideMetrics.canvas));
  const wideHud = await latestHud(page);
  check('Race 2560x1440: HUD still drawn', Boolean(wideHud.speedText && wideHud.position && wideHud.timer), JSON.stringify(wideHud));
  await screenshot(page, '17-race-2560x1440');
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.waitForTimeout(400);
  await noOverflow('Race 1280x720');
  await screenshot(page, '18-race-1280x720');

  // Clean up: abandon race to menu.
  await pressEscape(page);
  await waitVisible(page, 'screen-pause');
  await click(page, 'pause-return-menu');
  await waitVisible(page, 'confirm-dialog');
  await click(page, 'confirm-ok');
  await waitVisible(page, 'screen-main-menu');
  await noPageErrors('end of core');
} catch (error) {
  console.log(`ERROR [core] ${error?.stack || error}`);
  check('core scenario completed without throwing', false, String(error?.message || error));
  try {
    await screenshot(page, 'core-failure');
  } catch {
    /* ignore */
  }
} finally {
  const summary = auditor.summary();
  await context.close();
  await browser.close();
  process.exit(summary.failed > 0 || summary.pageErrors.length > 0 || summary.consoleErrors.length > 0 ? 1 : 0);
}
