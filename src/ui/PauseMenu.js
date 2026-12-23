// Pause Menu screen (contracts/ui-contract.md §11).
// Modal panel shown in PAUSED over the dimmed racing Canvas. Standings is
// present only for championship races; Settings opens the Settings overlay
// without leaving PAUSED so the race stays frozen.

import { h, setText } from './dom.js';

const MODE_LABELS = {
  circuit: 'Circuit Racing',
  'time-trial': 'Time Trial',
  championship: 'Championship',
};

export class PauseMenu {
  constructor() {
    this.root = null;
    this.ctx = null;
    this.refs = {};
  }

  mount(ctx) {
    this.ctx = ctx;
    const engine = ctx.engine;

    const subtitleEl = h('p', { class: 'pause-subtitle', testId: 'pause-subtitle' });

    const resumeBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary pause-btn',
        testId: 'pause-resume',
        'data-autofocus': '',
        onClick: () => engine.resumeRace(),
      },
      'Resume',
    );
    const restartBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary pause-btn',
        testId: 'pause-restart',
        onClick: () => engine.restartRace(),
      },
      'Restart Race',
    );
    const settingsBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary pause-btn',
        testId: 'pause-settings',
        onClick: () => engine.openOverlay('settings', { source: 'pause' }),
      },
      'Settings',
    );
    const standingsBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary pause-btn',
        testId: 'pause-standings',
        onClick: () =>
          engine.openOverlay('championship-standings', { source: 'pause' }),
      },
      'Standings',
    );
    const returnBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost pause-btn',
        testId: 'pause-return-menu',
        onClick: () => this._requestAbandon(),
      },
      'Return to Menu',
    );
    const actionsEl = h(
      'div',
      { class: 'pause-actions' },
      resumeBtn,
      restartBtn,
      settingsBtn,
      returnBtn,
    );

    this.refs = { subtitleEl, standingsBtn, actionsEl, returnBtn };

    this.root = h(
      'section',
      {
        class: 'screen screen-pause',
        testId: 'screen-pause',
        'aria-label': 'Paused',
      },
      h(
        'div',
        {
          class: 'pause-panel card',
          role: 'dialog',
          'aria-modal': 'true',
          'aria-labelledby': 'pause-title-text',
        },
        h('p', { class: 'eyebrow' }, 'Race Paused'),
        h('h1', { class: 'screen-title pause-title', id: 'pause-title-text' }, 'Paused'),
        subtitleEl,
        actionsEl,
      ),
    );

    this.refresh();
    return this.root;
  }

  onShow() {
    this.refresh();
  }

  onHide() {}

  refresh() {
    if (!this.ctx || !this.refs.subtitleEl) return;
    const engine = this.ctx.engine;
    const race = engine?.raceManager?.getRaceState?.();
    const { standingsBtn, actionsEl, returnBtn } = this.refs;
    if (!race) {
      setText(this.refs.subtitleEl, '');
      standingsBtn?.remove();
      return;
    }
    const isChampionship = race.mode === 'championship';
    if (standingsBtn && actionsEl && returnBtn) {
      if (isChampionship) {
        if (standingsBtn.parentElement !== actionsEl) {
          actionsEl.insertBefore(standingsBtn, returnBtn);
        }
      } else if (standingsBtn.parentElement) {
        standingsBtn.remove();
      }
    }
    const definition = engine.trackManager?.getDefinition?.(race.trackId);
    const trackName = definition?.name || race.trackId;
    if (isChampionship && race.championship) {
      const totalEvents = this.ctx.config?.economy?.championship?.events?.length ?? 0;
      const eventIndex = Number.isInteger(race.championship.eventIndex)
        ? race.championship.eventIndex
        : 0;
      setText(
        this.refs.subtitleEl,
        `Championship — Round ${eventIndex + 1} of ${totalEvents} — ${trackName}`,
      );
      return;
    }
    const modeLabel = MODE_LABELS[race.mode] || race.mode;
    setText(this.refs.subtitleEl, `${modeLabel} — ${trackName}`);
  }

  async _requestAbandon() {
    if (!this.ctx) return;
    const engine = this.ctx.engine;
    const confirmed = await engine.confirm({
      title: 'Abandon Race?',
      message:
        'Return to the menu? This unfinished race will not award coins, XP or championship progress.',
      confirmLabel: 'Abandon',
      cancelLabel: 'Stay',
    });
    if (confirmed) engine.abandonRaceToMenu();
  }
}

export default PauseMenu;
