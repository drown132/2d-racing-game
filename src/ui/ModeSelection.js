// Mode Selection screen (contracts/ui-contract.md §6).
// Minimal real navigation shell: only modes whose flow is available in the
// current build are rendered (Circuit Racing in the foundational phase).

import { h, setText } from './dom.js';

export class ModeSelection {
  constructor() {
    this.root = null;
    this.ctx = null;
    this.refs = {};
  }

  mount(ctx) {
    this.ctx = ctx;
    const engine = ctx.engine;
    const gameplay = ctx.config.gameplay;

    const coinsEl = h('span', { class: 'coin-pill', testId: 'mode-coins' });

    const difficultyButtons = {};
    const difficultyGroup = h('div', {
      class: 'difficulty-toggle',
      role: 'group',
      'aria-label': 'AI Difficulty',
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
          testId: `mode-difficulty-${value}`,
          dataset: { difficulty: value },
          'aria-pressed': 'false',
          onClick: () => this._selectDifficulty(value),
        },
        label,
      );
      difficultyButtons[value] = button;
      difficultyGroup.appendChild(button);
    }
    const difficultyRow = h(
      'div',
      { class: 'mode-difficulty card' },
      h(
        'div',
        { class: 'difficulty-wrap' },
        h('span', { class: 'difficulty-label' }, 'AI Difficulty'),
        difficultyGroup,
        h(
          'span',
          { class: 'mode-difficulty-note' },
          'Applies to Circuit Racing and Championship. Time Trial is solo and unaffected by difficulty.',
        ),
      ),
    );

