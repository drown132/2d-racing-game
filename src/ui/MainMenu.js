// Main Menu screen (contracts/ui-contract.md §5).
// Data comes from saved state; only destinations backed by implemented
// behaviour in the current build are rendered.

import { h, setText } from './dom.js';

export class MainMenu {
  constructor() {
    this.root = null;
    this.ctx = null;
    this.refs = {};
  }

  mount(ctx) {
    this.ctx = ctx;
    const engine = ctx.engine;

    const playBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary btn-lg',
        testId: 'main-play',
        'data-autofocus': '',
        onClick: () => engine.openModeSelection({ focus: null }),
      },
      'Play',
    );

    const timeTrialBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-lg',
        testId: 'main-time-trial',
        onClick: () =>
          engine.openTrackSelection({ mode: 'time-trial', backState: 'MAIN_MENU' }),
      },
      'Time Trial',
    );

    const championshipBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-lg',
        testId: 'main-championship',
        onClick: () => engine.openModeSelection({ focus: 'championship' }),
      },
      'Championship',
    );

    const trackBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-lg',
        testId: 'main-track-selection',
        onClick: () =>
          engine.openTrackSelection({ mode: 'circuit', backState: 'MAIN_MENU' }),
      },
      'Track Selection',
    );

    const garageBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-lg',
        testId: 'main-garage',
        onClick: () => engine.openGarage(),
      },
      'Garage',
    );

    const carSelectionBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-lg',
        testId: 'main-car-selection',
        onClick: () => engine.openCarSelection(),
      },
      'Car Selection',
    );

    const settingsBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-lg',
        testId: 'main-settings',
        onClick: () => engine.openOverlay('settings', { source: 'main-menu' }),
      },
      'Settings',
    );

    const standingsBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary btn-lg',
        testId: 'main-standings',
        onClick: () =>
          engine.openOverlay('championship-standings', { source: 'main-menu' }),
      },
      'Championship Standings',
    );
    const actionsEl = h(
      'div',
      { class: 'main-actions' },
      playBtn,
      championshipBtn,
      timeTrialBtn,
      trackBtn,
      garageBtn,
      carSelectionBtn,
      settingsBtn,
    );

    const levelEl = h('span', {
      class: 'readout readout-level',
      testId: 'main-level',
    });
    const xpEl = h('span', {
      class: 'readout readout-xp',
      testId: 'main-xp',
    });
    const coinsEl = h('span', {
      class: 'readout readout-coins',
      testId: 'main-coins',
    });
    this.refs = { levelEl, xpEl, coinsEl, actionsEl, standingsBtn };

    this.root = h(
      'section',
      {
        class: 'screen screen-main-menu',
        testId: 'screen-main-menu',
        'aria-label': 'Main Menu',
      },
      h(
        'div',
        { class: 'screen-inner main-menu-inner' },
        h(
          'header',
          { class: 'main-hero' },
          h(
            'div',
            { class: 'logo-mark', 'aria-hidden': 'true' },
            h('span', { class: 'logo-stripe' }),
          ),
          h(
            'h1',
            { class: 'game-title', testId: 'main-title' },
            h('span', { class: 'title-main' }, 'TOP-DOWN RACING'),
            ' ',
            h('span', { class: 'title-sub' }, 'Circuit Championship'),
          ),
          h(
            'p',
            { class: 'main-tagline' },
            'Fixed top-down racing across five circuits. Master the line, boost past rivals, and climb the championship.',
          ),
        ),
        actionsEl,
        h(
          'button',
          {
            type: 'button',
            class: 'profile-summary card',
            testId: 'main-profile',
            'aria-label': 'Player Profile',
            onClick: () =>
              engine.openOverlay('player-profile', { source: 'main-menu' }),
          },
          h('span', { class: 'profile-summary-title' }, 'Driver Profile'),
          h('span', { class: 'profile-readouts' }, levelEl, xpEl, coinsEl),
        ),
        h(
          'footer',
          { class: 'main-footer' },
          h('span', { class: 'key-hint' }, 'W / ↑ accelerate'),
          h('span', { class: 'key-hint' }, 'S / ↓ brake & reverse'),
          h('span', { class: 'key-hint' }, 'A D / ← → steer'),
          h('span', { class: 'key-hint' }, 'Space nitro'),
          h('span', { class: 'key-hint' }, 'Esc pause'),
        ),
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
    if (!this.ctx || !this.root) return;
    const { engine } = this.ctx;
    const save = engine.saveManager.getSave();
    const { level, xp, coins } = save.player;
    const nextLevelXp = engine.progressionManager.cumulativeXpForLevel(level + 1);

    setText(this.refs.levelEl, `Level ${level}`);
    this.refs.levelEl.dataset.value = String(level);

    setText(this.refs.xpEl, `${xp} XP · next level at ${nextLevelXp} XP`);
    this.refs.xpEl.dataset.value = String(xp);
    this.refs.xpEl.dataset.next = String(nextLevelXp);

    setText(this.refs.coinsEl, `Coins: ${coins}`);
    this.refs.coinsEl.dataset.value = String(coins);

    const hasChampionshipRun = !!(
      save.championship?.active || save.championship?.lastCompleted
    );
    const { standingsBtn, actionsEl } = this.refs;
    if (hasChampionshipRun && actionsEl && standingsBtn) {
      if (standingsBtn.parentElement !== actionsEl) actionsEl.appendChild(standingsBtn);
    } else if (standingsBtn?.parentElement) {
      standingsBtn.remove();
    }
  }
}

export default MainMenu;
