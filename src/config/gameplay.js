// Centralized gameplay constants (contracts/config-contract.md §3).
// Pure data only: imports no game modules.

export const gameplay = {
  world: { width: 1600, height: 1000 },
  fixedStep: 1 / 120,
  maxFrameDelta: 0.05,
  maxStepsPerFrame: 6,
  maxDevicePixelRatio: 2,
  car: {
    length: 46,
    width: 26,
    collisionRadius: 15,
  },
  race: {
    laps: 5,
    aiCount: 5,
  },
  timeTrial: {
    laps: 3,
  },
  countdown: {
    stepSeconds: 1.0,
    goDisplaySeconds: 0.8,
  },
  physics: {
    reverseSpeedFactor: 0.42,
    reverseAccelFactor: 0.65,
    rollingResistance: 55,
    turnRateBase: 2.4,
    turnSpeedRef: 160,
    highSpeedTurnFalloff: 0.35,
    gripBase: 9.0,
    steerInputResponse: 14,
    wallRestitution: 0.35,
    carRestitution: 0.4,
    wallTangentRetention: 0.9,
    obstacleTangentRetention: 0.85,
    minImpactSpeed: 0.5,
    startArcOffset: 42,
    gridSpacing: 30,
    gridLateralRatio: 0.22,
  },
  nitro: {
    drainRate: 28,
    rechargeRate: 10,
    rechargeDelay: 0.75,
    boostAccelMultiplier: 1.9,
    boostMaxSpeedMultiplier: 1.18,
    upgradeCapacityPerLevel: 0.15,
  },
  boost: {
    upgradePowerPerLevel: 0.05,
  },
  damage: {
    max: 100,
    minPerEvent: 1,
    thresholdSpeed: 60,
    scale: 0.14,
    maxPerEvent: 25,
    cooldown: 0.35,
    penalties: {
      maxSpeed: 0.12,
      acceleration: 0.1,
      handling: 0.12,
    },
    states: {
      clean: { min: 0, max: 24 },
      minor: { min: 25, max: 49 },
      heavy: { min: 50, max: 74 },
      critical: { min: 75, max: 100 },
    },
    repairCostPerPoint: 2,
  },
  effects: {
    maxParticles: 150,
    nitroParticleRate: 60,
    collisionParticleCount: 10,
  },
};
