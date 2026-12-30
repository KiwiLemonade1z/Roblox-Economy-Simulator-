import { readFileSync } from "node:fs";
import { compileModel } from "../src/engine/economy.js";
import { randomGenerator } from "../src/engine/random.js";
import { runTrial } from "../src/engine/trial.js";
import { loadScenario } from "../src/model/schema.js";

export const EXAMPLES = ["restaurant-empire", "rebirth-simulator", "idle-factory", "cash-crunch", "tycoon"];
export const readExample = (name) => JSON.parse(readFileSync(new URL(`../examples/${name}.json`, import.meta.url), "utf8"));

/** One business earning 10 per second for 100 seconds, with nothing to buy. */
export function basic(overrides = {}) {
  const { simulation, ...rest } = overrides;
  return {
    schemaVersion: 2,
    name: "Test",
    simulation: { durationHours: 100 / 3600, trials: 1, stepSeconds: 1, seed: 1, ...simulation },
    rebirth: { enabled: false },
    businesses: [{ id: "shop", name: "Shop", cost: 0, income: 10 }],
    ...rest,
  };
}

export const play = (scenario, seed = 1) => runTrial(compileModel(loadScenario(scenario).scenario), seed, { record: true });

export function near(actual, expected, tolerance = 1e-9) {
  const scale = Math.max(1, Math.abs(expected));
  if (!(Math.abs(actual - expected) <= tolerance * scale)) throw new Error(`Expected ${expected}, got ${actual}`);
}

