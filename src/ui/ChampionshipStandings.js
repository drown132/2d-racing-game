// Championship Standings (contracts/ui-contract.md §13).
// Renders both the CHAMPIONSHIP_STANDINGS overlay (active or completed run)
// and the full-screen CHAMPIONSHIP_RESULTS final mode. Pure view over the
// saved championship state, derived standings and final settlement unlocks.

import { h } from './dom.js';

const DIFFICULTY_LABELS = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
};

const TRACK_NAMES = {
  'industrial-circuit': 'Industrial Circuit',
  'city-circuit': 'City Circuit',
  'desert-speedway': 'Desert Speedway',
  'night-circuit': 'Night Circuit',
  'technical-raceway': 'Technical Raceway',
};

export class ChampionshipStandings {
  constructor({ mode = 'overlay' } = {}) {
    this.defaultMode = mode === 'final' ? 'final' : 'overlay';
    this.mode = this.defaultMode;
    this.root = null;
    this.ctx = null;
  }

  mount(ctx) {
    this.ctx = ctx;
    this.root = h('section', {
      class: 'screen screen-standings',
      testId: 'screen-standings',
      'aria-label': 'Championship Standings',
      dataset: { mode: this.defaultMode },
    });
    this._render();
    return this.root;
  }

  onShow(payload = {}) {
    this.mode = this.defaultMode;
    if (payload && (payload.mode === 'overlay' || payload.mode === 'final')) {
      // Only the dedicated final screen may switch to final mode.
      if (this.defaultMode === 'final' && payload.mode === 'final') this.mode = 'final';
    }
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

  _vehicleName(vehicleId) {
    const vehicles = this.ctx?.config?.vehicles || {};
    return vehicles[vehicleId]?.name || vehicleId;
  }

  _render() {
    if (!this.root || !this.ctx) return;
    const { engine, ordinal } = this.ctx;
    const mode = this.mode;
    this.root.dataset.mode = mode;

    const save = engine.saveManager.getSave();
    const championship = save.championship || { active: null, lastCompleted: null };
    const run =
      mode === 'final'
        ? championship.lastCompleted || null
        : championship.active || championship.lastCompleted || null;

    const coins = Number.isFinite(save.player?.coins) ? save.player.coins : 0;
    const coinsEl = h(
      'span',
      {
        class: 'coin-pill',
        testId: 'standings-coins',
        dataset: { value: String(coins) },
      },
      `Coins: ${coins}`,
    );
    const titleText =
      mode === 'overlay'
        ? 'Championship Standings'
        : 'Championship Complete — Final Standings';
    const titleEl = h(
      'h1',
      { class: 'screen-title', testId: 'standings-title' },
      titleText,
    );

    if (!run) {
      const navButton =
        mode === 'overlay'
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost',
                testId: 'standings-back',
                onClick: () => engine.closeOverlay(),
              },
              '← Back',
            )
          : null;
      const menuButton =
        mode === 'final'
          ? h(
              'button',
              {
                type: 'button',
                class: 'btn btn-ghost',
                testId: 'standings-menu',
                onClick: () => engine.goToMainMenu(),
              },
              'Return to Menu',
            )
          : null;
      this.root.replaceChildren(
        h(
          'div',
          { class: 'screen-inner standings-inner' },
          h(
            'header',
            { class: 'top-bar' },
            navButton,
            h(
              'div',
              { class: 'top-bar-title' },
              h('p', { class: 'eyebrow' }, 'Nova Championship'),
              titleEl,
            ),
            coinsEl,
          ),
          h(
            'p',
            { class: 'standings-status card', testId: 'standings-status' },
            'No championship yet',
          ),
          menuButton
            ? h('div', { class: 'standings-actions' }, menuButton)
            : null,
        ),
      );
      return;
    }

    const champCfg = this.ctx.config?.economy?.championship || {};
    const champName =
      run.definitionId === champCfg.id ? champCfg.name : champCfg.name || 'Championship';
    const events = Array.isArray(run.events) ? run.events : [];
    const standings =
      engine.championshipManager?.getCurrentStandings?.(run) || [];
    const completed = run.status === 'completed';
    const difficultyLabel =
      DIFFICULTY_LABELS[run.difficulty] || run.difficulty || 'Normal';

