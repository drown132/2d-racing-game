// Reward tables, difficulty multipliers, rivals, and the Nova Championship
// (contracts/config-contract.md §6 & §8.2–8.3).

export const economy = {
  trackOrder: [
    'industrial-circuit',
    'city-circuit',
    'desert-speedway',
    'night-circuit',
    'technical-raceway',
  ],
  startingCoins: 0,
  difficultyMultipliers: {
    easy: { coins: 0.8, xp: 0.8 },
    normal: { coins: 1.0, xp: 1.0 },
    hard: { coins: 1.3, xp: 1.25 },
  },
  raceRewards: {
    completion: 30,
    perLap: 8,
    win: 60,
    winXpBonus: 15,
    xpBase: 25,
    xpPosition: [60, 45, 35, 25, 20, 15],
  },
  timeTrialRewards: {
    firstCoins: 50,
    firstXp: 35,
    completionXp: 15,
    bestLapCoins: 25,
    bestLapXp: 10,
  },
  levelUpReward: 50,
  repair: {
    costPerPoint: 2,
  },
  championship: {
    id: 'nova-championship',
    name: 'Nova Championship',
    events: ['industrial-circuit', 'city-circuit', 'desert-speedway'],
    laps: 5,
    defaultDifficulty: 'normal',
    points: [10, 8, 6, 5, 4, 3],
    coinRewards: [500, 300, 200, 120, 80, 60],
    xpRewards: [150, 100, 75, 50, 40, 30],
  },
  rivals: [
    { id: 'rival-voss', name: 'Kira Voss', vehicleId: 'vortex' },
    { id: 'rival-reyes', name: 'Marco Reyes', vehicleId: 'starter-gt' },
    { id: 'rival-park', name: 'Jin Park', vehicleId: 'drifter' },
    { id: 'rival-stone', name: 'Ava Stone', vehicleId: 'titan' },
    { id: 'rival-turner', name: 'Dex Turner', vehicleId: 'phantom' },
  ],
  transaction: {
    maxEntries: 200,
  },
};
