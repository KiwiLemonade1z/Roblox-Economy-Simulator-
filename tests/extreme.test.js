import assert from "node:assert/strict";
import test from "node:test";
import { findInsights } from "../src/analysis/insights.js";
import { simulate } from "../src/engine/simulate.js";
import { markdownReport } from "../src/report/markdown.js";
import { basic, play } from "./helpers.js";

test("no income at all", () => {
  const scenario = basic();
  scenario.businesses[0].income = 0;
  scenario.businesses.push({ id: "next", name: "Next", cost: 10, income: 5 });
  const result = simulate(scenario);
  assert.equal(result.businesses[1].reached, 0);
  assert.equal(result.businesses[1].elapsed.median, null);
  assert.ok(markdownReport(result).includes("Not reached"));
});

test("the largest allowed lists", () => {
  const many = (make) => Array.from({ length: 100 }, (_, i) => make(i));
  const scenario = basic({
    simulation: { durationHours: 10, stepSeconds: 30, trials: 2 },
    player: { purchasesPerStep: 5 },
    rebirth: { enabled: true },
    businesses: many((i) => ({ id: `b${i}`, name: `B${i}`, cost: i * 100 * 1.2 ** i, income: 1 + i, unitPrice: 1 })),
    upgrades: many((i) => ({ id: `u${i}`, name: `U${i}`, baseCost: 100 * (i + 1), costGrowth: 1.5, multiplier: 1.01, maxLevel: 100 })),
    employees: many((i) => ({ id: `e${i}`, name: `E${i}`, business: `b${i}`, hireCost: 10, maxCount: 20 })),
    equipment: many((i) => ({ id: `m${i}`, name: `M${i}`, business: `b${i}`, cost: 10, maxCount: 20, unitsPerSecond: 5 })),
    skills: many((i) => ({ id: `s${i}`, name: `S${i}`, cost: 1, requires: i ? [`s${i - 1}`] : [], effects: [{ type: "income", value: 1.01 }] })),
  });
  const started = performance.now();
  const result = simulate(scenario);
  assert.ok(result.final.cash.median > 0);
  assert.ok(performance.now() - started < 30000);
});

test("numbers that outgrow the game stop with a clear message", () => {
  const scenario = basic({ simulation: { durationHours: 100, stepSeconds: 60 }, rebirth: { enabled: true, cost: { type: "linear", base: 1, increment: 0 }, bonus: { type: "compound", bonus: 100 } } });
  assert.throws(() => simulate(scenario), /Numbers grew past/);
});

test("prices that overflow are simply unaffordable", () => {
  const run = play(basic({ simulation: { durationHours: 1 }, rebirth: { cost: { type: "expression", expression: "10 * 1e200^n" }, bonus: { type: "additive", bonus: 1 } } }));
  assert.equal(run.rebirths, 1);
});

test("very long, very short and very coarse runs", () => {
  assert.ok(simulate(basic({ simulation: { durationHours: 10000, stepSeconds: 3600 } })).final.cash.median === 10000 * 3600 * 10);
  assert.equal(simulate(basic({ simulation: { durationHours: 0.01, stepSeconds: 3600 } })).final.cash.median, 360);
  const sparse = basic({ simulation: { durationHours: 10000, stepSeconds: 60 }, player: { activity: { mode: "sessions", sessionsPerDay: 0.1, sessionMinutes: 1, sessionVariation: 1 } } });
  assert.ok(simulate(sparse).final.cash.median > 0);
});

test("full noise never creates negative income", () => {
  const { runs } = simulate(basic({ simulation: { trials: 200 }, player: { playerVariation: 1, incomeNoise: 1 } }), { keepRuns: true });
  assert.ok(runs.every((r) => r.cash >= 0 && r.cash <= 4000));
});

test("free purchases and free rebirths cannot hang the engine", () => {
  const scenario = basic({
    simulation: { durationHours: 1 },
    player: { purchasesPerStep: 50 },
    rebirth: { enabled: true, cost: { type: "linear", base: 0.000001, increment: 0 }, bonus: { type: "additive", bonus: 0 }, resets: { businesses: true, upgrades: true, skills: true } },
    upgrades: [{ id: "u", name: "Free", baseCost: 0, multiplier: 1.001, maxLevel: 100 }],
    skills: [{ id: "s", name: "Free", cost: 0, effects: [] }],
  });
  const result = simulate(scenario);
  assert.equal(result.final.rebirths.median, 1000);
  assert.ok(findInsights(result).some((f) => f.code === "rebirth-spam"));
});