    // ---- Status ----
    let statusText;
    if (mode === 'final') {
      const championName = standings[0]?.displayName || '—';
      const positionOrdinal = ordinal(run.finalPosition);
      statusText = `Champion: ${championName} · Final Position: ${positionOrdinal} of ${Math.max(
        1,
        standings.length,
      )}`;
    } else if (completed) {
      statusText = `Completed — Final Position: ${ordinal(run.finalPosition)}`;
    } else {
      statusText = `In Progress — Round ${
        (Number.isInteger(run.currentEventIndex) ? run.currentEventIndex : 0) + 1
      } of ${events.length}`;
    }

    const topBar = h(
      'header',
      { class: 'top-bar' },
      mode === 'overlay'
        ? h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost',
              testId: 'standings-back',
              onClick: () => engine.closeOverlay(),
            },
            '← Back',
          )
        : null,
      h(
        'div',
        { class: 'top-bar-title' },
        h('p', { class: 'eyebrow' }, 'Championship'),
        titleEl,
      ),
      coinsEl,
    );

    const infoBlock = h(
      'div',
      { class: 'standings-header card' },
      h(
        'p',
        { class: 'standings-status', testId: 'standings-status' },
        statusText,
      ),
      h(
        'p',
        { class: 'standings-run-info', testId: 'standings-run-info' },
        `${champName} · Difficulty ${difficultyLabel} · ${events.length} ${
          events.length === 1 ? 'event' : 'events'
        }`,
      ),
    );

    // ---- Leaderboard rows ----
    const eventColumns = events.map((_, eventIndex) => eventIndex);
    const rowItems = standings.map((row, index) => {
      const rank = index + 1;
      const positions = events.map((_, eventIndex) => {
        const pos = Array.isArray(row.positions) ? row.positions[eventIndex] : null;
        return h(
          'span',
          {
            class: 'standings-pos',
            testId: `standings-position-${row.competitorId}-${eventIndex}`,
            dataset: {
              ...(Number.isInteger(pos) ? { position: String(pos) } : {}),
            },
          },
          Number.isInteger(pos) ? ordinal(pos) : '—',
        );
      });
      return h(
        'li',
        {
          class: 'standings-row',
          testId: `standings-row-${row.competitorId}`,
          dataset: {
            competitorId: row.competitorId,
            rank: String(rank),
          },
        },
        h(
          'span',
          {
            class: 'standings-rank',
            testId: `standings-rank-${row.competitorId}`,
            dataset: { value: String(rank) },
          },
          String(rank),
        ),
        h(
          'span',
          {
            class: 'standings-name',
            testId: `standings-name-${row.competitorId}`,
          },
          row.displayName,
        ),
        h(
          'span',
          { class: 'standings-metric' },
          h('span', { class: 'standings-metric-label' }, 'Pts '),
          h(
            'span',
            {
              class: 'standings-points',
              testId: `standings-points-${row.competitorId}`,
              dataset: { value: String(row.points) },
            },
            String(row.points),
          ),
        ),
        h(
          'span',
          { class: 'standings-metric' },
          h('span', { class: 'standings-metric-label' }, 'Wins '),
          h(
            'span',
            {
              class: 'standings-wins',
              testId: `standings-wins-${row.competitorId}`,
              dataset: { value: String(row.wins) },
            },
            String(row.wins),
          ),
        ),
        h('span', { class: 'standings-positions' }, positions),
        h('span', { class: 'standings-columns-label' }, `Events: ${eventColumns.length}`),
      );
    });

    const leaderboard = h(
      'section',
      { class: 'standings-board card', 'aria-label': 'Championship leaderboard' },
      h('h2', { class: 'standings-section-title' }, 'Standings'),
      rowItems.length > 0
        ? h('ol', { class: 'standings-rows' }, rowItems)
        : h('p', { class: 'standings-empty' }, 'No standings yet'),
    );

    // ---- Events ----
    const eventItems = events.map((event, index) => {
      const trackName = this._trackName(event.trackId);
      let status = 'Upcoming';
      if (event.status === 'completed') status = 'Completed';
      else if (run.status === 'active' && index === run.currentEventIndex) status = 'Next';
      return h(
        'li',
        {
          class: 'standings-event',
          testId: `standings-event-${index}`,
          dataset: { status: status.toLowerCase() },
        },
        `${index + 1}. ${trackName} — ${event.laps} laps — ${status}`,
      );
    });
    const eventsBlock = h(
      'section',
      { class: 'standings-events-block card', 'aria-label': 'Championship events' },
      h('h2', { class: 'standings-section-title' }, 'Events'),
      h('ol', { class: 'standings-events', testId: 'standings-events' }, eventItems),
    );

    // ---- Rewards ----
    const coinRewards = Array.isArray(champCfg.coinRewards) ? champCfg.coinRewards : [];
    const xpRewards = Array.isArray(champCfg.xpRewards) ? champCfg.xpRewards : [];
    let rewardsEl;
    if (completed) {
      const finalIndex =
        Number.isInteger(run.finalPosition) && run.finalPosition >= 1
          ? run.finalPosition - 1
          : 0;
      const rewardCoins = Number.isFinite(run.rewards?.coins)
        ? run.rewards.coins
        : coinRewards[finalIndex] ?? 0;
      const rewardXp = Number.isFinite(run.rewards?.xp)
        ? run.rewards.xp
        : xpRewards[finalIndex] ?? 0;
      rewardsEl = h(
        'p',
        {
          class: 'standings-rewards',
          testId: 'standings-rewards',
          dataset: { coins: String(rewardCoins), xp: String(rewardXp) },
        },
        `Championship rewards: ${rewardCoins} coins, ${rewardXp} XP — claimed`,
      );
    } else {
      const preview = coinRewards
        .map(
          (amount, index) =>
            `${ordinal(index + 1)} ${amount} coins + ${xpRewards[index] ?? 0} XP`,
        )
        .join(' · ');
      rewardsEl = h(
        'p',
        { class: 'standings-rewards', testId: 'standings-rewards' },
        `Final rewards: ${preview}`,
      );
    }

    // ---- Unlocks ----
    let unlocksEl = null;
    if (completed || mode === 'final') {
      const unlocks = engine.getFinalUnlocks?.(run.runId) || {
        tracks: [],
        vehicles: [],
      };
      const names = [
        ...(unlocks.tracks || []).map((trackId) => this._trackName(trackId)),
        ...(unlocks.vehicles || []).map((vehicleId) => this._vehicleName(vehicleId)),
      ];
      unlocksEl = h(
        'p',
        { class: 'standings-unlocks', testId: 'standings-unlocks' },
        names.length > 0 ? `Unlocked: ${names.join(' · ')}` : 'No new unlocks',
      );
    }

    const rewardsBlock = h(
      'section',
      { class: 'standings-rewards-block card', 'aria-label': 'Championship rewards' },
      h('h2', { class: 'standings-section-title' }, 'Rewards'),
      rewardsEl,
      unlocksEl,
    );

    // ---- Actions ----
    const actions = [];
    if (mode === 'final') {
      actions.push(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary',
            testId: 'standings-new-championship',
            'data-autofocus': '',
            onClick: () => engine.startNewChampionshipFromResults(),
          },
          'Start New Championship',
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-secondary',
            testId: 'standings-menu',
            onClick: () => engine.goToMainMenu(),
          },
          'Return to Menu',
        ),
      );
    }
    const actionsBlock =
      actions.length > 0 ? h('div', { class: 'standings-actions' }, actions) : null;

    this.root.replaceChildren(
      h(
        'div',
        { class: 'screen-inner standings-inner' },
        topBar,
        infoBlock,
        h(
          'div',
          { class: 'standings-columns' },
          leaderboard,
          h('div', { class: 'standings-side' }, eventsBlock, rewardsBlock),
        ),
        actionsBlock,
      ),
    );
  }
}

export default ChampionshipStandings;
