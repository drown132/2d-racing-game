// Six independent upgrade categories (contracts/config-contract.md §5).
// `nitro` raises only nitro energy capacity; `boost` raises only boost power.

export const upgrades = {
  order: ['engine', 'tires', 'handling', 'brakes', 'nitro', 'boost'],
  maxLevel: 4,
  categories: {
    engine: {
      id: 'engine',
      label: 'Engine',
      maxLevel: 4,
      costs: [120, 220, 360, 540],
      effect: { maxSpeed: 0.04, acceleration: 0.07 },
      effectLabel: '+4% top speed, +7% acceleration',
    },
    tires: {
      id: 'tires',
      label: 'Tires',
      maxLevel: 4,
      costs: [100, 180, 300, 450],
      effect: { grip: 0.06 },
      effectLabel: '+6% lateral grip',
    },
    handling: {
      id: 'handling',
      label: 'Handling',
      maxLevel: 4,
      costs: [100, 180, 300, 450],
      effect: { turnRate: 0.06 },
      effectLabel: '+6% steering rate',
    },
    brakes: {
      id: 'brakes',
      label: 'Brakes',
      maxLevel: 4,
      costs: [90, 160, 260, 400],
      effect: { braking: 0.08 },
      effectLabel: '+8% braking',
    },
    nitro: {
      id: 'nitro',
      label: 'Nitro',
      maxLevel: 4,
      costs: [100, 180, 300, 450],
      effect: { nitroCapacity: 0.15 },
      effectLabel: '+15% nitro capacity',
    },
    boost: {
      id: 'boost',
      label: 'Boost Capacity',
      maxLevel: 4,
      costs: [110, 200, 320, 480],
      effect: { nitroPower: 0.05 },
      effectLabel: '+5% boost power',
    },
  },
  statConstants: {
    maxSpeedPerEngineLevel: 0.04,
    accelerationPerEngineLevel: 0.07,
    gripPerTiresLevel: 0.06,
    turnRatePerHandlingLevel: 0.06,
    brakingPerBrakesLevel: 0.08,
    nitroCapacityPerNitroLevel: 0.15,
    boostPowerPerBoostLevel: 0.05,
  },
  displayLimits: {
    topSpeed: 450,
    acceleration: 320,
    handling: 130,
    braking: 700,
    nitro: 160,
    boostPowerSpan: 0.2,
  },
};
