// Track Selection screen (contracts/ui-contract.md §7).
// Lists all five tracks in fixed order with a geometry-driven preview,
// difficulty, best lap, and lock status. Start controls stay hidden until a
// race flow can actually start (US1+).

import { h, setText } from './dom.js';

const DEFAULT_TRACK_ID = 'industrial-circuit';

function drawTrackPreview(canvas, builtTrack, definition) {
  const ctx = canvas && typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!ctx) return;
  const theme = definition.theme || {};
  const w = canvas.width;
  const hgt = canvas.height;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w, hgt);
  ctx.fillStyle = theme.background || '#10151c';
  ctx.fillRect(0, 0, w, hgt);
  if (builtTrack.preview && typeof builtTrack.preview === 'object') {
    ctx.drawImage(builtTrack.preview, 0, 0, w, hgt);
    return;
  }

  const world = builtTrack.world;
  const pad = 10;
  const scale = Math.min((w - pad * 2) / world.width, (hgt - pad * 2) / world.height);
  const ox = (w - world.width * scale) / 2;
  const oy = (hgt - world.height * scale) / 2;

  // Subtle tile grid for depth.
  ctx.save();
  ctx.strokeStyle = theme.tileLine || 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  const tile = 32 * scale * 2;
  for (let x = ox; x < w; x += tile) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, hgt);
    ctx.stroke();
  }
  for (let y = oy; y < hgt; y += tile) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
    ctx.stroke();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(ox, oy);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  const trace = () => {
    ctx.beginPath();
    const samples = builtTrack.samples;
    for (let i = 0; i < samples.length; i += 1) {
      const s = samples[i];
      if (i === 0) ctx.moveTo(s.x, s.y);
      else ctx.lineTo(s.x, s.y);
    }
    ctx.closePath();
  };

  // Barrier rim, curb edge, asphalt ribbon.
  ctx.strokeStyle = theme.barrierA || '#d43a3a';
  ctx.lineWidth = builtTrack.roadWidth + 18;
  trace();
  ctx.stroke();

  ctx.strokeStyle = theme.curbB || '#f2f4f6';
  ctx.lineWidth = builtTrack.roadWidth + 8;
  trace();
  ctx.stroke();

  ctx.strokeStyle = theme.asphalt || '#4b5058';
  ctx.lineWidth = builtTrack.roadWidth;
  trace();
  ctx.stroke();

  // Centre marking.
  ctx.strokeStyle = theme.marking || '#eef1f4';
  ctx.globalAlpha = 0.35;
  ctx.lineWidth = 3;
  ctx.setLineDash([16, 20]);
  trace();
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.globalAlpha = 1;

  // Finish line at gate 0.
  const finish = builtTrack.gates[0];
  if (finish) {
    ctx.strokeStyle = theme.marking || '#ffffff';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(finish.a.x, finish.a.y);
    ctx.lineTo(finish.b.x, finish.b.y);
    ctx.stroke();
  }

  // Collidable obstacles.
  ctx.fillStyle = theme.accent || '#f5a524';
  for (const obstacle of builtTrack.obstacles) {
    ctx.beginPath();
    if (obstacle.shape === 'circle') {
      ctx.arc(obstacle.x, obstacle.y, obstacle.radius, 0, Math.PI * 2);
    } else {
      ctx.rect(
        obstacle.x - obstacle.width / 2,
        obstacle.y - obstacle.height / 2,
        obstacle.width,
        obstacle.height,
      );
    }
    ctx.fill();
  }
  ctx.restore();
}

export class TrackSelection {
  constructor() {
    this.root = null;
    this.ctx = null;
    this.selectedTrackId = DEFAULT_TRACK_ID;
    this.refs = { cards: new Map() };
  }

