// Settings overlay (contracts/ui-contract.md §15).
// Audio controls apply immediately to AudioManager and persist through
// SaveManager; Reset Progress uses the shared confirm dialog.

import { h } from './dom.js';

const VOLUME_CONTROLS = [
  { key: 'masterVolume', testId: 'master', label: 'Master Volume' },
  { key: 'musicVolume', testId: 'music', label: 'Music Volume' },
  { key: 'sfxVolume', testId: 'sfx', label: 'Sound Effects Volume' },
];

const RESET_CONFIRM = {
  title: 'Reset Progress?',
  message:
    'This will permanently erase all coins, XP, levels, vehicles, upgrades, records, championship progress and settings, returning to a fresh profile. This cannot be undone.',
  confirmLabel: 'Reset Progress',
  cancelLabel: 'Cancel',
};

function clampPercent(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export class SettingsMenu {
  constructor() {
    this.root = null;
    this.ctx = null;
    this.refs = { sliders: new Map(), toggles: {} };
  }

  mount(ctx) {
    this.ctx = ctx;
    const engine = ctx.engine;

    const sliders = new Map();
    const volumeRows = VOLUME_CONTROLS.map(({ key, testId, label }) => {
      const inputId = `settings-${testId}-volume`;
      const valueId = `settings-${testId}-value`;
      const valueEl = h(
        'span',
        {
          class: 'settings-value',
          id: valueId,
          testId: valueId,
          dataset: { value: '0' },
        },
        '0%',
      );
      const input = h('input', {
        type: 'range',
        class: 'settings-slider',
        id: inputId,
        min: '0',
        max: '100',
        step: '1',
        value: '0',
        testId: inputId,
        'aria-valuetext': '0%',
      });
      const handleChange = () => {
        const percent = clampPercent(input.value);
        valueEl.textContent = `${percent}%`;
        valueEl.dataset.value = String(percent);
        input.setAttribute('aria-valuetext', `${percent}%`);
        this._updateSetting(key, percent / 100);
      };
      input.addEventListener('input', handleChange);
      input.addEventListener('change', handleChange);
      sliders.set(key, { input, valueEl });
      return h(
        'div',
        { class: 'settings-row' },
        h(
          'div',
          { class: 'settings-row-head' },
          h('label', { class: 'settings-label', for: inputId }, label),
          valueEl,
        ),
        input,
      );
    });

    const toggles = {};
    const makeToggle = (key, testId, label) => {
      const input = h('input', {
        type: 'checkbox',
        class: 'settings-checkbox',
        id: testId,
        testId,
      });
      input.addEventListener('change', () => this._updateSetting(key, !!input.checked));
      toggles[key] = input;
      return h(
        'label',
        { class: 'settings-toggle', for: testId },
        input,
        h('span', { class: 'settings-toggle-label' }, label),
      );
    };

    const backBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-ghost',
        testId: 'settings-back',
        'data-autofocus': '',
        onClick: () => engine.closeOverlay(),
      },
      'Back',
    );

    const resetBtn = h(
      'button',
      {
        type: 'button',
        class: 'btn btn-danger',
        testId: 'settings-reset',
        onClick: () => this._requestReset(),
      },
      'Reset Progress',
    );

    this.refs = { sliders, toggles, backBtn, resetBtn };

    this.root = h(
      'section',
      {
        class: 'screen screen-settings',
        testId: 'screen-settings',
        'aria-label': 'Settings',
        dataset: { mode: 'overlay' },
      },
      h(
        'div',
        { class: 'screen-inner settings-inner' },
        h(
          'header',
          { class: 'top-bar' },
          backBtn,
          h(
            'div',
            { class: 'top-bar-title' },
            h('p', { class: 'eyebrow' }, 'Audio & Preferences'),
            h('h1', { class: 'screen-title' }, 'Settings'),
          ),
          h('span', { class: 'settings-top-spacer', 'aria-hidden': 'true' }),
        ),
        h(
          'section',
          { class: 'card settings-card', 'aria-label': 'Audio Settings' },
          h('h2', { class: 'settings-section-title' }, 'Audio'),
          ...volumeRows,
          h(
            'div',
            { class: 'settings-toggles' },
            makeToggle('musicEnabled', 'settings-music-enabled', 'Music'),
            makeToggle('sfxEnabled', 'settings-sfx-enabled', 'Sound Effects'),
          ),
        ),
        h(
          'section',
          { class: 'card settings-card settings-reset-card', 'aria-label': 'Reset Progress' },
          h('h2', { class: 'settings-section-title' }, 'Progress'),
          h(
            'p',
            { class: 'settings-reset-note' },
            'Reset all coins, XP, vehicles, upgrades, records and championship progress to a fresh profile.',
          ),
          h('div', { class: 'settings-reset-actions' }, resetBtn),
        ),
      ),
    );

    this._syncFromSave();
    return this.root;
  }

  onShow() {
    this._syncFromSave();
  }

  onHide() {}

  refresh() {
    this._syncFromSave();
  }

  _settings() {
    return this.ctx?.engine?.saveManager?.getSave?.()?.settings || null;
  }

  _syncFromSave() {
    const settings = this._settings();
    if (!settings || !this.refs.sliders) return;
    for (const { key } of VOLUME_CONTROLS) {
      const ref = this.refs.sliders.get(key);
      if (!ref) continue;
      const percent = clampPercent((Number(settings[key]) || 0) * 100);
      ref.input.value = String(percent);
      ref.input.setAttribute('aria-valuetext', `${percent}%`);
      ref.valueEl.textContent = `${percent}%`;
      ref.valueEl.dataset.value = String(percent);
    }
    if (this.refs.toggles.musicEnabled) {
      this.refs.toggles.musicEnabled.checked = settings.musicEnabled !== false;
    }
    if (this.refs.toggles.sfxEnabled) {
      this.refs.toggles.sfxEnabled.checked = settings.sfxEnabled !== false;
    }
  }

  _updateSetting(key, value) {
    const engine = this.ctx?.engine;
    if (!engine) return;
    const save = engine.saveManager.getSave();
    if (!save?.settings) return;
    save.settings[key] = value;
    engine.audioManager?.applySettings?.(save.settings);
    engine.saveManager.save();
  }

  async _requestReset() {
    const engine = this.ctx?.engine;
    if (!engine) return;
    const confirmed = await engine.confirm(RESET_CONFIRM);
    if (confirmed) engine.resetProgress();
  }
}

export default SettingsMenu;
