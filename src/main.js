// Application bootstrap (contracts/module-contracts.md §3).
// Boots the GameEngine after DOM ready and exposes the gated E2E debug API
// only when the URL carries ?e2e=1.

import { GameEngine } from './core/GameEngine.js';

function isE2E() {
  try {
    return new URLSearchParams(window.location.search).get('e2e') === '1';
  } catch {
    return false;
  }
}

function boot() {
  const canvas = document.getElementById('game-canvas');
  const uiRoot = document.getElementById('ui-root');
  const engine = new GameEngine({ canvas, uiRoot });

  window.addEventListener('error', (event) => {
    console.error('[global error]', event.error || event.message);
  });
  window.addEventListener('unhandledrejection', (event) => {
    console.error('[unhandled rejection]', event.reason);
  });

  if (isE2E()) {
    window.__racingGame = engine.createDebugApi();
  }

  engine
    .init()
    .then(() => {
      engine.start();
    })
    .catch((error) => {
      console.error('[boot] Failed to initialise game', error);
    });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
