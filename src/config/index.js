// Aggregated, deep-frozen configuration with gated `?e2e=1` test overrides
// (contracts/config-contract.md §2).

import { gameplay as baseGameplay } from './gameplay.js';
import { vehicles as baseVehicles } from './vehicles.js';
import { upgrades as baseUpgrades } from './upgrades.js';
import { economy as baseEconomy } from './economy.js';
import { progression as baseProgression } from './progression.js';
import { ai as baseAi } from './ai.js';
import { settings as baseSettings } from './settings.js';

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function deepClone(value) {
  if (Array.isArray(value)) return value.map(deepClone);
  if (isPlainObject(value)) {
    const out = {};
    for (const key of Object.keys(value)) out[key] = deepClone(value[key]);
    return out;
  }
  return value;
}

function isFiniteNumberInRange(value, min, max) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function isIntegerInRange(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

function applyTestOverrides(cfg) {
  if (typeof window === 'undefined' || !window.location) return;
  let e2e = false;
  try {
    e2e = new URLSearchParams(window.location.search).get('e2e') === '1';
  } catch {
    e2e = false;
  }
  if (!e2e) return;
  const overrides = window.__RACE_TEST_OVERRIDES__;
  if (!isPlainObject(overrides)) return;

  const g = isPlainObject(overrides.gameplay) ? overrides.gameplay : null;
  if (g) {
    if (isPlainObject(g.race)) {
      if (isIntegerInRange(g.race.laps, 1, 5)) cfg.gameplay.race.laps = g.race.laps;
      if (isIntegerInRange(g.race.aiCount, 0, 5)) cfg.gameplay.race.aiCount = g.race.aiCount;
    }
    if (isPlainObject(g.timeTrial) && isIntegerInRange(g.timeTrial.laps, 1, 3)) {
      cfg.gameplay.timeTrial.laps = g.timeTrial.laps;
    }
    if (isPlainObject(g.countdown)) {
      if (isFiniteNumberInRange(g.countdown.stepSeconds, 0.05, 1.0)) {
        cfg.gameplay.countdown.stepSeconds = g.countdown.stepSeconds;
      }
      if (isFiniteNumberInRange(g.countdown.goDisplaySeconds, 0.05, 0.8)) {
        cfg.gameplay.countdown.goDisplaySeconds = g.countdown.goDisplaySeconds;
      }
    }
  }

  const e = isPlainObject(overrides.economy) ? overrides.economy : null;
  if (e && isPlainObject(e.championship)) {
    const events = e.championship.events;
    if (
      Array.isArray(events) &&
      events.length >= 1 &&
      events.length <= 3 &&
      events.every((id) => typeof id === 'string' && cfg.economy.trackOrder.includes(id))
    ) {
      cfg.economy.championship.events = events.slice();
    }
    if (isIntegerInRange(e.championship.laps, 1, 5)) {
      cfg.economy.championship.laps = e.championship.laps;
    }
  }
}

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

const aggregate = {
  gameplay: deepClone(baseGameplay),
  vehicles: deepClone(baseVehicles),
  upgrades: deepClone(baseUpgrades),
  economy: deepClone(baseEconomy),
  progression: deepClone(baseProgression),
  ai: deepClone(baseAi),
  settings: deepClone(baseSettings),
};

applyTestOverrides(aggregate);

export const config = deepFreeze(aggregate);
export const gameplay = config.gameplay;
export const vehicles = config.vehicles;
export const upgrades = config.upgrades;
export const economy = config.economy;
export const progression = config.progression;
export const ai = config.ai;
export const settings = config.settings;

export default config;