/** A random but valid scenario that uses every mechanic. The same seed gives the same scenario. */
export function randomScenario(seed) {
  const random = randomGenerator(seed * 7919 + 13);
  const chance = (p) => random() < p;
  const between = (a, b) => a + (b - a) * random();
  const whole = (a, b) => Math.floor(between(a, b + 1));
  const pick = (list) => list[whole(0, list.length - 1)];
  const businesses = Array.from({ length: whole(1, 5) }, (_, i) => ({
    id: `b${i}`,
    name: `Business ${i}`,
    cost: i ? 200 * 6 ** i * between(0.5, 2) : 0,
    rebirths: i && chance(0.5) ? whole(0, i * 2) : 0,
    income: 1.5 * 4 ** i * between(0.3, 2),
    unitPrice: chance(0.8) ? 2 * 3 ** i * between(0.5, 2) : 0,
    demandPerSecond: chance(0.5) ? between(0.5, 6) : null,
    upkeepPerSecond: chance(0.5) ? 0.8 * 3 ** i * between(0, 3) : 0,
    minEarned: i && chance(0.2) ? 500 * 6 ** i * between(0.5, 3) : 0,
    ...(i > 1 && chance(0.4) ? { requiresBusinesses: chance(0.5) ? [] : [`b${whole(0, i - 1)}`] } : {}),
  }));
  const business = () => pick(businesses).id;
  const target = () => (chance(0.5) ? business() : null);
  const effect = () => {
    const type = pick(["income", "businessIncome", "production", "labour", "demand", "wages", "expenses", "businessCost", "upgradeCost", "investmentCost", "rebirthCost", "offlineEfficiency", "offlineCapHours"]);
    if (type.startsWith("offline")) return { type, value: type === "offlineCapHours" ? between(0, 6) : between(0, 0.6) };
    const value = ["wages", "expenses", "businessCost", "upgradeCost", "investmentCost", "rebirthCost"].includes(type) ? between(0.5, 1) : between(1, 1.8);
    return ["businessIncome", "production", "labour", "demand"].includes(type) ? { type, value, target: target() } : { type, value };
  };
  const skills = Array.from({ length: whole(0, 7) }, (_, i) => ({
    id: `s${i}`,
    name: `Skill ${i}`,
    cost: 0,
    currency: chance(0.7) ? "points" : "cash",
    minRebirths: chance(0.2) ? whole(0, 3) : 0,
    requires: i && chance(0.6) ? [...new Set([`s${whole(0, i - 1)}`, `s${whole(0, i - 1)}`])] : [],
    requiresMode: pick(["all", "any"]),
    excludes: i > 1 && chance(0.25) ? [`s${whole(0, i - 1)}`] : [],
    effects: Array.from({ length: whole(0, 2) }, effect),
  }));
  for (const skill of skills) skill.cost = skill.currency === "points" ? whole(1, 3) : 300 * between(0.5, 40);
  if (skills.length && businesses.length > 2 && chance(0.3)) businesses[2].requiresSkills = [pick(skills).id];
  const sessions = chance(0.5);
  // One scenario in five has costly staff who all rest at once, so bills go unpaid.
  const stressed = seed % 5 === 0;
  if (stressed) businesses[0].income = between(1, 4);
  const tired = () => ({ business: "b0", hireCost: between(20, 200), wagePerSecond: between(3, 7), incomePerSecond: between(14, 25), labour: 1, workSeconds: between(200, 600), restSeconds: between(300, 900), staggered: false });
  const result = {
    schemaVersion: 2,
    name: `Random ${seed}`,
    simulation: { durationHours: sessions ? between(20, 60) : between(1, 5), trials: 1, stepSeconds: pick([5, 10, 17, 30]), seed },
    player: {
      startingCash: between(0, 200),
      paidMultiplier: chance(0.2) ? between(1, 3) : 1,
      strategy: pick(["balanced", "balanced", "balanced", "rush", "spender"]),
      purchasesPerStep: whole(1, 4),
      activity: sessions
        ? { mode: "sessions", sessionsPerDay: pick([1, 2, 3.5, 6]), sessionMinutes: between(10, 90), offlineEfficiency: between(0, 0.8), offlineCapHours: between(0, 10), offlineExpenseRate: between(0, 1) }
        : { mode: "average", activeFraction: between(0.2, 1), offlineEfficiency: between(0, 1), offlineExpenseRate: between(0, 1) },
      skillPriority: skills.length && chance(0.3) ? [pick(skills).id] : [],
      ownedOffers: ["o0", "o1"].filter(() => chance(0.5)),
    },
    expenses: { overheadPerSecond: chance(0.5) ? between(0, 4) : 0, taxRate: chance(0.4) ? between(0, 0.4) : 0, onShortage: pick(["forgive", "strike", "layoff"]), strikeEfficiency: between(0, 1) },
    rebirth: {
      enabled: chance(0.8),
      cost: pick([
        { type: "exponential", base: between(300, 3000), growth: between(1.5, 3.5) },
        { type: "polynomial", base: between(300, 3000), power: between(1.5, 4) },
        { type: "linear", base: between(300, 3000), increment: between(500, 9000) },
        { type: "table", values: [500, 1800, 7000, 30000, 200000] },
        { type: "expression", expression: "800 * 2.1^n + max(0, n - 3) * 50" },
      ]),
      bonus: pick([
        { type: "diminishing", bonus: between(0.1, 0.6), diminishing: between(0, 0.3) },
        { type: "additive", bonus: between(0.1, 1) },
        { type: "compound", bonus: between(0.05, 0.4) },
        { type: "power", power: between(0.3, 1.5) },
        { type: "table", values: [1, 1.5, 2.2, 3, 3.5] },
        { type: "expression", expression: "1 + 0.4 * n^0.9" },
      ]),
      keepFraction: between(0, 0.2),
      keepCap: between(0, 0.3),
      maxRebirths: chance(0.2) ? whole(1, 6) : 1000,
      requiredBusiness: chance(0.2) ? business() : null,
      resets: { businesses: chance(0.3), upgrades: chance(0.3), employees: chance(0.3), equipment: chance(0.3), skills: chance(0.3) },
    },
    skillPoints: { starting: whole(0, 2), perRebirth: whole(0, 2), perBusiness: whole(0, 2) },
    businesses,
    upgrades: Array.from({ length: whole(0, 4) }, (_, i) => ({ id: `u${i}`, name: `Upgrade ${i}`, baseCost: between(50, 2000), costGrowth: between(1.2, 2.8), multiplier: between(1.05, 1.5), maxLevel: whole(1, 10), effect: pick(["income", "income", "production", "demand", "labour"]), target: target() })),
    employees: Array.from({ length: whole(0, 4) }, (_, i) => ({ id: `e${i}`, name: `Employee ${i}`, business: business(), hireCost: between(50, 3000), costGrowth: between(1, 1.6), maxCount: whole(1, 8), wagePerSecond: chance(0.15) ? between(3, 12) : between(0, 3), labour: between(0, 2), incomePerSecond: chance(0.5) ? between(0, 8) : 0, workSeconds: chance(0.7) ? between(50, 1500) : 0, restSeconds: between(0, 600), tiredEfficiency: between(0, 1), staggered: chance(0.5) })),
    equipment: Array.from({ length: whole(0, 4) }, (_, i) => ({ id: `m${i}`, name: `Machine ${i}`, business: business(), cost: between(80, 5000), costGrowth: between(1, 1.6), maxCount: whole(1, 8), unitsPerSecond: between(0.1, 3), labourNeeded: chance(0.3) ? 0 : between(0.2, 2), upkeepPerSecond: between(0, 0.8) })),
    skills,
    offers: [
      { id: "o0", name: "Pass", type: "gamepass", priceRobux: 100, startHours: between(0, 3), clock: pick(["playtime", "elapsed"]), effects: [{ type: "income", value: between(1.2, 2) }] },
      { id: "o1", name: "Boost", type: "boost", priceRobux: 20, quantity: whole(1, 3), durationMinutes: between(5, 60), startHours: between(0, 2), clock: pick(["playtime", "elapsed"]), effects: [effect(), effect()] },
    ],
  };
  if (stressed) {
    const template = { costGrowth: 1.1, maxCount: 6, tiredEfficiency: 0.8 };
    result.employees = Array.from({ length: 3 }, (_, i) => ({ ...template, id: `e${i}`, name: `Employee ${i}`, ...tired() }));
    result.player.strategy = pick(["balanced", "spender"]);
    result.player.activity = { mode: "average", activeFraction: 1, offlineEfficiency: 0.5 };
    Object.assign(result.rebirth, { keepFraction: 0, keepCap: 0 });
    result.expenses.onShortage = pick(["strike", "layoff"]);
    result.expenses.overheadPerSecond = businesses[0].income * between(0.3, 0.9);
  }
  return result;
}