  mount(ctx) {
    this.ctx = ctx;
    const engine = ctx.engine;
    const trackIds = engine.trackManager.getTrackIds();
    if (!trackIds.includes(this.selectedTrackId)) this.selectedTrackId = trackIds[0] || null;

    const coinsEl = h('span', { class: 'coin-pill', testId: 'track-coins' });
    const titleEl = h('h1', { class: 'screen-title' });
    const grid = h('div', { class: 'track-grid' });
    const cards = new Map();

    for (const trackId of trackIds) {
      const definition = engine.trackManager.getDefinition(trackId);
      const built = engine.trackManager.getBuiltTrack(trackId);

      const previewCanvas = h('canvas', {
        class: 'track-preview',
        testId: `track-preview-${trackId}`,
        width: 320,
        height: 200,
        role: 'img',
        'aria-label': `${definition.name} preview`,
      });
      const nameEl = h(
        'span',
        { class: 'track-name', testId: `track-name-${trackId}` },
        definition.name,
      );
      const difficultyEl = h('span', {
        class: 'track-difficulty',
        testId: `track-difficulty-${trackId}`,
        dataset: { value: String(definition.difficulty) },
      });
      const bestEl = h('span', {
        class: 'track-best',
        testId: `track-best-${trackId}`,
      });
      const lockEl = h(
        'span',
        { class: 'track-lock', testId: `track-lock-${trackId}` },
        `Locked — reach Level ${definition.unlockLevel}`,
      );
      const unlockEl = h(
        'span',
        { class: 'track-unlocked', testId: `track-unlocked-${trackId}` },
        'Unlocked',
      );

      const card = h(
        'button',
        {
          type: 'button',
          class: 'track-card',
          testId: `track-card-${trackId}`,
          dataset: { trackId },
          'aria-pressed': 'false',
          onClick: () => this._selectTrack(trackId),
        },
        h(
          'span',
          { class: 'track-preview-frame' },
          previewCanvas,
        ),
        nameEl,
        h(
          'span',
          { class: 'track-meta' },
          difficultyEl,
          bestEl,
        ),
        h('span', { class: 'track-status' }, lockEl, unlockEl),
      );

      cards.set(trackId, {
        card,
        previewCanvas,
        built,
        definition,
        nameEl,
        difficultyEl,
        bestEl,
        lockEl,
        unlockEl,
      });
      grid.appendChild(card);
      drawTrackPreview(previewCanvas, built, definition);
    }

    const controlsSlot = h('div', { class: 'track-controls-slot' });
    this.refs = { coinsEl, titleEl, cards, controlsSlot };

    this.root = h(
      'section',
      {
        class: 'screen screen-track-selection',
        testId: 'screen-track-selection',
        'aria-label': 'Track Selection',
      },
      h(
        'div',
        { class: 'screen-inner' },
        h(
          'header',
          { class: 'top-bar' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost',
              testId: 'track-back',
              onClick: () => engine.goBackFromTrackSelection(),
            },
            '← Back',
          ),
          h(
            'div',
            { class: 'top-bar-title' },
            h('p', { class: 'eyebrow' }, 'Choose your circuit'),
            titleEl,
          ),
          coinsEl,
        ),
        grid,
        controlsSlot,
      ),
    );

