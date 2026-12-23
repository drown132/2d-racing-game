// UI shell manager: screen registry, base-screen switching, overlay stack, confirm dialog,
// toast queue, focus/inert handling and formatting helpers (contracts/ui-contract.md).

import config from '../config/index.js';
import { h } from './dom.js';

export function formatTime(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return '—';
  const total = Math.max(0, Math.round(Number(ms)));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const millis = total % 1000;
  return `${minutes}:${String(seconds).padStart(2, '0')}.${String(millis).padStart(3, '0')}`;
}

export function formatLap(ms) {
  return formatTime(ms);
}

export function formatHudTime(ms) {
  if (ms === null || ms === undefined || !Number.isFinite(Number(ms))) return '00:00.00';
  const total = Math.max(0, Math.floor(Number(ms)));
  const minutes = Math.floor(total / 60000);
  const seconds = Math.floor((total % 60000) / 1000);
  const cs = Math.floor((total % 1000) / 10);
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function ordinal(n) {
  const num = Math.trunc(Number(n));
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  const mod100 = abs % 100;
  if (mod100 >= 11 && mod100 <= 13) return `${num}th`;
  switch (abs % 10) {
    case 1:
      return `${num}st`;
    case 2:
      return `${num}nd`;
    case 3:
      return `${num}rd`;
    default:
      return `${num}th`;
  }
}

const FOCUSABLE_SELECTOR =
  'button:not([disabled]):not([hidden]), input:not([disabled]):not([hidden]), select:not([disabled]):not([hidden]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';

const REFRESH_EVENTS = [
  'coins:changed',
  'xp:changed',
  'vehicle:selected',
  'vehicle:purchased',
  'vehicle:repaired',
  'upgrade:purchased',
  'championship:updated',
  'save:reset',
];

export class UIManager {
  constructor({ root, eventBus = null, config: cfg = config } = {}) {
    this.root = root || null;
    this.eventBus = eventBus;
    this.config = cfg;
    this.screens = new Map();
    this.overlays = new Map();
    this.activeState = null;
    this.activeEntry = null;
    this.overlayStack = [];
    this._overlayOpener = null;
    this.confirmState = null;
    this._toastTimers = new Set();
    this._engine = null;
    this._unsubscribers = [];

    if (this.root) {
      this.screensRoot = h('div', { class: 'ui-screens' });
      this.overlayRoot = h('div', { class: 'ui-overlays' });
      this.dialogRoot = h('div', { class: 'ui-dialogs' });
      this.toastsRoot = h('div', {
        class: 'ui-toasts',
        testId: 'toasts',
        role: 'status',
        'aria-live': 'polite',
      });
      this.root.appendChild(this.screensRoot);
      this.root.appendChild(this.overlayRoot);
      this.root.appendChild(this.dialogRoot);
      this.root.appendChild(this.toastsRoot);
    }

    if (this.eventBus) this._wireEvents();
  }

  setEngine(engine) {
    this._engine = engine;
  }

  getContext() {
    const self = this;
    return {
      engine: this._engine,
      eventBus: this.eventBus,
      config: this.config,
      formatTime,
      formatLap,
      formatHudTime,
      ordinal,
      ui: self,
    };
  }

  _wireEvents() {
    for (const eventName of REFRESH_EVENTS) {
      this._unsubscribers.push(this.eventBus.on(eventName, () => this.refreshVisible()));
    }
    this._unsubscribers.push(
      this.eventBus.on('levelup', (payload) => {
        if (!payload) return;
        const parts = [`Level ${payload.level} reached! +${payload.coinReward ?? 0} coins`];
        if (payload.unlockedTracks && payload.unlockedTracks.length > 0) {
          const names = payload.unlockedTracks.map((id) => this._trackName(id));
          parts.push(`Track unlocked: ${names.join(', ')}`);
        }
        if (payload.unlockedVehicles && payload.unlockedVehicles.length > 0) {
          const names = payload.unlockedVehicles.map((id) => this.config.vehicles[id]?.name || id);
          parts.push(`Vehicle unlocked: ${names.join(', ')}`);
        }
        this.toast(parts.join(' · '), 'levelup');
      }),
    );
    this._unsubscribers.push(
      this.eventBus.on('save:failed', () => {
        this.toast('Could not save progress — the game will keep running in memory.', 'error');
      }),
    );
  }

  _trackName(trackId) {
    const defs = this.config?.tracks;
    if (defs && defs[trackId]?.name) return defs[trackId].name;
    const names = {
      'industrial-circuit': 'Industrial Circuit',
      'city-circuit': 'City Circuit',
      'desert-speedway': 'Desert Speedway',
      'night-circuit': 'Night Circuit',
      'technical-raceway': 'Technical Raceway',
    };
    return names[trackId] || trackId;
  }

  registerScreen(state, screen) {
    this.screens.set(state, { state, instance: screen, root: null });
  }

  registerOverlay(view, screen) {
    this.overlays.set(view, { view, instance: screen, root: null });
  }

  hasScreen(state) {
    return this.screens.has(state);
  }

  hasRegisteredOverlay(view) {
    return this.overlays.has(view);
  }

  _ensureMounted(entry) {
    if (entry.root) return entry.root;
    const rootEl = entry.instance.mount(this.getContext());
    entry.root = rootEl || entry.instance.root || null;
    if (!entry.root) throw new Error('Screen mount() must return a root element');
    return entry.root;
  }

  getActiveState() {
    return this.activeState;
  }

  getActiveScreen() {
    return this.activeEntry ? this.activeEntry.instance : null;
  }

  showScreen(state, payload = {}) {
    if (this.overlayStack.length > 0) this._closeAllOverlays({ restoreFocus: false, silent: true });
    if (this.confirmState) this._finishConfirm(false);

    if (this.activeEntry) {
      const prev = this.activeEntry;
      try {
        prev.instance.onHide?.();
      } catch (error) {
        console.error('[UIManager] onHide failed', error);
      }
      if (prev.root) {
        prev.root.hidden = true;
        prev.root.classList.remove('screen-active');
        prev.root.removeAttribute('inert');
        prev.root.removeAttribute('aria-hidden');
      }
      this.activeEntry = null;
    }

    this.activeState = state || null;
    const entry = state ? this.screens.get(state) : null;
    if (!entry) return;
    if (typeof document === 'undefined') {
      this.activeEntry = entry;
      return;
    }

    const rootEl = this._ensureMounted(entry);
    if (rootEl.parentElement !== this.screensRoot) this.screensRoot.appendChild(rootEl);
    rootEl.hidden = false;
    rootEl.classList.add('screen-active');
    rootEl.removeAttribute('inert');
    rootEl.removeAttribute('aria-hidden');
    this.activeEntry = entry;

    try {
      entry.instance.onShow(payload || {});
    } catch (error) {
      console.error('[UIManager] onShow failed', error);
    }

    if (state === 'COUNTDOWN' || state === 'RACING') {
      this._blurActive();
    } else {
      const target = rootEl.querySelector('[data-autofocus]');
      if (target && typeof target.focus === 'function') {
        try {
          target.focus({ preventScroll: true });
        } catch {
          /* ignore */
        }
      }
    }
  }

  _blurActive() {
    if (typeof document === 'undefined') return;
    const active = document.activeElement;
    if (active && active !== document.body && typeof active.blur === 'function') {
      active.blur();
    }
  }

  refreshActive() {
    if (!this.activeEntry) return;
    try {
      this.activeEntry.instance.refresh?.();
    } catch (error) {
      console.error('[UIManager] refresh failed', error);
    }
  }

  refreshVisible() {
    this.refreshActive();
    for (const entry of this.overlayStack) {
      try {
        entry.instance.refresh?.();
      } catch (error) {
        console.error('[UIManager] overlay refresh failed', error);
      }
    }
  }

  // ---- Overlays ----

  getOverlayStack() {
    return this.overlayStack.map((entry) => entry.view);
  }

  hasOverlay(view) {
    if (view === undefined) return this.overlayStack.length > 0;
    return this.overlayStack.some((entry) => entry.view === view);
  }

  openOverlay(view, props = {}) {
    const entryDef = this.overlays.get(view);
    if (!entryDef) throw new Error(`Unknown overlay view: ${view}`);
    if (this.overlayStack.length > 0) this._closeAllOverlays({ restoreFocus: false, silent: true });
    if (!this._overlayOpener && typeof document !== 'undefined') {
      this._overlayOpener = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    }
    const rootEl = this._ensureMounted(entryDef);
    const wrapper = h('div', { class: 'overlay-scrim', dataset: { overlay: view } }, rootEl);
    rootEl.hidden = false;
    rootEl.removeAttribute('inert');
    if (this.overlayRoot) this.overlayRoot.appendChild(wrapper);
    const entry = { view, props, instance: entryDef.instance, root: rootEl, wrapper };
    this.overlayStack.push(entry);
    this._applyInert();
    try {
      entryDef.instance.onShow(props || {});
    } catch (error) {
      console.error('[UIManager] overlay onShow failed', error);
    }
    this._focusFirst(rootEl);
    this._emitOverlayChanged();
    return entry;
  }

  closeOverlay() {
    if (this.overlayStack.length === 0) return null;
    const entry = this.overlayStack.pop();
    try {
      entry.instance.onHide?.();
    } catch (error) {
      console.error('[UIManager] overlay onHide failed', error);
    }
    if (entry.root) entry.root.hidden = true;
    if (entry.wrapper && entry.wrapper.parentElement) entry.wrapper.parentElement.removeChild(entry.wrapper);
    this._applyInert();
    if (this.overlayStack.length === 0) {
      const opener = this._overlayOpener;
      this._overlayOpener = null;
      if (opener && opener.isConnected !== false && typeof opener.focus === 'function') {
        try {
          opener.focus({ preventScroll: true });
        } catch {
          /* ignore */
        }
      }
    } else {
      this._focusFirst(this.overlayStack[this.overlayStack.length - 1].root);
    }
    this._emitOverlayChanged();
    return entry.view;
  }

  closeAllOverlays() {
    this._closeAllOverlays({ restoreFocus: false, silent: false });
  }

  _closeAllOverlays({ restoreFocus = false, silent = false } = {}) {
    while (this.overlayStack.length > 0) {
      const entry = this.overlayStack.pop();
      try {
        entry.instance.onHide?.();
      } catch {
        /* ignore */
      }
      if (entry.root) entry.root.hidden = true;
      if (entry.wrapper && entry.wrapper.parentElement) entry.wrapper.parentElement.removeChild(entry.wrapper);
    }
    const opener = this._overlayOpener;
    this._overlayOpener = null;
    this._applyInert();
    if (restoreFocus && opener && opener.isConnected !== false && typeof opener.focus === 'function') {
      try {
        opener.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
    if (!silent) this._emitOverlayChanged();
  }

  _emitOverlayChanged() {
    this.eventBus?.emit('overlay:changed', { stack: this.getOverlayStack() });
  }

  _applyInert() {
    const lockBase = this.overlayStack.length > 0 || !!this.confirmState;
    const baseRoot = this.activeEntry ? this.activeEntry.root : null;
    if (baseRoot) {
      if (lockBase) {
        baseRoot.setAttribute('inert', '');
        baseRoot.setAttribute('aria-hidden', 'true');
      } else {
        baseRoot.removeAttribute('inert');
        baseRoot.removeAttribute('aria-hidden');
      }
    }
    for (const entry of this.overlayStack) {
      if (entry.root) {
        if (this.confirmState) entry.root.setAttribute('inert', '');
        else entry.root.removeAttribute('inert');
      }
    }
  }

  _focusFirst(container) {
    if (!container || typeof container.querySelector !== 'function') return;
    const preferred = container.querySelector('[data-autofocus]');
    const target = preferred || container.querySelector(FOCUSABLE_SELECTOR);
    if (target && typeof target.focus === 'function') {
      try {
        target.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
  }

  // ---- Confirm dialog ----

  confirm(options = {}) {
    if (this.confirmState) this._finishConfirm(false);
    return new Promise((resolve) => {
      const opts = {
        title: options.title || 'Confirm',
        message: options.message || '',
        confirmLabel: options.confirmLabel || 'Confirm',
        cancelLabel: options.cancelLabel || 'Cancel',
        onConfirm: options.onConfirm || null,
        onCancel: options.onCancel || null,
      };
      const opener = typeof document !== 'undefined' ? document.activeElement : null;
      const cancelBtn = h('button', {
        type: 'button',
        class: 'btn btn-ghost',
        testId: 'confirm-cancel',
        onClick: () => this._finishConfirm(false),
      }, opts.cancelLabel);
      const okBtn = h('button', {
        type: 'button',
        class: 'btn btn-danger',
        testId: 'confirm-ok',
        onClick: () => this._finishConfirm(true),
      }, opts.confirmLabel);
      const dialog = h(
        'div',
        {
          class: 'confirm-dialog',
          testId: 'confirm-dialog',
          role: 'alertdialog',
          'aria-modal': 'true',
          'aria-labelledby': 'confirm-title-text',
          'aria-describedby': 'confirm-message-text',
        },
        h('h2', { class: 'confirm-title', id: 'confirm-title-text', testId: 'confirm-title' }, opts.title),
        h('p', { class: 'confirm-message', id: 'confirm-message-text', testId: 'confirm-message' }, opts.message),
        h('div', { class: 'confirm-actions' }, cancelBtn, okBtn),
      );
      const onKeyDown = (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          event.stopPropagation();
          this._finishConfirm(false);
          return;
        }
        if (event.key === 'Tab') {
          const focusables = Array.from(dialog.querySelectorAll(FOCUSABLE_SELECTOR));
          if (focusables.length === 0) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (event.shiftKey) {
            if (document.activeElement === first || !dialog.contains(document.activeElement)) {
              event.preventDefault();
              last.focus();
            }
          } else if (document.activeElement === last || !dialog.contains(document.activeElement)) {
            event.preventDefault();
            first.focus();
          }
        }
      };
      dialog.addEventListener('keydown', onKeyDown);
      const backdrop = h('div', { class: 'confirm-backdrop' }, dialog);
      this.confirmState = { options: opts, resolve, opener, backdrop, dialog };
      if (this.dialogRoot) this.dialogRoot.appendChild(backdrop);
      this._applyInert();
      try {
        cancelBtn.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    });
  }

  hasConfirm() {
    return !!this.confirmState;
  }

  cancelConfirm() {
    if (!this.confirmState) return false;
    this._finishConfirm(false);
    return true;
  }

  _finishConfirm(result) {
    const state = this.confirmState;
    if (!state) return;
    this.confirmState = null;
    if (state.backdrop && state.backdrop.parentElement) {
      state.backdrop.parentElement.removeChild(state.backdrop);
    }
    this._applyInert();
    if (state.opener && state.opener.isConnected !== false && typeof state.opener.focus === 'function') {
      try {
        state.opener.focus({ preventScroll: true });
      } catch {
        /* ignore */
      }
    }
    state.resolve(result);
    if (result) state.options.onConfirm?.();
    else state.options.onCancel?.();
  }

  // ---- Escape precedence for overlays/confirm ----
  handleEscape() {
    if (this.confirmState) {
      this._finishConfirm(false);
      return true;
    }
    if (this.overlayStack.length > 0) {
      this.closeOverlay();
      return true;
    }
    return false;
  }

  // ---- Toasts ----
  toast(message, kind = 'info', duration = 4000) {
    if (!this.toastsRoot) return null;
    // Keep at most 5 toasts visible.
    while (this.toastsRoot.children.length >= 5) {
      this.toastsRoot.removeChild(this.toastsRoot.firstChild);
    }
    const el = h('div', { class: `toast toast-${kind}`, testId: 'toast', dataset: { kind } }, String(message));
    this.toastsRoot.appendChild(el);
    const timer = setTimeout(() => {
      this._toastTimers.delete(timer);
      if (el.parentElement) el.parentElement.removeChild(el);
    }, Math.max(100, duration));
    this._toastTimers.add(timer);
    return el;
  }

  dispose() {
    for (const unsub of this._unsubscribers) {
      try {
        unsub();
      } catch {
        /* ignore */
      }
    }
    this._unsubscribers = [];
    for (const timer of this._toastTimers) clearTimeout(timer);
    this._toastTimers.clear();
    if (this.confirmState) this._finishConfirm(false);
  }
}

export default UIManager;