    const circuitSelectBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        testId: 'mode-circuit-select',
        'data-autofocus': '',
        onClick: () =>
          engine.openTrackSelection({ mode: 'circuit', backState: 'MODE_SELECTION' }),
      },
      'Select Track',
    );

    const circuitCard = h(
      'article',
      { class: 'mode-card card', testId: 'mode-circuit-card', dataset: { mode: 'circuit' } },
      h('span', { class: 'mode-card-badge' }, 'Circuit'),
      h('h2', { class: 'mode-card-title' }, 'Circuit Racing'),
      h(
        'p',
        { class: 'mode-card-desc' },
        `Circuit Racing — ${gameplay.race.laps} laps against ${gameplay.race.aiCount} AI rivals on an unlocked track`,
      ),
      circuitSelectBtn,
    );

    const timeTrialSelectBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        testId: 'mode-time-trial-select',
        onClick: () =>
          engine.openTrackSelection({ mode: 'time-trial', backState: 'MODE_SELECTION' }),
      },
      'Select Track',
    );

    const timeTrialCard = h(
      'article',
      {
        class: 'mode-card card',
        testId: 'mode-time-trial-card',
        dataset: { mode: 'time-trial' },
      },
      h('span', { class: 'mode-card-badge' }, 'Time Trial'),
      h('h2', { class: 'mode-card-title' }, 'Time Trial'),
      h(
        'p',
        { class: 'mode-card-desc' },
        `Time Trial — ${gameplay.timeTrial.laps} solo timed laps; set track records and earn rewards`,
      ),
      timeTrialSelectBtn,
    );

    const champCfg = ctx.config.economy.championship;
    const champSummaryEl = h('p', {
      class: 'mode-championship-summary',
      testId: 'mode-championship-summary',
    });
    const champResumeBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary',
        testId: 'mode-championship-resume',
        onClick: () => engine.resumeChampionship(),
      },
      'Resume Championship',
    );
    const champStartBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        testId: 'mode-championship-start',
        onClick: () => this._handleChampionshipStart(),
      },
      'Start Championship',
    );
    const champStandingsBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary',
        testId: 'mode-championship-standings',
        onClick: () =>
          engine.openOverlay('championship-standings', {
            source: 'mode-selection',
          }),
      },
      'View Standings',
    );
    const champActionsEl = h('div', { class: 'mode-championship-actions' });
    const championshipCard = h(
      'article',
      {
        class: 'mode-card card mode-championship-card',
        testId: 'mode-championship-card',
        dataset: { mode: 'championship' },
        tabindex: '-1',
      },
      h('span', { class: 'mode-card-badge' }, 'Championship'),
      h('h2', { class: 'mode-card-title' }, champCfg.name),
      h(
        'p',
        { class: 'mode-card-desc' },
        `Championship — ${champCfg.name}: ${champCfg.events.length} events, points standings, championship rewards`,
      ),
      champSummaryEl,
      champActionsEl,
    );

    this.root = h(
      'section',
      {
        class: 'screen screen-mode-selection',
        testId: 'screen-mode-selection',
        'aria-label': 'Mode Selection',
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
              testId: 'mode-back',
              onClick: () => engine.goToMainMenu(),
            },
            '← Back',
          ),
          h(
            'div',
            { class: 'top-bar-title' },
            h('p', { class: 'eyebrow' }, 'Top-Down Racing'),
            h('h1', { class: 'screen-title' }, 'Select Mode'),
          ),
          coinsEl,
        ),
        difficultyRow,
        h(
          'div',
          { class: 'mode-grid' },
          circuitCard,
          timeTrialCard,
          championshipCard,
        ),
      ),
    );

    this.refs = {
      coinsEl,
      difficultyButtons,
      circuitSelectBtn,
      timeTrialSelectBtn,
      championshipCard,
      champSummaryEl,
      champResumeBtn,
      champStartBtn,
      champStandingsBtn,
      champActionsEl,
    };
    this.refresh();
    return this.root;
  }

  _selectDifficulty(value) {
    if (!this.ctx) return;
    this.ctx.engine.setDifficulty(value);
    this.refresh();
  }

  _trackName(trackId) {
    const definition = this.ctx?.engine?.trackManager?.getDefinition?.(trackId);
    return definition?.name || trackId || '—';
  }

  async _handleChampionshipStart() {
    if (!this.ctx) return;
    const engine = this.ctx.engine;
    const save = engine.saveManager.getSave();
    const difficulty = ['easy', 'normal', 'hard'].includes(save.settings?.difficulty)
      ? save.settings.difficulty
      : 'normal';
    const active = save.championship?.active || null;
    if (active) {
      const totalEvents = Array.isArray(active.events)
        ? active.events.length
        : this.ctx.config.economy.championship.events.length;
      const eventIndex = Number.isInteger(active.currentEventIndex)
        ? active.currentEventIndex
        : 0;
      const confirmed = await engine.confirm({
        title: 'Restart Championship?',
        message: `Starting a new championship will forfeit your current progress (Round ${eventIndex + 1} of ${totalEvents}). This cannot be undone.`,
        confirmLabel: 'Start New',
        cancelLabel: 'Cancel',
      });
      if (!confirmed) return;
      engine.startChampionship({ difficulty, confirmForfeit: true });
      return;
    }
    engine.startChampionship({ difficulty });
  }

  onShow(payload = {}) {
    this.refresh();
    const focus = payload && payload.focus ? payload.focus : null;
    const {
      circuitSelectBtn,
      timeTrialSelectBtn,
      championshipCard,
    } = this.refs;
    const targets = [circuitSelectBtn, timeTrialSelectBtn, championshipCard].filter(
      Boolean,
    );
    for (const target of targets) target.removeAttribute('data-autofocus');
    let target = circuitSelectBtn;
    if (focus === 'championship') target = championshipCard;
    else if (focus === 'time-trial') target = timeTrialSelectBtn;
    if (target) {
      target.setAttribute('data-autofocus', '');
      if (typeof target.focus === 'function') {
        try {
          target.focus({ preventScroll: true });
        } catch {
          /* ignore */
        }
      }
    }
    if (championshipCard) {
      championshipCard.classList.toggle('is-highlighted', focus === 'championship');
    }
  }

  onHide() {}

  refresh() {
    if (!this.ctx || !this.root) return;
    const save = this.ctx.engine.saveManager.getSave();
    const coins = save.player.coins;
    setText(this.refs.coinsEl, `Coins: ${coins}`);
    this.refs.coinsEl.dataset.value = String(coins);
    const difficulty = ['easy', 'normal', 'hard'].includes(save.settings?.difficulty)
      ? save.settings.difficulty
      : 'normal';
    for (const [value, button] of Object.entries(this.refs.difficultyButtons || {})) {
      const active = value === difficulty;
      button.classList.toggle('is-active', active);
      button.setAttribute('aria-pressed', String(active));
    }

    const activeRun = save.championship?.active || null;
    const lastCompleted = save.championship?.lastCompleted || null;
    const {
      champSummaryEl,
      champResumeBtn,
      champStartBtn,
      champStandingsBtn,
      champActionsEl,
    } = this.refs;
    if (!champSummaryEl || !champActionsEl) return;
    const events =
      activeRun && Array.isArray(activeRun.events) ? activeRun.events : [];
    let nextTrackName = '—';
    let activeIndex = 0;
    let summary = 'No active championship';
    if (activeRun) {
      activeIndex = Number.isInteger(activeRun.currentEventIndex)
        ? activeRun.currentEventIndex
        : 0;
      const nextEvent = events[activeIndex] || events[events.length - 1] || null;
      nextTrackName = nextEvent ? this._trackName(nextEvent.trackId) : '—';
      summary = `Round ${activeIndex + 1} of ${events.length} — next: ${nextTrackName}`;
    } else if (lastCompleted) {
      const ordinal =
        this.ctx.ordinal ||
        ((n) => {
          const num = Number(n);
          if (!Number.isFinite(num)) return '—';
          const mod100 = Math.abs(num) % 100;
          if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
          const mod10 = Math.abs(num) % 10;
          return mod10 === 1 ? `${num}st` : mod10 === 2 ? `${num}nd` : mod10 === 3 ? `${num}rd` : `${num}th`;
        });
      summary = `Completed — Final position: ${ordinal(lastCompleted.finalPosition)}`;
    }
    setText(champSummaryEl, summary);

    if (activeRun) {
      setText(
        champResumeBtn,
        `Resume Championship — Round ${activeIndex + 1}/${events.length}: ${nextTrackName}`,
      );
    }
    setText(champStartBtn, activeRun ? 'New Championship' : 'Start Championship');

    const items = [];
    if (activeRun) items.push(champResumeBtn);
    items.push(champStartBtn);
    if (activeRun || lastCompleted) items.push(champStandingsBtn);
    champActionsEl.replaceChildren(...items);
  }
}

export default ModeSelection;