    this._buildControls();
    this.refresh();
    return this.root;
  }

  _buildControls() {
    if (!this.ctx || !this.refs.controlsSlot) return;
    const engine = this.ctx.engine;
    const mode = engine.trackSelection?.mode || 'circuit';
    this.refs.controlsMode = mode;
    this.refs.controlsSlot.replaceChildren();

    const difficultyButtons = {};
    let difficultyWrap = null;
    if (mode === 'circuit') {
      const group = h('div', {
        class: 'difficulty-toggle',
        role: 'group',
        'aria-label': 'Difficulty',
      });
      for (const [value, label] of [
        ['easy', 'Easy'],
        ['normal', 'Normal'],
        ['hard', 'Hard'],
      ]) {
        const button = h(
          'button',
          {
            type: 'button',
            class: 'btn difficulty-btn',
            testId: `track-difficulty-${value}`,
            dataset: { difficulty: value },
            'aria-pressed': 'false',
            onClick: () => this._selectDifficulty(value),
          },
          label,
        );
        difficultyButtons[value] = button;
        group.appendChild(button);
      }
      difficultyWrap = h(
        'div',
        { class: 'difficulty-wrap' },
        h('span', { class: 'difficulty-label' }, 'Difficulty'),
        group,
      );
    } else {
      difficultyWrap = h(
        'span',
        { class: 'track-mode-note', testId: 'track-mode-note' },
        'Solo timed run — difficulty does not apply',
      );
    }

    const startReason = h('span', {
      class: 'track-start-reason',
      testId: 'track-start-reason',
      hidden: true,
    });
    const startBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary track-start',
        testId: 'track-start',
        onClick: () => this._startSelected(),
      },
      mode === 'time-trial' ? 'Start Time Trial' : 'Start Race',
    );

    const container = h(
      'div',
      { class: 'track-controls' },
      difficultyWrap,
      h(
        'div',
        { class: 'track-start-wrap' },
        startReason,
        startBtn,
      ),
    );
    this.refs.controlsSlot.appendChild(container);
    this.refs.difficultyButtons = difficultyButtons;
    this.refs.startReason = startReason;
    this.refs.startBtn = startBtn;
  }

  _selectDifficulty(value) {
    if (!this.ctx) return;
    const engine = this.ctx.engine;
    engine.setDifficulty(value);
    this.refresh();
  }

  _startSelected() {
    if (!this.ctx || !this.selectedTrackId) return;
    const engine = this.ctx.engine;
    const save = engine.saveManager.getSave();
    if (!save.tracks.unlocked.includes(this.selectedTrackId)) return;
    const mode = engine.trackSelection?.mode || 'circuit';
    const started =
      mode === 'time-trial'
        ? engine.startTimeTrial({ trackId: this.selectedTrackId })
        : engine.startCircuitRace({
            trackId: this.selectedTrackId,
            difficulty: save.settings.difficulty,
          });
    if (!started) {
      setText(this.refs.startReason, 'This track cannot be started yet.');
      this.refs.startReason.hidden = false;
      engine.ui?.toast?.('Unable to start this race.', 'error');
    }
  }

  onShow() {
    const mode = this.ctx?.engine?.trackSelection?.mode || 'circuit';
    if (this.refs.controlsMode !== mode) this._buildControls();
    this.refresh();
  }

  onHide() {}

  _selectTrack(trackId) {
    if (!this.refs.cards.has(trackId)) return;
    this.selectedTrackId = trackId;
    this.refresh();
  }

  _updateFocusTarget() {
    if (!this.refs.cards) return;
    for (const [trackId, ref] of this.refs.cards) {
      if (trackId === this.selectedTrackId) ref.card.setAttribute('data-autofocus', '');
      else ref.card.removeAttribute('data-autofocus');
    }
  }

  refresh() {
    if (!this.ctx || !this.root) return;
    const { engine, formatTime } = this.ctx;
    const save = engine.saveManager.getSave();
    const coins = save.player.coins;
    setText(this.refs.coinsEl, `Coins: ${coins}`);
    this.refs.coinsEl.dataset.value = String(coins);

    const mode = engine.trackSelection?.mode || 'circuit';
    setText(
      this.refs.titleEl,
      mode === 'time-trial' ? 'Select Track — Time Trial' : 'Select Track — Circuit Racing',
    );

    if (!this.refs.cards.has(this.selectedTrackId)) {
      const first = this.refs.cards.keys().next();
      this.selectedTrackId = first.done ? null : first.value;
    }

    for (const [trackId, ref] of this.refs.cards) {
      const unlocked = save.tracks.unlocked.includes(trackId);
      const selected = trackId === this.selectedTrackId;
      setText(ref.difficultyEl, `Difficulty ${ref.definition.difficulty}/5`);
      const record = save.records.bestLaps[trackId];
      if (record && Number.isInteger(record.timeMs)) {
        setText(ref.bestEl, formatTime(record.timeMs));
        ref.bestEl.dataset.ms = String(record.timeMs);
      } else {
        setText(ref.bestEl, 'No record yet');
        delete ref.bestEl.dataset.ms;
      }
      ref.lockEl.hidden = unlocked;
      ref.unlockEl.hidden = !unlocked;
      ref.card.classList.toggle('is-locked', !unlocked);
      ref.card.classList.toggle('is-selected', selected);
      ref.card.setAttribute('aria-pressed', String(selected));
    }

    const difficulty = ['easy', 'normal', 'hard'].includes(save.settings.difficulty)
      ? save.settings.difficulty
      : 'normal';
    if (this.refs.difficultyButtons) {
      for (const [value, button] of Object.entries(this.refs.difficultyButtons)) {
        const active = value === difficulty;
        button.classList.toggle('is-active', active);
        button.setAttribute('aria-pressed', String(active));
      }
    } else if (mode === 'circuit') {
      this._buildControls();
    }

    if (this.refs.startBtn) {
      const selectedDef = this.selectedTrackId
        ? engine.trackManager.getDefinition(this.selectedTrackId)
        : null;
      const canStart =
        !!selectedDef && save.tracks.unlocked.includes(this.selectedTrackId);
      this.refs.startBtn.disabled = !canStart;
      setText(
        this.refs.startBtn,
        mode === 'time-trial' ? 'Start Time Trial' : 'Start Race',
      );
      if (!canStart && selectedDef) {
        setText(
          this.refs.startReason,
          `Locked — reach Level ${selectedDef.unlockLevel} to unlock ${selectedDef.name}`,
        );
        this.refs.startReason.hidden = false;
      } else {
        setText(this.refs.startReason, '');
        this.refs.startReason.hidden = true;
      }
    }
    this._updateFocusTarget();
  }
}

export default TrackSelection;
