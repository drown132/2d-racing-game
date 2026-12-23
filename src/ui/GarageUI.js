// Garage screen (contracts/ui-contract.md §9).
// Roster of all five vehicles plus a detail panel for the focused vehicle.
// All ownership, purchase, repair and upgrade rules are delegated to
// GarageManager / UpgradeManager; this module only presents and wires them.

import { h, setText } from './dom.js';
import { getDamageStateFor } from '../entities/Vehicle.js';
import { drawVehiclePreview } from './vehiclePreview.js';

const VEHICLE_ORDER = ['starter-gt', 'drifter', 'vortex', 'titan', 'phantom'];
const UPGRADE_ORDER = ['engine', 'tires', 'handling', 'brakes', 'nitro', 'boost'];
const STAT_ROWS = [
  ['speed', 'topSpeed', 'Top Speed'],
  ['accel', 'acceleration', 'Acceleration'],
  ['handling', 'handling', 'Handling'],
  ['braking', 'braking', 'Braking'],
  ['nitro', 'nitro', 'Nitro'],
];

function capitalize(text) {
  if (!text) return '';
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatBar(value) {
  if (!Number.isFinite(value)) return '0';
  return String(Math.round(Math.max(0, Math.min(1, value)) * 10000) / 10000);
}

export class GarageUI {
  constructor() {
    this.root = null;
    this.ctx = null;
    this.focusedId = null;
    this.message = '';
    this.refs = { roster: new Map(), upgrades: new Map() };
  }

  mount(ctx) {
    this.ctx = ctx;
    const engine = ctx.engine;
    const config = ctx.config;
    const vehicleIds = Object.keys(config.vehicles).length
      ? Object.keys(config.vehicles)
      : VEHICLE_ORDER;
    const upgradeOrder =
      Array.isArray(config.upgrades?.order) && config.upgrades.order.length
        ? config.upgrades.order
        : UPGRADE_ORDER;
    const maxLevel = config.upgrades?.maxLevel ?? 4;

    this.focusedId = engine.garageManager.getSelectedVehicleId();

    const coinsEl = h('span', { class: 'coin-pill', testId: 'garage-coins' });
    const messageEl = h('p', {
      class: 'inline-message',
      testId: 'garage-message',
      role: 'status',
      'aria-live': 'polite',
    });

    // ---- Roster ----
    const rosterEl = h('div', { class: 'garage-roster' });
    const roster = new Map();
    for (const vehicleId of vehicleIds) {
      const def = config.vehicles[vehicleId];
      const previewCanvas = h('canvas', {
        class: 'garage-roster-preview',
        width: 128,
        height: 84,
        role: 'img',
        'aria-label': `${def.name} preview`,
      });
      const nameEl = h('span', { class: 'garage-roster-name' }, def.name);
      const ownerEl = h('span', {
        class: 'garage-owner-badge',
        testId: `garage-owner-${vehicleId}`,
      });
      const summaryEl = h('span', { class: 'garage-roster-summary' });
      const card = h(
        'button',
        {
          type: 'button',
          class: 'garage-car card',
          testId: `garage-car-${vehicleId}`,
          dataset: { vehicleId, focused: 'false' },
          'aria-pressed': 'false',
          onClick: () => this._focusVehicle(vehicleId),
        },
        h('span', { class: 'garage-roster-preview-frame' }, previewCanvas),
        h(
          'span',
          { class: 'garage-roster-info' },
          nameEl,
          ownerEl,
          summaryEl,
        ),
      );
      roster.set(vehicleId, {
        card,
        previewCanvas,
        def,
        ownerEl,
        summaryEl,
      });
      rosterEl.appendChild(card);
    }

    // ---- Detail panel ----
    const detailPreview = h('canvas', {
      class: 'garage-preview',
      testId: 'garage-preview',
      width: 420,
      height: 250,
      role: 'img',
      'aria-label': 'Focused vehicle preview',
    });
    const vehicleNameEl = h('h2', {
      class: 'garage-vehicle-name',
      testId: 'garage-vehicle-name',
    });
    const vehicleDescEl = h('p', {
      class: 'garage-vehicle-desc',
      testId: 'garage-vehicle-desc',
    });
    const actionSlot = h('div', { class: 'garage-action-slot' });

    const statRefs = {};
    const statsEl = h('div', { class: 'garage-stats' });
    for (const [key, prop, label] of STAT_ROWS) {
      const valueEl = h('span', {
        class: 'garage-stat-value',
        testId: `garage-stat-${key}`,
      });
      const fillEl = h('span', {
        class: 'garage-bar-fill',
        testId: `garage-bar-${key}`,
        dataset: { value: '0' },
      });
      const trackEl = h(
        'span',
        {
          class: 'garage-bar-track',
          role: 'progressbar',
          'aria-label': label,
          'aria-valuemin': '0',
          'aria-valuemax': '1',
          'aria-valuenow': '0',
        },
        fillEl,
      );
      statRefs[key] = { valueEl, fillEl, trackEl, prop };
      statsEl.appendChild(
        h(
          'div',
          { class: 'garage-stat-row' },
          h('span', { class: 'garage-stat-label' }, label),
          trackEl,
          valueEl,
        ),
      );
    }

    const damageValueEl = h('span', {
      class: 'garage-damage-value',
      testId: 'garage-damage-value',
    });
    const repairCostEl = h('span', {
      class: 'garage-repair-cost',
      testId: 'garage-repair-cost',
    });
    const repairReasonEl = h('span', {
      class: 'action-reason',
      testId: 'garage-repair-reason',
      hidden: true,
    });
    const repairShortfallEl = h('span', {
      class: 'shortfall-hint',
      testId: 'garage-repair-shortfall',
      hidden: true,
    });
    const repairBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-secondary',
        testId: 'garage-repair',
        onClick: () => this._repair(),
      },
      'Repair',
    );
    const repairSection = h(
      'div',
      { class: 'garage-repair-section card' },
      h(
        'div',
        { class: 'garage-repair-info' },
        h('span', { class: 'garage-section-label' }, 'Condition'),
        damageValueEl,
        repairCostEl,
      ),
      h(
        'div',
        { class: 'garage-repair-actions' },
        repairReasonEl,
        repairShortfallEl,
        repairBtn,
      ),
    );

    // ---- Upgrades ----
    const upgradesEl = h('div', { class: 'garage-upgrades' });
    const upgrades = new Map();
    for (const category of upgradeOrder) {
      const meta = config.upgrades.categories[category];
      const labelEl = h('span', { class: 'upgrade-label' }, meta.label);
      const effectEl = h(
        'span',
        {
          class: 'upgrade-effect',
          testId: `upgrade-effect-${category}`,
        },
        meta.effectLabel,
      );
      const levelEl = h('span', {
        class: 'upgrade-level',
        testId: `upgrade-level-${category}`,
      });
      const currentEl = h('span', {
        class: 'upgrade-current',
        testId: `upgrade-current-${category}`,
      });
      const nextEl = h('span', {
        class: 'upgrade-next',
        testId: `upgrade-next-${category}`,
      });
      const costEl = h('span', {
        class: 'upgrade-cost',
        testId: `upgrade-cost-${category}`,
      });
      const reasonEl = h('span', {
        class: 'action-reason',
        testId: `upgrade-reason-${category}`,
        hidden: true,
      });
      const shortfallEl = h('span', {
        class: 'shortfall-hint',
        testId: `upgrade-shortfall-${category}`,
        hidden: true,
      });
      const buyBtn = h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary upgrade-buy',
          testId: `upgrade-buy-${category}`,
          onClick: () => this._upgrade(category),
        },
        'Upgrade',
      );
      const row = h(
        'div',
        {
          class: 'upgrade-row card',
          testId: `upgrade-row-${category}`,
          dataset: { category },
        },
        h(
          'div',
          { class: 'upgrade-head' },
          labelEl,
          levelEl,
          effectEl,
        ),
        h(
          'div',
          { class: 'upgrade-values' },
          h('span', { class: 'upgrade-value-item' }, h('span', { class: 'upgrade-value-tag' }, 'Current'), currentEl),
          h('span', { class: 'upgrade-value-arrow', 'aria-hidden': 'true' }, '→'),
          h('span', { class: 'upgrade-value-item' }, h('span', { class: 'upgrade-value-tag' }, 'Next'), nextEl),
        ),
        h(
          'div',
          { class: 'upgrade-actions' },
          costEl,
          reasonEl,
          shortfallEl,
          buyBtn,
        ),
      );
      upgrades.set(category, {
        meta,
        row,
        levelEl,
        currentEl,
        nextEl,
        costEl,
        reasonEl,
        shortfallEl,
        buyBtn,
      });
      upgradesEl.appendChild(row);
    }

    const detailEl = h(
      'div',
      { class: 'garage-detail' },
      h(
        'div',
        { class: 'garage-detail-head' },
        h('div', { class: 'garage-preview-frame' }, detailPreview),
        h(
          'div',
          { class: 'garage-detail-info' },
          vehicleNameEl,
          vehicleDescEl,
          actionSlot,
        ),
      ),
      statsEl,
      repairSection,
      h('h3', { class: 'garage-section-title' }, 'Upgrades'),
      upgradesEl,
    );

    this.refs = {
      coinsEl,
      messageEl,
      roster,
      rosterEl,
      detailPreview,
      vehicleNameEl,
      vehicleDescEl,
      actionSlot,
      actionKey: null,
      statRefs,
      damageValueEl,
      repairCostEl,
      repairReasonEl,
      repairShortfallEl,
      repairBtn,
      upgrades,
      maxLevel,
      message: '',
      focusedId: this.focusedId,
    };

    this.root = h(
      'section',
      {
        class: 'screen screen-garage',
        testId: 'screen-garage',
        'aria-label': 'Garage',
      },
      h(
        'div',
        { class: 'screen-inner garage-inner' },
        h(
          'header',
          { class: 'top-bar' },
          h(
            'button',
            {
              type: 'button',
              class: 'btn btn-ghost',
              testId: 'garage-back',
              onClick: () => engine.goToMainMenu(),
            },
            '← Back',
          ),
          h(
            'div',
            { class: 'top-bar-title' },
            h('p', { class: 'eyebrow' }, 'Tune, repair and choose your car'),
            h('h1', { class: 'screen-title' }, 'Garage'),
          ),
          coinsEl,
        ),
        h('div', { class: 'garage-layout' }, rosterEl, detailEl),
        messageEl,
      ),
    );

    this.refresh();
    return this.root;
  }

  onShow() {
    if (this.ctx) {
      this.focusedId = this.ctx.engine.garageManager.getSelectedVehicleId();
    }
    this.message = '';
    this.refresh();
  }

  onHide() {}

  _setMessage(text) {
    this.message = text || '';
    if (this.refs.messageEl) setText(this.refs.messageEl, this.message);
  }

  _focusVehicle(vehicleId) {
    if (!this.refs.roster?.has(vehicleId)) return;
    if (this.focusedId !== vehicleId) {
      this.focusedId = vehicleId;
      this.message = '';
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

  _repair() {
    if (!this.ctx || !this.focusedId) return;
    const { engine } = this.ctx;
    const vehicleId = this.focusedId;
    const def = engine.config.vehicles[vehicleId];
    const result = engine.garageManager.repairVehicle(vehicleId);
    if (result.ok) {
      const text = `Repaired ${def.name} for ${result.cost} coins.`;
      this._setMessage(text);
      engine.ui?.toast?.(text, 'success');
    } else if (result.reason === 'INSUFFICIENT_COINS') {
      const text = `Not enough coins — need ${result.shortfall} more.`;
      this._setMessage(text);
      engine.ui?.toast?.(text, 'error');
    } else {
      const text = 'Could not repair this vehicle.';
      this._setMessage(text);
      engine.ui?.toast?.(text, 'error');
    }
    this.refresh();
  }

  _upgrade(category) {
    if (!this.ctx || !this.focusedId) return;
    const { engine } = this.ctx;
    const vehicleId = this.focusedId;
    const meta = engine.config.upgrades.categories[category];
    const result = engine.upgradeManager.purchaseUpgrade(vehicleId, category);
    if (result.ok) {
      const text = `Upgraded ${meta.label} to Level ${result.level} for ${result.cost} coins.`;
      this._setMessage(text);
      engine.ui?.toast?.(text, 'success');
    } else if (result.reason === 'INSUFFICIENT_COINS') {
      const text = `Not enough coins — need ${result.shortfall} more.`;
      this._setMessage(text);
      engine.ui?.toast?.(text, 'error');
    } else {
      const text = 'Could not upgrade this category.';
      this._setMessage(text);
      engine.ui?.toast?.(text, 'error');
    }
    this.refresh();
  }

  _ownerBadgeText(vehicleId, { owned, selected, config }) {
    if (selected) return 'Selected';
    if (owned) return 'Owned';
    const def = config.vehicles[vehicleId];
    const unlock = def?.unlock || { type: 'free' };
    if (unlock.type === 'level') return `Unlocks at Level ${unlock.level}`;
    if (unlock.type === 'coins') return `Locked — ${unlock.cost} coins`;
    return 'Locked';
  }

  _updateActionSlot(vehicleId, { owned, selected, coins, level, config }) {
    const refs = this.refs;
    const def = config.vehicles[vehicleId];
    const unlock = def.unlock || { type: 'free' };
    const shortfall =
      !owned && unlock.type === 'coins' ? Math.max(0, unlock.cost - coins) : 0;
    const key = `${vehicleId}|${owned ? 1 : 0}|${selected ? 1 : 0}|${shortfall}|${level}`;
    if (refs.actionKey === key) return;
    refs.actionKey = key;
    const children = [];
    if (owned && selected) {
      children.push(
        h(
          'span',
          { class: 'badge badge-selected', testId: 'garage-selected-badge' },
          'Selected Vehicle',
        ),
      );
    } else if (owned && !selected) {
      children.push(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-primary',
            testId: `garage-select-${vehicleId}`,
            onClick: () => this._select(vehicleId),
          },
          'Select Vehicle',
        ),
      );
    } else if (!owned && unlock.type === 'coins') {
      children.push(
        h(
          'button',
          {
            type: 'button',
            class: 'btn btn-secondary',
            testId: `garage-buy-${vehicleId}`,
            onClick: () => this._buy(vehicleId),
          },
          `Buy — ${unlock.cost} coins`,
        ),
      );
      if (shortfall > 0) {
        children.push(
          h(
            'span',
            { class: 'shortfall-hint', testId: `garage-shortfall-${vehicleId}` },
            `Need ${shortfall} more coins`,
          ),
        );
      }
    } else if (!owned && unlock.type === 'level') {
      children.push(
        h(
          'span',
          { class: 'garage-lock', testId: `garage-lock-${vehicleId}` },
          `Unlocks at Level ${unlock.level} — current Level ${level}`,
        ),
      );
    }
    refs.actionSlot.replaceChildren(...children);
  }

  refresh() {
    if (!this.ctx || !this.root) return;
    const { engine, config } = this.ctx;
    const save = engine.saveManager.getSave();
    const coins = save.player.coins;
    const selectedId = save.garage.selectedCar;
    const playerLevel = save.player.level;

    if (!this.refs.roster.has(this.focusedId)) {
      this.focusedId = selectedId;
      if (!this.refs.roster.has(this.focusedId)) {
        const first = this.refs.roster.keys().next();
        this.focusedId = first.done ? null : first.value;
      }
    }
    const focusedId = this.focusedId;
    const focusedDef = config.vehicles[focusedId];

    setText(this.refs.coinsEl, `Coins: ${coins}`);
    this.refs.coinsEl.dataset.value = String(coins);
    setText(this.refs.messageEl, this.message || '');

    // ---- Roster ----
    for (const [vehicleId, ref] of this.refs.roster) {
      const owned = save.garage.ownedCars.includes(vehicleId);
      const selected = vehicleId === selectedId;
      const focused = vehicleId === focusedId;
      const levels = owned ? save.garage.upgrades[vehicleId] : null;
      const damage = owned ? save.garage.damage[vehicleId] || 0 : 0;
      const state = getDamageStateFor(damage, config);

      ref.card.dataset.focused = String(focused);
      ref.card.classList.toggle('is-focused', focused);
      ref.card.classList.toggle('is-selected', selected);
      ref.card.classList.toggle('is-locked', !owned);
      ref.card.setAttribute('aria-pressed', String(focused));
      if (focused) ref.card.setAttribute('data-autofocus', '');
      else ref.card.removeAttribute('data-autofocus');

      setText(ref.ownerEl, this._ownerBadgeText(vehicleId, { owned, selected, config }));
      ref.ownerEl.dataset.ownerState = selected
        ? 'selected'
        : owned
          ? 'owned'
          : 'locked';

      let totalLevels = 0;
      for (const category of Object.keys(config.upgrades.categories)) {
        const lv = levels?.[category];
        totalLevels += Number.isInteger(lv) ? lv : 0;
      }
      setText(ref.summaryEl, `Upgrades ${totalLevels}/${Object.keys(config.upgrades.categories).length * this.refs.maxLevel}`);

      const sprite = engine.assetLoader.getCarSprite(vehicleId);
      drawVehiclePreview(ref.previewCanvas, sprite, { damage, state });
    }

    if (!focusedDef) return;

    // ---- Focused detail ----
    const owned = save.garage.ownedCars.includes(focusedId);
    const selected = focusedId === selectedId;
    const levels = owned ? save.garage.upgrades[focusedId] : null;
    const damage = owned ? save.garage.damage[focusedId] || 0 : 0;
    const damageState = getDamageStateFor(damage, config);
    const stats = engine.upgradeManager.getDisplayStats(focusedDef, levels || {}, damage);

    setText(this.refs.vehicleNameEl, focusedDef.name);
    setText(this.refs.vehicleDescEl, focusedDef.description);
    this._updateActionSlot(focusedId, {
      owned,
      selected,
      coins,
      level: playerLevel,
      config,
    });

    for (const [key, statRef] of Object.entries(this.refs.statRefs)) {
      const stat = stats[statRef.prop];
      const unitText = stat.unit
        ? stat.unit.startsWith('%')
          ? `${stat.value}${stat.unit}`
          : `${stat.value} ${stat.unit}`
        : `${stat.value}`;
      setText(statRef.valueEl, unitText);
      statRef.valueEl.dataset.value = String(stat.value);
      const barValue = formatBar(stat.bar);
      statRef.fillEl.dataset.value = barValue;
      statRef.fillEl.style.width = `${Math.max(0, Math.min(1, stat.bar)) * 100}%`;
      statRef.trackEl.setAttribute('aria-valuenow', barValue);
    }

    const sprite = engine.assetLoader.getCarSprite(focusedId);
    drawVehiclePreview(this.refs.detailPreview, sprite, { damage, state: damageState });

    // ---- Damage + repair ----
    const rounded = Math.round(Math.max(0, Math.min(100, damage)));
    setText(
      this.refs.damageValueEl,
      `${rounded}% — ${capitalize(damageState)}`,
    );
    this.refs.damageValueEl.dataset.value = String(rounded);
    this.refs.damageValueEl.dataset.state = damageState;

    const repairReason = engine.garageManager.getRepairReason(focusedId);
    const repairCost = engine.garageManager.getRepairCost(focusedId);
    if (repairReason === 'NOT_OWNED') {
      setText(this.refs.repairCostEl, 'Own this vehicle to repair');
      delete this.refs.repairCostEl.dataset.value;
    } else if (repairReason === 'NO_DAMAGE' || repairCost === null) {
      setText(this.refs.repairCostEl, 'No repairs needed');
      delete this.refs.repairCostEl.dataset.value;
    } else {
      setText(this.refs.repairCostEl, `Repair cost: ${repairCost} coins`);
      this.refs.repairCostEl.dataset.value = String(repairCost);
    }

    const repairDisabled = repairReason !== null;
    this.refs.repairBtn.disabled = repairDisabled;
    if (repairDisabled) {
      setText(
        this.refs.repairReasonEl,
        repairReason === 'NOT_OWNED' ? 'Own this vehicle to repair' : 'No repairs needed',
      );
      this.refs.repairReasonEl.hidden = false;
    } else {
      setText(this.refs.repairReasonEl, '');
      this.refs.repairReasonEl.hidden = true;
    }
    const repairShortfall =
      !repairDisabled && repairCost !== null ? Math.max(0, repairCost - coins) : 0;
    if (repairShortfall > 0) {
      setText(this.refs.repairShortfallEl, `Need ${repairShortfall} more coins`);
      this.refs.repairShortfallEl.hidden = false;
    } else {
      setText(this.refs.repairShortfallEl, '');
      this.refs.repairShortfallEl.hidden = true;
    }

    // ---- Upgrade rows ----
    const previews = engine.upgradeManager.getUpgradePreview(focusedId);
    const previewByCategory = new Map(previews.map((preview) => [preview.category, preview]));
    for (const [category, rowRef] of this.refs.upgrades) {
      const preview = previewByCategory.get(category);
      if (!preview) continue;
      const maxed = !!preview.isMaxed;
      setText(rowRef.levelEl, `Level ${preview.level} / ${preview.maxLevel}`);
      rowRef.levelEl.dataset.level = String(preview.level);
      setText(rowRef.currentEl, preview.currentText);
      setText(rowRef.nextEl, preview.nextText);
      if (maxed) {
        setText(rowRef.costEl, 'MAX');
        delete rowRef.costEl.dataset.value;
      } else {
        setText(rowRef.costEl, `${preview.nextCost} coins`);
        rowRef.costEl.dataset.value = String(preview.nextCost);
      }

      const structurallyDisabled = !owned || maxed;
      rowRef.buyBtn.disabled = structurallyDisabled;
      if (!owned) {
        setText(rowRef.reasonEl, 'Own this vehicle to upgrade');
        rowRef.reasonEl.hidden = false;
      } else if (maxed) {
        setText(rowRef.reasonEl, 'Max level reached');
        rowRef.reasonEl.hidden = false;
      } else {
        setText(rowRef.reasonEl, '');
        rowRef.reasonEl.hidden = true;
      }

      const shortfall =
        !structurallyDisabled && preview.nextCost !== null
          ? Math.max(0, preview.nextCost - coins)
          : 0;
      if (shortfall > 0) {
        setText(rowRef.shortfallEl, `Need ${shortfall} more coins`);
        rowRef.shortfallEl.hidden = false;
      } else {
        setText(rowRef.shortfallEl, '');
        rowRef.shortfallEl.hidden = true;
      }
    }
  }
}

export default GarageUI;
