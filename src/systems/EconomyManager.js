// Coin economy: balances, idempotent awards, validated spends, ledger, and pure reward
// calculators (contracts/config-contract.md §6, contracts/module-contracts.md §7).

import defaultConfig from '../config/index.js';

const AWARD_CATEGORIES = new Set([
  'race-completion',
  'race-lap',
  'race-win',
  'championship',
  'time-trial',
  'time-trial-best',
  'level-up',
]);
const SPEND_CATEGORIES = new Set(['purchase-vehicle', 'upgrade', 'repair']);

function multiplierFor(cfg, difficulty) {
  const table = cfg.economy.difficultyMultipliers;
  return table[difficulty] || table.normal || { coins: 1, xp: 1 };
}

export class EconomyManager {
  constructor({
    saveManager,
    config: cfg = defaultConfig,
    eventBus = null,
    clock = () => Date.now(),
    idGenerator = null,
  } = {}) {
    this.saveManager = saveManager;
    this.config = cfg;
    this.eventBus = eventBus;
    this.clock = typeof clock === 'function' ? clock : () => Date.now();
    this.idGenerator = idGenerator;
    this._seq = 0;
    this._maxEntries = cfg.economy?.transaction?.maxEntries ?? 200;
  }

  _save() {
    return this.saveManager.getSave();
  }

  createTransactionId() {
    this._seq += 1;
    if (typeof this.idGenerator === 'function') return this.idGenerator('tx', this._seq);
    const ts = Math.max(0, Math.floor(this.clock()));
    return `tx-${ts.toString(36)}-${this._seq}`;
  }

  getCoins() {
    return this._save().player.coins;
  }

  hasClaimed(refId) {
    return this._save().claimedRewards.includes(refId);
  }

  getTransactions() {
    return this._save().transactions.slice();
  }

  _recordTransaction(transaction) {
    const save = this._save();
    save.transactions.push(transaction);
    while (save.transactions.length > this._maxEntries) save.transactions.shift();
    this.eventBus?.emit('transaction:recorded', { transaction });
  }

  awardCoins(refId, amount, category) {
    const save = this._save();
    const coins = save.player.coins;
    if (typeof refId !== 'string' || refId.length === 0) {
      return { awarded: false, reason: 'INVALID_REF', coins };
    }
    if (!Number.isInteger(amount) || amount <= 0) {
      return { awarded: false, reason: 'INVALID_AMOUNT', coins };
    }
    if (!AWARD_CATEGORIES.has(category)) {
      return { awarded: false, reason: 'INVALID_CATEGORY', coins };
    }
    if (save.claimedRewards.includes(refId)) {
      return { awarded: false, alreadyClaimed: true, coins };
    }
    save.claimedRewards.push(refId);
    save.player.coins += amount;
    const transaction = {
      id: this.createTransactionId(),
      type: 'award',
      amount,
      category,
      refId,
      balanceAfter: save.player.coins,
      timestamp: Math.max(0, Math.floor(this.clock())),
    };
    this._recordTransaction(transaction);
    this.eventBus?.emit('coins:changed', { coins: save.player.coins, delta: amount, reason: category });
    return { awarded: true, coins: save.player.coins, transaction };
  }

  spendCoins(amount, category, refId, options = {}) {
    const save = this._save();
    const coins = save.player.coins;
    if (!Number.isInteger(amount) || amount <= 0) {
      return { ok: false, reason: 'INVALID_AMOUNT', coins };
    }
    if (!SPEND_CATEGORIES.has(category)) {
      return { ok: false, reason: 'INVALID_CATEGORY', coins };
    }
    if (typeof refId !== 'string' || refId.length === 0) {
      return { ok: false, reason: 'INVALID_REF', coins };
    }
    if (coins < amount) {
      return { ok: false, reason: 'INSUFFICIENT_COINS', coins, shortfall: amount - coins };
    }
    save.player.coins -= amount;
    const transaction = {
      id: options.transactionId || this.createTransactionId(),
      type: 'spend',
      amount,
      category,
      refId,
      balanceAfter: save.player.coins,
      timestamp: Math.max(0, Math.floor(this.clock())),
    };
    this._recordTransaction(transaction);
    this.eventBus?.emit('coins:changed', { coins: save.player.coins, delta: -amount, reason: category });
    return { ok: true, coins: save.player.coins, transaction };
  }

