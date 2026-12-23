import { EventBus } from '../../src/core/EventBus.js';
import { SaveManager, SAVE_KEY } from '../../src/systems/SaveManager.js';
import { EconomyManager } from '../../src/systems/EconomyManager.js';
import { GarageManager } from '../../src/systems/GarageManager.js';
import { ProgressionManager } from '../../src/systems/ProgressionManager.js';
import { UpgradeManager } from '../../src/systems/UpgradeManager.js';
import config from '../../src/config/index.js';

export class MemoryStorage {
  constructor(initial = {}) {
    this.data = new Map(Object.entries(initial));
    this.failReads = false;
    this.failWrites = false;
    this.setCalls = 0;
  }

  getItem(key) {
    if (this.failReads) throw new Error('read blocked');
    return this.data.has(key) ? this.data.get(key) : null;
  }

  setItem(key, value) {
    if (this.failWrites) throw new Error('quota exceeded');
    this.setCalls += 1;
    this.data.set(key, String(value));
  }

  removeItem(key) {
    this.data.delete(key);
  }
}

export function createTestContext({ storage = new MemoryStorage(), startTime = 1_700_000_000_000, cfg = config } = {}) {
  let now = startTime;
  const clock = () => now;
  const setNow = (value) => {
    now = value;
  };
  const eventBus = new EventBus();
  const events = [];
  const originalEmit = eventBus.emit.bind(eventBus);
  eventBus.emit = (event, payload) => {
    events.push({ event, payload });
    originalEmit(event, payload);
  };
  const saveManager = new SaveManager({ storage, clock, config: cfg, eventBus });
  saveManager.load();
  const economyManager = new EconomyManager({ saveManager, config: cfg, eventBus, clock });
  const garageManager = new GarageManager({ saveManager, economyManager, eventBus, config: cfg });
  const progressionManager = new ProgressionManager({
    saveManager,
    eventBus,
    garageManager,
    economyManager,
    config: cfg,
  });
  const upgradeManager = new UpgradeManager({
    saveManager,
    garageManager,
    economyManager,
    eventBus,
    config: cfg,
  });
  return {
    cfg,
    storage,
    clock,
    setNow,
    eventBus,
    events,
    saveManager,
    economyManager,
    garageManager,
    progressionManager,
    upgradeManager,
  };
}

export { SAVE_KEY };
