export const defaultConfig = {
  name: "Example tycoon",
  durationHours: 20,
  stepSeconds: 10,
  trials: 50,
  seed: 42,
  variability: 0.1,
  playerVariation: 0.15,
  activeFraction: 1,
  offlineEfficiency: 0.4,
  paidMultiplier: 1,
  startingCash: 100,
  rebirth: { baseCost: 1200, costGrowth: 2.9, bonus: 0.35, diminishing: 0.072, keepFraction: 0.05, keepCap: 0.10 },
  businesses: [
    { name: "Workshop", cost: 0, rebirths: 0, income: 1.5, targetHours: 0 },
    { name: "Studio", cost: 8000, rebirths: 6, income: 8, targetHours: 1.5 },
    { name: "Factory", cost: 180000, rebirths: 11, income: 90, targetHours: 2 },
    { name: "Distribution", cost: 2500000, rebirths: 17, income: 750, targetHours: 6 },
    { name: "Enterprise", cost: 30000000, rebirths: 20, income: 6000, targetHours: 14 }
  ],
  upgrades: [
    { name: "Equipment", baseCost: 200, costGrowth: 1.8, multiplier: 1.20, maxLevel: 12 },
    { name: "Employees", baseCost: 350, costGrowth: 1.9, multiplier: 1.25, maxLevel: 12 },
    { name: "Skill tree", baseCost: 600, costGrowth: 2.1, multiplier: 1.30, maxLevel: 8 }
  ]
};
