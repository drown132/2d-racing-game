// Race Results screen (contracts/ui-contract.md §12).
// Pure view of GameEngine.lastResult and the saved profile. It never mutates
// economy, progression, records or save state; reopening or refreshing renders
// the same settled result.

import { h } from './dom.js';

const MODE_LABELS = {
  circuit: 'Circuit Racing',
  'time-trial': 'Time Trial',
  championship: 'Championship',
};

const DIFFICULTY_LABELS = {
  easy: 'Easy',
  normal: 'Normal',
  hard: 'Hard',
};

const TITLE_BY_MODE = {
  circuit: 'Race Complete',
  'time-trial': 'Time Trial Complete',
  championship: 'Championship Event Complete',
};

const COIN_CATEGORY_LABELS = {
  'race-completion': 'Race Completion',
  'race-lap': 'Race Laps',
  'race-win': 'Race Win',
  'time-trial': 'Time Trial First Clear',
  'time-trial-best': 'Time Trial Best Lap',
  championship: 'Championship Final Reward',
  'level-up': 'Level-up Reward',
};

const XP_CATEGORY_LABELS = {
  'race-xp': 'Race XP',
  'time-trial-first': 'Time Trial First Clear',
  'time-trial-completion': 'Time Trial Completion',
  'time-trial-best': 'Time Trial Best Lap',
  'championship-xp': 'Championship Reward',
};

const ACHIEVEMENT_LABELS = {
  win: 'Race Winner',
  podium: 'Podium Finish',
  'clean-race': 'Clean Race',
  'new-track-record': 'New Track Record',
  'new-lap-record': 'New Personal Best Lap',
  'championship-complete': 'Championship Complete',
};