  // ---- Pure reward calculators ----

  calculateRaceRewards({ raceId, difficulty = 'normal', position = 1, lapsCompleted = 0 } = {}) {
    const cfg = this.config;
    const rewards = cfg.economy.raceRewards;
    const mult = multiplierFor(cfg, difficulty);
    const coins = [];
    const xp = [];
    const push = (list, category, amount, refId) => {
      const rounded = Math.round(amount);
      if (rounded > 0) list.push({ category, amount: rounded, refId });
    };
    push(coins, 'race-completion', rewards.completion * mult.coins, `race:${raceId}:completion`);
    push(coins, 'race-lap', rewards.perLap * Math.max(0, lapsCompleted) * mult.coins, `race:${raceId}:laps`);
    if (position === 1) {
      push(coins, 'race-win', rewards.win * mult.coins, `race:${raceId}:win`);
    }
    const posIndex = Number.isInteger(position) && position >= 1 ? position - 1 : 0;
    const positionXp = rewards.xpPosition[posIndex] ?? 0;
    const baseXp = rewards.xpBase + positionXp + (position === 1 ? rewards.winXpBonus : 0);
    push(xp, 'race-xp', baseXp * mult.xp, `race:${raceId}:xp`);
    return { coins, xp };
  }

  calculateTimeTrialFirstReward(trackId) {
    const cfg = this.config;
    const rewards = cfg.economy.timeTrialRewards;
    return {
      coins: [{ category: 'time-trial', amount: rewards.firstCoins, refId: `tt-first:${trackId}` }],
      xp: [{ category: 'time-trial-first', amount: rewards.firstXp, refId: `tt-first:${trackId}:xp` }],
    };
  }

  calculateTimeTrialCompletionXp(raceId) {
    const cfg = this.config;
    return {
      coins: [],
      xp: [
        {
          category: 'time-trial-completion',
          amount: cfg.economy.timeTrialRewards.completionXp,
          refId: `tt-complete:${raceId}:xp`,
        },
      ],
    };
  }

  calculateTimeTrialBestLapReward(trackId, lapId) {
    const cfg = this.config;
    const rewards = cfg.economy.timeTrialRewards;
    return {
      coins: [
        {
          category: 'time-trial-best',
          amount: rewards.bestLapCoins,
          refId: `tt-best:${trackId}:${lapId}`,
        },
      ],
      xp: [
        {
          category: 'time-trial-best',
          amount: rewards.bestLapXp,
          refId: `tt-best:${trackId}:${lapId}:xp`,
        },
      ],
    };
  }

  calculateChampionshipRewards(runId, finalPosition) {
    const cfg = this.config;
    const champ = cfg.economy.championship;
    const idx = Math.max(1, Math.min(6, Number.isInteger(finalPosition) ? finalPosition : 6)) - 1;
    return {
      coins: [
        {
          category: 'championship',
          amount: champ.coinRewards[idx],
          refId: `championship:${runId}:final`,
        },
      ],
      xp: [
        {
          category: 'championship-xp',
          amount: champ.xpRewards[idx],
          refId: `championship:${runId}:final:xp`,
        },
      ],
    };
  }

  calculateRepairCost(damage) {
    if (typeof damage !== 'number' || !Number.isFinite(damage) || damage <= 0) return null;
    const perPoint = this.config.economy.repair?.costPerPoint ?? 2;
    return Math.ceil(damage) * perPoint;
  }
}

export default EconomyManager;
