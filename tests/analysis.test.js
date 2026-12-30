import assert from "node:assert/strict";
import test from "node:test";
import { balance, roundTo, scaleCostFormula } from "../src/analysis/balance.js";
import { branchGroups, compareBranches, compareOffers } from "../src/analysis/compare.js";
import { findInsights } from "../src/analysis/insights.js";
import { simulate } from "../src/engine/simulate.js";
import { COST_FORMULAS, compileFormula } from "../src/model/formulas.js";
import { basic, near, readExample } from "./helpers.js";

const codes = (scenario) => findInsights(simulate(scenario)).map((f) => f.code);

test("a permanent double-income pass halves the time to a goal", () => {
  const scenario = basic({
    simulation: { durationHours: 1 },
    offers: [{ id: "double", name: "Double", type: "gamepass", priceRobux: 200, effects: [{ type: "income", value: 2 }] }],
  });
  scenario.businesses.push({ id: "goal", name: "Goal", cost: 10000, income: 0 });
  const { variants, baseline } = compareOffers(scenario);
  assert.equal(baseline.businesses[1].elapsed.median, 1000);
  assert.deepEqual(variants[0].milestones[1], { name: "Goal", before: 1000, after: 500, savedSeconds: 500 });
  assert.equal(variants[0].speedup, 2);
  assert.equal(variants[0].developerRobux, 140);
  near(variants[0].earnedRatio, 2);
  near(variants[0].hoursSavedPer100Robux, 500 / 3600 / 2);
});

test("each side of a branch is simulated", () => {
  const scenario = readExample("restaurant-empire");
  scenario.simulation.trials = 3;
  assert.deepEqual(branchGroups(simulate(scenario).scenario.skills), [["speed", "quality"]]);
  const { variants } = compareBranches(scenario);
  assert.deepEqual(variants.map((v) => v.id), ["speed", "quality"]);
  const owned = (variant, id) => variant.result.owned.skills.find((s) => s.id === id).share;
  assert.deepEqual([owned(variants[0], "speed"), owned(variants[0], "quality")], [1, 0]);
  assert.deepEqual([owned(variants[1], "speed"), owned(variants[1], "quality")], [0, 1]);
});

test("the balancer solves a goal with a known answer", () => {
  // 10 per second for one hour buys something that costs 36,000.
  const scenario = basic({ simulation: { durationHours: 2, stepSeconds: 5, trials: 5 } });
  scenario.businesses.push({ id: "goal", name: "Goal", cost: 500, income: 0, targetHours: 1 });
  const result = balance(scenario);
  assert.equal(result.met, 1);
  near(result.scenario.businesses[1].cost, 36000, 0.03);
  assert.deepEqual(result.changes.map((c) => c.path), ["businesses.1.cost"]);
  assert.equal(scenario.businesses[1].cost, 500);
});

test("the balancer meets every target in an unbalanced rebirth game", () => {
  const result = balance(readExample("rebirth-simulator"));
  assert.ok(result.improved);
  assert.equal(result.met, 5);
  // The saved scenario gives the promised result when simulated afresh.
  assert.ok(simulate(result.scenario).businesses.slice(1).every((b) => b.status === "on-target"));
});

test("the balancer respects locked levers and needs a target", () => {
  const scenario = readExample("rebirth-simulator");
  const result = balance(scenario, { levers: { businessCost: true, businessIncome: false, rebirthRequirement: false, rebirthCost: false }, passes: 1 });
  assert.ok(result.changes.every((c) => c.path.endsWith(".cost")));
  assert.throws(() => balance(basic()), /Set a target time/);
});

test("the balancer never returns something worse", () => {
  const scenario = basic({ simulation: { durationHours: 1, stepSeconds: 10 } });
  scenario.businesses.push({ id: "goal", name: "Goal", cost: 0, income: 0, targetHours: 0.5 });
  const result = balance(scenario, { levers: { businessIncome: false } });
  assert.equal(result.improved, false);
  assert.deepEqual(result.changes, []);
});

test("scaling a price formula multiplies every price", () => {
  for (const formula of [{ type: "exponential", base: 100, growth: 2 }, { type: "polynomial", base: 100, power: 2 }, { type: "linear", base: 100, increment: 20 }, { type: "table", values: [10, 20] }, { type: "expression", expression: "5 + n" }]) {
    const [before, after] = [formula, scaleCostFormula(formula, 3)].map((f) => compileFormula(f, COST_FORMULAS));
    for (const n of [0, 1, 4]) near(after(n), 3 * before(n));
  }
  assert.equal(roundTo(123456, 3), 123000);
});

test("findings point at the real problem", () => {
  const crunch = codes(readExample("cash-crunch"));
  for (const code of ["cash-shortage", "losing-money", "target-missed"]) assert.ok(crunch.includes(code), code);
  const restaurant = codes(readExample("restaurant-empire"));
  assert.ok(restaurant.includes("targets-met"));
  assert.ok(!restaurant.includes("cash-shortage"));
  assert.ok(codes(readExample("tycoon")).includes("blocked-rebirths"));
  assert.ok(codes(readExample("idle-factory")).includes("limited-demand"));
});
