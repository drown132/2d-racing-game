// XP thresholds and level-derived unlocks (contracts/config-contract.md §7).

export const progression = {
  levelBaseXp: 100,
  levelStepXp: 50,
  trackUnlocks: {
    'industrial-circuit': 1,
    'city-circuit': 2,
    'desert-speedway': 4,
    'night-circuit': 6,
    'technical-raceway': 8,
  },
  vehicleUnlocks: {
    titan: 3,
  },
};
