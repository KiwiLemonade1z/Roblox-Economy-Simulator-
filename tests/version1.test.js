import assert from "node:assert/strict";
import test from "node:test";
import { compileModel } from "../src/engine/economy.js";
import { randomGenerator } from "../src/engine/random.js";
import { runTrial } from "../src/engine/trial.js";
import { loadScenario } from "../src/model/schema.js";
import { defaultConfig } from "./fixtures/v1-defaults.js";
import { simulate as simulateV1 } from "./fixtures/v1-engine.js";
import { near, readExample } from "./helpers.js";

/** Play a v1 scenario with both engines, using the same random numbers. */
function compare(config, seed) {
  const old = simulateV1({ ...config, trials: 1, seed });
  const now = runTrial(compileModel(loadScenario(config).scenario), seed);
  old.business.forEach((b, i) => assert.equal(now.milestones[i]?.elapsed ?? null, b.median, b.name));
  assert.equal(now.rebirthTimes[0]?.elapsed ?? null, old.firstRebirth.median);
  assert.equal(now.rebirths, old.finalRebirths.median);
  near(now.cash, old.finalCash.median, 1e-7);
}

test("the v1 example is unchanged and plays out as it did in v1", () => {
  assert.deepEqual(readExample("tycoon"), defaultConfig);
  for (const seed of [1, 42, 43, 999]) compare(defaultConfig, seed);
});

test("200 random v1 scenarios play out as they did in v1", () => {
  const random = randomGenerator(77);
  const between = (a, b) => a + (b - a) * random();
  for (let i = 0; i < 200; i++) {
    let cost = 0;
    let rebirths = 0;
    const config = {
      name: `Old ${i}`,
      durationHours: between(0.5, 6),
      stepSeconds: 1 + Math.floor(between(4, 40)),
      trials: 3,
      seed: i,
      variability: random() < 0.5 ? 0 : random(),
      playerVariation: random() < 0.5 ? 0 : random(),
      activeFraction: random(),
      offlineEfficiency: random(),
      paidMultiplier: between(1, 3),
      startingCash: between(0, 300),
      rebirth: { baseCost: between(100, 3000), costGrowth: between(1.3, 4), bonus: between(0, 1), diminishing: between(0, 0.5), keepFraction: between(0, 0.3), keepCap: between(0, 0.3) },
      businesses: Array.from({ length: 1 + Math.floor(between(0, 6)) }, (_, k) => {
        if (k) {
          cost += between(100, 3000) * 4 ** k;
          rebirths += Math.floor(between(0, 4));
        }
        return { name: k % 2 ? "Same name" : `Business ${k}`, cost, rebirths, income: between(0.5, 4) * 5 ** k };
      }),
      upgrades: Array.from({ length: Math.floor(between(0, 5)) }, (_, k) => ({ name: `Upgrade ${k}`, baseCost: between(50, 3000), costGrowth: between(1, 3), multiplier: between(1, 2), maxLevel: Math.floor(between(0, 15)) })),
    };
    compare(config, i + 1);
  }
});

test("migration reports itself and gives repeated names their own ids", () => {
  const { scenario, migrated } = loadScenario({ ...defaultConfig, businesses: [defaultConfig.businesses[0], { ...defaultConfig.businesses[1], name: "Workshop" }] });
  assert.equal(migrated, true);
  assert.deepEqual(scenario.businesses.map((b) => b.id), ["workshop", "workshop-2"]);
  assert.equal(loadScenario(scenario).migrated, false);
});
