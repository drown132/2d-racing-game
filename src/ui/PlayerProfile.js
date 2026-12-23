// Player Profile overlay (contracts/ui-contract.md §14).
// Pure view over the saved player profile and best-lap records; it never
// mutates or re-saves anything.

import { h } from './dom.js';

const TRACK_NAMES = {
  'industrial-circuit': 'Industrial Circuit',
  'city-circuit': 'City Circuit',
  'desert-speedway': 'Desert Speedway',
  'night-circuit': 'Night Circuit',
  'technical-raceway': 'Technical Raceway',
};

export class PlayerProfile {
  constructor() {
    this.root = null;
    this.ctx = null;
  }

  mount(ctx) {
    this.ctx = ctx;
    this.root = h('section', {
      class: 'screen screen-profile',
      testId: 'screen-profile',
      'aria-label': 'Player Profile',
      dataset: { mode: 'overlay' },
    });
    this._render();
    return this.root;
  }

  onShow() {
    this._render();
  }

  onHide() {}

  refresh() {
    this._render();
  }

  _trackName(trackId) {
    const engine = this.ctx?.engine;
    const definition = engine?.trackManager?.getDefinition?.(trackId);
    return definition?.name || TRACK_NAMES[trackId] || trackId;
  }

  _trackOrder() {
    const order = this.ctx?.config?.economy?.trackOrder;
    if (Array.isArray(order) && order.length > 0) return order.slice();
    return Object.keys(TRACK_NAMES);
  }

  _render() {
    if (!this.root || !this.ctx) return;
    const { engine, formatTime } = this.ctx;
    const save = engine.saveManager.getSave();
    const player = save.player || {};
    const level = Number.isFinite(player.level) ? player.level : 1;
    const xp = Number.isFinite(player.xp) ? player.xp : 0;
    const coins = Number.isFinite(player.coins) ? player.coins : 0;
    const totalRaces = Number.isFinite(player.totalRaces) ? player.totalRaces : 0;
    const totalWins = Number.isFinite(player.totalWins) ? player.totalWins : 0;

    // Level thresholds come from the same progression table used by settlement.
    const progression = engine.progressionManager;
    let levelStartXp = 0;
    let nextLevelXp = 100;
    if (progression && typeof progression.cumulativeXpForLevel === 'function') {
      levelStartXp = progression.cumulativeXpForLevel(level);
      nextLevelXp = progression.cumulativeXpForLevel(level + 1);
    }
    const remainingXp = Math.max(0, nextLevelXp - xp);
    const xpIntoLevel = Math.max(0, xp - levelStartXp);
    const xpForNextLevel = Math.max(0, nextLevelXp - levelStartXp);
    const progress =
      xpForNextLevel > 0
        ? Math.max(0, Math.min(1, xpIntoLevel / xpForNextLevel))
        : 0;
    const progressWidth = `${(progress * 100).toFixed(2)}%`;

    const backBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost',
        testId: 'profile-back',
        'data-autofocus': '',
        onClick: () => engine.closeOverlay(),
      },
      'Back',
    );

    const titleEl = h(
      'h1',
      { class: 'screen-title', testId: 'profile-title' },
      'Player Profile',
    );

    const coinsPill = h(
      'span',
      {
        class: 'coin-pill',
        testId: 'profile-coins-pill',
        dataset: { value: String(coins) },
      },
      `Coins: ${coins}`,
    );

    const xpBar = h(
      'div',
      {
        class: 'profile-xp-bar',
        testId: 'profile-xp-bar',
        role: 'progressbar',
        'aria-label': 'XP progress to next level',
        'aria-valuemin': '0',
        'aria-valuemax': String(xpForNextLevel),
        'aria-valuenow': String(xpIntoLevel),
        dataset: { value: String(xpIntoLevel), max: String(xpForNextLevel) },
      },
      h('div', {
        class: 'profile-xp-fill',
        style: { width: progressWidth },
      }),
    );

    const bestLaps = save.records?.bestLaps || {};
    const bestRows = this._trackOrder().map((trackId) => {
      const record = bestLaps[trackId] || null;
      const timeMs = Number(record?.timeMs);
      const hasRecord = record !== null && Number.isFinite(timeMs);
      return h(
        'li',
        { class: 'profile-best-row', dataset: { trackId } },
        h('span', { class: 'profile-best-name' }, this._trackName(trackId)),
        h(
          'span',
          {
            class: 'profile-best-time',
            testId: `profile-best-${trackId}`,
            ...(hasRecord ? { dataset: { ms: String(timeMs) } } : {}),
          },
          hasRecord ? formatTime(timeMs) : 'No record yet',
        ),
      );
    });

    this.root.replaceChildren(
      h(
        'div',
        { class: 'screen-inner profile-inner' },
        h(
          'header',
          { class: 'top-bar' },
          backBtn,
          h(
            'div',
            { class: 'top-bar-title' },
            h('p', { class: 'eyebrow' }, 'Driver Profile'),
            titleEl,
          ),
          coinsPill,
        ),
        h(
          'div',
          { class: 'profile-grid' },
          h(
            'section',
            { class: 'profile-card card', 'aria-label': 'Level and XP' },
            h('h2', { class: 'profile-section-title' }, 'Level & XP'),
            h(
              'p',
              {
                class: 'profile-level',
                testId: 'profile-level',
                dataset: { value: String(level) },
              },
              `Level ${level}`,
            ),
            h(
              'p',
              {
                class: 'profile-xp',
                testId: 'profile-xp',
                dataset: { value: String(xp) },
              },
              `Current XP: ${xp}`,
            ),
            h(
              'p',
              {
                class: 'profile-xp-next',
                testId: 'profile-xp-next',
                dataset: { value: String(remainingXp), next: String(nextLevelXp) },
              },
              `XP for next level: ${remainingXp} (Level ${level + 1} at ${nextLevelXp} XP)`,
            ),
            xpBar,
          ),
          h(
            'section',
            { class: 'profile-card card', 'aria-label': 'Career totals' },
            h('h2', { class: 'profile-section-title' }, 'Career Totals'),
            h(
              'p',
              {
                class: 'profile-stat',
                testId: 'profile-races',
                dataset: { value: String(totalRaces) },
              },
              `Total races: ${totalRaces}`,
            ),
            h(
              'p',
              {
                class: 'profile-stat',
                testId: 'profile-wins',
                dataset: { value: String(totalWins) },
              },
              `Total wins: ${totalWins}`,
            ),
            h(
              'p',
              {
                class: 'profile-stat profile-stat-coins',
                testId: 'profile-coins',
                dataset: { value: String(coins) },
              },
              `Total coins: ${coins}`,
            ),
          ),
          h(
            'section',
            {
              class: 'profile-card card profile-best-card',
              'aria-label': 'Best laps',
            },
            h('h2', { class: 'profile-section-title' }, 'Best Laps'),
            h(
              'ul',
              { class: 'profile-best-list', testId: 'profile-best-list' },
              bestRows,
            ),
          ),
        ),
      ),
    );
  }
}

export default PlayerProfile;