function categoryLabel(map, category) {
  if (map[category]) return map[category];
  return String(category || 'Reward')
    .split('-')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

export class ResultsScreen {
  constructor() {
    this.root = null;
    this.ctx = null;
  }

  mount(ctx) {
    this.ctx = ctx;
    this.root = h('section', {
      class: 'screen screen-results',
      testId: 'screen-results',
      'aria-label': 'Race Results',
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
    return definition?.name || trackId;
  }

  _vehicleName(vehicleId) {
    const vehicles = this.ctx?.config?.vehicles || {};
    return vehicles[vehicleId]?.name || vehicleId;
  }

  _render() {
    if (!this.root || !this.ctx) return;
    const { engine, formatTime, ordinal } = this.ctx;
    const result = engine?.lastResult || null;

    if (!result) {
      this.root.replaceChildren(
        h(
          'div',
          { class: 'screen-inner results-inner' },
          h('h1', { class: 'screen-title', testId: 'results-title' }, 'Race Complete'),
          h('p', { class: 'results-empty' }, 'No race result available.'),
          h(
            'div',
            { class: 'results-actions' },
            h(
              'button',
              {
                type: 'button',
                class: 'btn btn-primary',
                testId: 'results-menu',
                onClick: () => engine.goToMainMenu(),
              },
              'Return to Menu',
            ),
          ),
        ),
      );
      return;
    }

    const mode = result.mode || 'circuit';
    const player = result.player || {};
    const standings = Array.isArray(result.standings) ? result.standings : [];
    const rewards = result.rewards || { coins: [], xp: [], totalCoins: 0, totalXp: 0 };
    const coinRows = Array.isArray(rewards.coins) ? rewards.coins : [];
    const xpRows = Array.isArray(rewards.xp) ? rewards.xp : [];
    const levelUps = Array.isArray(result.levelUps) ? result.levelUps : [];
    const achievements = Array.isArray(result.achievements) ? result.achievements : [];
    const nextRace = result.nextRace || null;
    const trackName = this._trackName(result.trackId);
    const isTimeTrial = mode === 'time-trial';
    const isChampionship = mode === 'championship';

    // ---- Header ----
    const modeLabel = MODE_LABELS[mode] || mode;
    let subtitle = `${trackName} · ${modeLabel} · ${result.laps} ${result.laps === 1 ? 'lap' : 'laps'}`;
    if (!isTimeTrial) {
      const difficultyLabel = DIFFICULTY_LABELS[result.difficulty] || result.difficulty;
      subtitle += ` · ${difficultyLabel} difficulty`;
    }
    const title = TITLE_BY_MODE[mode] || 'Race Complete';

    const header = h(
      'header',
      { class: 'results-header' },
      h('p', { class: 'eyebrow' }, 'Race Results'),
      h('h1', { class: 'screen-title', testId: 'results-title' }, title),
      h('p', { class: 'results-subtitle', testId: 'results-subtitle' }, subtitle),
    );

    const unscoredNotice =
      result.isUnscoredRetry || (isChampionship && result.scored === false)
        ? h(
            'p',
            { class: 'results-unscored', testId: 'results-unscored-notice', role: 'status' },
            'Unscored retry — official championship result and rewards are unchanged.',
          )
        : null;

    // ---- Summary: position, total time, best lap ----
    let positionText = 'Solo';
    let positionValue = null;
    if (!isTimeTrial && Number.isInteger(player.position)) {
      const total = Math.max(1, standings.length || player.position);
      positionText = `${ordinal(player.position)} / ${total}`;
      positionValue = String(player.position);
    }
    const positionEl = h(
      'strong',
      {
        class: 'result-stat-value',
        testId: 'results-position',
        dataset: positionValue !== null ? { value: positionValue } : null,
      },
      positionText,
    );

    const totalMs = Number.isFinite(player.totalTimeMs) ? player.totalTimeMs : null;
    const bestMs = Number.isFinite(player.bestLapMs) ? player.bestLapMs : null;
    const totalTimeEl = h(
      'strong',
      {
        class: 'result-stat-value',
        testId: 'results-total-time',
        dataset: totalMs !== null ? { ms: String(totalMs) } : null,
      },
      formatTime(totalMs),
    );
    const bestLapEl = h(
      'strong',
      {
        class: 'result-stat-value',
        testId: 'results-best-lap',
        dataset: bestMs !== null ? { ms: String(bestMs) } : null,
      },
      formatTime(bestMs),
    );

    const summary = h(
      'section',
      { class: 'results-summary card', 'aria-label': 'Race summary' },
      h('div', { class: 'result-stat' }, h('span', { class: 'result-stat-label' }, 'Position'), positionEl),
      h('div', { class: 'result-stat' }, h('span', { class: 'result-stat-label' }, 'Total Time'), totalTimeEl),
      h('div', { class: 'result-stat' }, h('span', { class: 'result-stat-label' }, 'Best Lap'), bestLapEl),
    );

    // ---- Laps ----
    const lapTimes = Array.isArray(player.lapTimesMs) ? player.lapTimesMs : [];
    let bestMarked = false;
    const lapRows = lapTimes.map((lapMs, index) => {
      const isBest = bestMs !== null && lapMs === bestMs && !bestMarked;
      if (isBest) bestMarked = true;
      return h(
        'li',
        {
          class: 'lap-row',
          testId: `results-lap-${index + 1}`,
          dataset: {
            ms: String(lapMs),
            ...(isBest ? { best: 'true' } : {}),
          },
        },
        h('span', { class: 'lap-row-index' }, `Lap ${index + 1}`),
        h('span', { class: 'lap-row-time' }, formatTime(lapMs)),
      );
    });
    const lapsBlock = h(
      'section',
      { class: 'results-panel card', 'aria-label': 'Lap times' },
      h('h2', { class: 'results-panel-title' }, 'Lap Times'),
      lapRows.length > 0
        ? h('ol', { class: 'results-laps', testId: 'results-laps' }, lapRows)
        : h('p', { class: 'results-none', testId: 'results-laps' }, 'No laps completed'),
    );

    // ---- Achievements + new record ----
    const achievementItems = achievements.map((token) =>
      h(
        'li',
        {
          class: 'achievement-item',
          dataset: { achievement: token },
        },
        ACHIEVEMENT_LABELS[token] || token,
      ),
    );
    if (achievementItems.length === 0) {
      achievementItems.push(h('li', { class: 'achievement-none' }, 'No achievements'));
    }
    const achievementBlock = h(
      'section',
      { class: 'results-section', 'aria-label': 'Achievements' },
      h('h3', { class: 'results-section-title' }, 'Achievements'),
      h(
        'ul',
        { class: 'achievement-list', testId: 'results-achievements' },
        achievementItems,
      ),
    );

    const newRecords = Array.isArray(result.newRecords) ? result.newRecords : [];
    const record = result.scored
      ? newRecords.find((entry) => entry.trackId === result.trackId) || newRecords[0] || null
      : null;
    const newRecordEl = record
      ? h(
          'p',
          {
            class: 'results-new-record',
            testId: 'results-new-record',
            dataset: { ms: String(record.newBestMs) },
          },
          `New track record — ${formatTime(record.newBestMs)}`,
        )
      : null;

    // ---- Rewards ----
    const totalCoins = Number.isFinite(rewards.totalCoins) ? rewards.totalCoins : 0;
    const totalXp = Number.isFinite(rewards.totalXp) ? rewards.totalXp : 0;
    const coinsTotalEl = h(
      'strong',
      {
        class: 'reward-total-value',
        testId: 'results-coins-total',
        dataset: { value: String(totalCoins) },
      },
      String(totalCoins),
    );
    const coinItems = coinRows.map((entry, index) =>
      h(
        'li',
        {
          class: 'reward-row',
          testId: `results-coin-row-${index}`,
          dataset: {
            category: entry.category,
            amount: String(entry.amount),
          },
        },
        h('span', { class: 'reward-row-label' }, categoryLabel(COIN_CATEGORY_LABELS, entry.category)),
        h('span', { class: 'reward-row-amount' }, `+${entry.amount}`),
      ),
    );
    if (coinItems.length === 0) {
      coinItems.push(h('li', { class: 'reward-none' }, 'None'));
    }
    const coinsBreakdown = h(
      'ul',
      { class: 'reward-list', testId: 'results-coins-breakdown' },
      coinItems,
    );

    const balance = engine.saveManager?.getSave?.()?.player?.coins ?? 0;
    const coinsBalanceEl = h(
      'p',
      {
        class: 'reward-balance',
        testId: 'results-coins-balance',
        dataset: { value: String(balance) },
      },
      `Balance: ${balance} coins`,
    );

    const xpTotalEl = h(
      'strong',
      {
        class: 'reward-total-value',
        testId: 'results-xp-total',
        dataset: { value: String(totalXp) },
      },
      String(totalXp),
    );
    const xpItems = xpRows.map((entry, index) =>
      h(
        'li',
        {
          class: 'reward-row',
          testId: `results-xp-row-${index}`,
          dataset: {
            category: entry.category,
            amount: String(entry.amount),
          },
        },
        h('span', { class: 'reward-row-label' }, categoryLabel(XP_CATEGORY_LABELS, entry.category)),
        h('span', { class: 'reward-row-amount' }, `+${entry.amount}`),
      ),
    );
    if (xpItems.length === 0) {
      xpItems.push(h('li', { class: 'reward-none' }, 'None'));
    }
    const xpBreakdown = h(
      'ul',
      { class: 'reward-list', testId: 'results-xp-breakdown' },
      xpItems,
    );

    // ---- Level-ups and unlocks ----
    let levelUpBlock = null;
    if (levelUps.length > 0) {
      const unlockTrackIds = new Set(result.unlocks?.tracks || []);
      const unlockVehicleIds = new Set(result.unlocks?.vehicles || []);
      for (const levelUp of levelUps) {
        for (const trackId of levelUp.unlockedTracks || []) unlockTrackIds.add(trackId);
        for (const vehicleId of levelUp.unlockedVehicles || []) unlockVehicleIds.add(vehicleId);
      }
      const unlockParts = [];
      for (const trackId of unlockTrackIds) {
        unlockParts.push(`Track unlocked: ${this._trackName(trackId)}`);
      }
      for (const vehicleId of unlockVehicleIds) {
        unlockParts.push(`Vehicle unlocked: ${this._vehicleName(vehicleId)}`);
      }
      levelUpBlock = h(
        'div',
        { class: 'results-levelups', testId: 'results-level-up' },
        levelUps.map((levelUp) =>
          h(
            'p',
            {
              class: 'results-levelup',
              testId: `results-levelup-${levelUp.level}`,
              dataset: { level: String(levelUp.level) },
            },
            `Level ${levelUp.level} reached! +${levelUp.coinReward ?? 0} coins`,
          ),
        ),
        h(
          'p',
          { class: 'results-unlocks', testId: 'results-unlocks' },
          unlockParts.length > 0 ? unlockParts.join(' · ') : 'No new unlocks',
        ),
      );
    }

    const rewardsBlock = h(
      'section',
      { class: 'results-panel card', 'aria-label': 'Rewards' },
      h('h2', { class: 'results-panel-title' }, 'Rewards'),
      h(
        'div',
        { class: 'reward-group' },
        h(
          'div',
          { class: 'reward-total-row' },
          h('span', { class: 'reward-total-label' }, 'Coins earned'),
          coinsTotalEl,
        ),
        coinsBreakdown,
        coinsBalanceEl,
      ),
      h(
        'div',
        { class: 'reward-group' },
        h(
          'div',
          { class: 'reward-total-row' },
          h('span', { class: 'reward-total-label' }, 'XP earned'),
          xpTotalEl,
        ),
        xpBreakdown,
      ),
      levelUpBlock,
    );

    // ---- Actions ----
    const nextAvailable = !!(nextRace && nextRace.available);
    const nextLabel = nextRace?.label || 'Next Race';
    const retryNote = isChampionship
      ? h(
          'p',
          { class: 'results-note', testId: 'results-retry-note' },
          'Championship retry is unscored — official points and rewards are unchanged.',
        )
      : null;
    const retryBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary',
        testId: 'results-retry',
        ...(nextAvailable ? {} : { 'data-autofocus': '' }),
        onClick: () => engine.retryFromResults(),
      },
      'Retry',
    );
    const nextBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-primary',
        testId: 'results-next-race',
        disabled: !nextAvailable,
        ...(nextAvailable ? { 'data-autofocus': '' } : {}),
        onClick: () => {
          if (!nextAvailable) return;
          engine.nextRaceFromResults();
        },
      },
      nextLabel,
    );
    const nextReasonText = nextAvailable ? '' : nextRace?.reason || 'Next race is unavailable.';
    const nextReasonEl = h(
      'span',
      {
        class: 'results-next-reason',
        testId: 'results-next-reason',
        hidden: nextAvailable,
      },
      nextReasonText,
    );

    const menuBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost',
        testId: 'results-menu',
        onClick: () => engine.goToMainMenu(),
      },
      'Return to Menu',
    );

    const actionButtons = [retryBtn, nextBtn];
    if (
      isChampionship &&
      this.ctx.ui?.hasRegisteredOverlay?.('championship-standings')
    ) {
      actionButtons.push(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-secondary',
            testId: 'results-standings',
            onClick: () => engine.openOverlay('championship-standings', { source: 'results' }),
          },
          'View Standings',
        ),
      );
    }
    actionButtons.push(menuBtn);

    const actions = h(
      'div',
      { class: 'results-actions-wrap' },
      h('div', { class: 'results-actions' }, actionButtons),
      retryNote,
      h('div', { class: 'results-next-wrap' }, nextReasonEl),
    );

    this.root.replaceChildren(
      h(
        'div',
        { class: 'screen-inner results-inner' },
        header,
        unscoredNotice,
        summary,
        h(
          'div',
          { class: 'results-columns' },
          h('div', { class: 'results-column' }, lapsBlock, newRecordEl, achievementBlock),
          rewardsBlock,
        ),
        actions,
      ),
    );
  }
}

export default ResultsScreen;
