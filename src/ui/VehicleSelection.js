// Vehicle Selection screen (contracts/ui-contract.md §8).
// Lists all five vehicles with previews and display statistics computed from
// each vehicle's own upgrades/damage (unowned vehicles use stock stats).

import { h, setText } from './dom.js';
import { getDamageStateFor } from '../entities/Vehicle.js';
import { drawVehiclePreview } from './vehiclePreview.js';

const VEHICLE_ORDER = ['starter-gt', 'drifter', 'vortex', 'titan', 'phantom'];
const STAT_KEYS = [
  ['speed', 'topSpeed', 'Top Speed'],
  ['accel', 'acceleration', 'Acceleration'],
  ['handling', 'handling', 'Handling'],
  ['braking', 'braking', 'Braking'],
  ['nitro', 'nitro', 'Nitro'],
];

export class VehicleSelection {
  constructor() {
    this.root = null;
    this.ctx = null;
    this.refs = { cards: new Map() };
    this.message = '';
  }

  mount(ctx) {
    this.ctx = ctx;
    const engine = ctx.engine;
    const config = ctx.config;
    const vehicleIds = Object.keys(config.vehicles).length
      ? Object.keys(config.vehicles)
      : VEHICLE_ORDER;

    const coinsEl = h('span', { class: 'coin-pill', testId: 'vehicle-coins' });
    const selectedNameEl = h('span', {
      class: 'vehicle-current-selected-name',
      testId: 'vehicle-current-selected',
    });
    const messageEl = h('p', {
      class: 'inline-message',
      testId: 'vehicle-message',
      role: 'status',
      'aria-live': 'polite',
    });
    const grid = h('div', { class: 'vehicle-grid' });
    const cards = new Map();

    for (const vehicleId of vehicleIds) {
      const def = config.vehicles[vehicleId];
      const previewCanvas = h('canvas', {
        class: 'vehicle-preview',
        testId: `vehicle-preview-${vehicleId}`,
        width: 240,
        height: 150,
        role: 'img',
        'aria-label': `${def.name} preview`,
      });
      const nameEl = h(
        'span',
        { class: 'vehicle-name', testId: `vehicle-name-${vehicleId}` },
        def.name,
      );
      const descEl = h('span', { class: 'vehicle-desc' }, def.description);
      const statsEl = h('div', { class: 'vehicle-stats' });
      const statRefs = {};
      for (const [statKey, statProp, label] of STAT_KEYS) {
        const valueEl = h('span', {
          class: 'vehicle-stat-value',
          testId: `vehicle-stat-${statKey}-${vehicleId}`,
        });
        statRefs[statKey] = { valueEl, prop: statProp };
        statsEl.appendChild(
          h(
            'div',
            { class: 'vehicle-stat-row' },
            h('span', { class: 'vehicle-stat-label' }, label),
            valueEl,
          ),
        );
      }
      const statusSlot = h('div', { class: 'vehicle-status-slot' });

      const card = h(
        'article',
        {
          class: 'vehicle-card card',
          testId: `vehicle-card-${vehicleId}`,
          dataset: { vehicleId, selected: 'false' },
        },
        h('div', { class: 'vehicle-preview-frame' }, previewCanvas),
        nameEl,
        descEl,
        statsEl,
        statusSlot,
      );

      cards.set(vehicleId, {
        card,
        previewCanvas,
        def,
        statRefs,
        statusSlot,
        statusKey: null,
      });
      grid.appendChild(card);
    }

    this.refs = {
      coinsEl,
      selectedNameEl,
      messageEl,
      cards,
      message: '',
    };

    this.root = h(
      'section',
      {
        class: 'screen screen-vehicle-selection',
        testId: 'screen-vehicle-selection',
        'aria-label': 'Vehicle Selection',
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
              testId: 'vehicle-back',
              onClick: () => engine.goToMainMenu(),
            },
            '← Back',
          ),
          h(
            'div',
            { class: 'top-bar-title' },
            h('p', { class: 'eyebrow' }, 'Choose your ride'),
            h('h1', { class: 'screen-title' }, 'Vehicle Selection'),
          ),
          coinsEl,
        ),
        h(
          'div',
          { class: 'vehicle-subbar' },
          h('span', { class: 'vehicle-current-selected' }, 'Current vehicle: ', selectedNameEl),
        ),
        grid,
        messageEl,
      ),
    );

    this.refresh();
    return this.root;
  }

  onShow() {
    this.message = '';
    this.refresh();
  }

  onHide() {}

  _setMessage(text) {
    this.message = text || '';
    if (this.refs.messageEl) setText(this.refs.messageEl, this.message);
  }

  _buy(vehicleId) {
    if (!this.ctx) return;
    const { engine } = this.ctx;
    const def = engine.config.vehicles[vehicleId];
    const result = engine.garageManager.purchaseVehicle(vehicleId);
    if (result.ok) {
      const text = `Purchased ${def.name} for ${result.cost} coins.`;
      this._setMessage(text);
      engine.ui?.toast?.(text, 'success');
    } else if (result.reason === 'INSUFFICIENT_COINS') {
      const text = `Not enough coins — need ${result.shortfall} more.`;
      this._setMessage(text);
      engine.ui?.toast?.(text, 'error');
    } else {
      const text = `Could not purchase ${def.name}.`;
      this._setMessage(text);
      engine.ui?.toast?.(text, 'error');
    }
    this.refresh();
  }

  _select(vehicleId) {
    if (!this.ctx) return;
    const { engine } = this.ctx;
    const def = engine.config.vehicles[vehicleId];
    const result = engine.garageManager.selectVehicle(vehicleId);
    if (result.ok) {
      this._setMessage(`Selected ${def.name}.`);
    } else {
      const text = `Could not select ${def.name}.`;
      this._setMessage(text);
      engine.ui?.toast?.(text, 'error');
    }
    this.refresh();
  }

  _buildStatus(ref, vehicleId, { owned, selected, coins, config }) {
    const { engine } = this.ctx;
    const unlock = ref.def.unlock || { type: 'free' };
    const isCoinLocked = !owned && unlock.type === 'coins';
    const isLevelLocked = !owned && unlock.type === 'level';
    const key = selected
      ? 'selected'
      : owned
        ? 'owned'
        : isCoinLocked
          ? `locked-coin:${unlock.cost}:${coins < unlock.cost ? unlock.cost - coins : 0}`
          : isLevelLocked
            ? `locked-level:${unlock.level}`
            : 'locked';
    if (ref.statusKey === key) return;
    ref.statusKey = key;
    const children = [];

    if (selected) {
      children.push(
        h(
          'span',
          {
            class: 'badge badge-selected',
            testId: `vehicle-selected-${vehicleId}`,
          },
          'Selected',
        ),
      );
    } else if (owned) {
      children.push(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary vehicle-action',
            testId: `vehicle-select-${vehicleId}`,
            onClick: () => this._select(vehicleId),
          },
          'Select',
        ),
      );
    } else if (isCoinLocked) {
      const cost = unlock.cost;
      const shortfall = Math.max(0, cost - coins);
      children.push(
        h(
          'p',
          {
            class: 'vehicle-lock',
            testId: `vehicle-lock-${vehicleId}`,
          },
          `Locked — ${cost} coins`,
        ),
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-secondary vehicle-action',
            testId: `vehicle-buy-${vehicleId}`,
            onClick: () => this._buy(vehicleId),
          },
          `Buy — ${cost} coins`,
        ),
      );
      if (shortfall > 0) {
        children.push(
          h(
            'p',
            {
              class: 'shortfall-hint',
              testId: `vehicle-shortfall-${vehicleId}`,
            },
            `Need ${shortfall} more coins`,
          ),
        );
      }
    } else if (isLevelLocked) {
      children.push(
        h(
          'p',
          {
            class: 'vehicle-lock',
            testId: `vehicle-lock-${vehicleId}`,
          },
          `Unlocks at Level ${unlock.level}`,
        ),
      );
    }
    ref.statusSlot.replaceChildren(...children);
  }

  refresh() {
    if (!this.ctx || !this.root) return;
    const { engine, config } = this.ctx;
    const save = engine.saveManager.getSave();
    const coins = save.player.coins;
    const selectedId = save.garage.selectedCar;
    const selectedDef = config.vehicles[selectedId];

    setText(this.refs.coinsEl, `Coins: ${coins}`);
    this.refs.coinsEl.dataset.value = String(coins);
    setText(this.refs.selectedNameEl, selectedDef ? selectedDef.name : selectedId || '');
    setText(this.refs.messageEl, this.message || '');

    for (const [vehicleId, ref] of this.refs.cards) {
      const owned = save.garage.ownedCars.includes(vehicleId);
      const selected = vehicleId === selectedId;
      const levels = owned ? save.garage.upgrades[vehicleId] : null;
      const damage = owned ? save.garage.damage[vehicleId] || 0 : 0;
      const stats = engine.upgradeManager.getDisplayStats(ref.def, levels || {}, damage);
      const state = getDamageStateFor(damage, config);

      ref.card.dataset.selected = String(selected);
      ref.card.classList.toggle('is-selected', selected);
      ref.card.classList.toggle('is-owned', owned);
      ref.card.classList.toggle('is-locked', !owned);

      for (const [statKey, statRef] of Object.entries(ref.statRefs)) {
        const stat = stats[statRef.prop];
        const unitText = stat.unit
          ? stat.unit.startsWith('%')
            ? `${stat.value}${stat.unit}`
            : `${stat.value} ${stat.unit}`
          : `${stat.value}`;
        setText(statRef.valueEl, unitText);
        statRef.valueEl.dataset.value = String(stat.value);
      }

      const sprite = engine.assetLoader.getCarSprite(vehicleId);
      drawVehiclePreview(ref.previewCanvas, sprite, { damage, state });
      this._buildStatus(ref, vehicleId, { owned, selected, coins, config });
    }
  }
}

export default VehicleSelection;
