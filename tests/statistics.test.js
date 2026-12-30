import assert from "node:assert/strict";
import test from "node:test";
import { randomGenerator, trialSeed } from "../src/engine/random.js";
import { simulate, targetStatus } from "../src/engine/simulate.js";
import { percentile, summarise } from "../src/engine/statistics.js";
import { basic, near } from "./helpers.js";

test("percentiles interpolate", () => {
  assert.equal(percentile([10, 0], 0.5), 5);
  assert.equal(percentile([4, 1, 3, 2], 0.9), 3.7);
  assert.equal(percentile([], 0.5), null);
});

test("players who never arrive count as late, not as missing", () => {
  const s = summarise([1, 2, 3, Infinity, Infinity]);
  assert.equal(s.median, 3);
  assert.equal(s.p90, null);
  assert.equal(s.reached, 3);
  assert.equal(summarise([1, Infinity, Infinity]).median, null);
});

test("simulated income variation has the stated mean and spread", () => {
  const scenario = basic({ simulation: { trials: 1000, seed: 5 }, player: { playerVariation: 0.3 } });
  const { runs } = simulate(scenario, { keepRuns: true });
  const factors = runs.map((r) => r.cash / 1000);
  const average = factors.reduce((a, b) => a + b, 0) / 1000;
  const variance = factors.reduce((a, b) => a + (b - average) ** 2, 0) / 1000;
  // Uniform on 0.7 to 1.3: mean 1, variance 0.6² / 12. Allow four standard errors.
  assert.ok(Math.abs(average - 1) < (4 * Math.sqrt(0.03)) / Math.sqrt(1000));
  near(variance, 0.03, 0.004);
  assert.ok(Math.min(...factors) >= 0.7 && Math.max(...factors) <= 1.3);
});

test("neighbouring seeds share no players", () => {
  const seeds = new Set();
  for (const seed of [42, 43, 44, 0, 4294967295]) for (let i = 0; i < 1000; i++) seeds.add(trialSeed(seed, i));
  assert.ok(seeds.size >= 4998, `${seeds.size} distinct`);
  const values = Array.from({ length: 10000 }, (_, i) => randomGenerator(trialSeed(1, i))());
  near(values.reduce((a, b) => a + b, 0) / 10000, 0.5, 0.012);
});

test("the median interval covers the true median about 95% of the time", () => {
  const random = randomGenerator(9);
  let covered = 0;
  for (let i = 0; i < 2000; i++) {
    const [low, high] = summarise(Array.from({ length: 50 }, random)).medianInterval;
    if (low <= 0.5 && high >= 0.5) covered++;
  }
  assert.ok(covered / 2000 > 0.93 && covered / 2000 < 0.99, String(covered / 2000));
});

test("target status", () => {
  assert.equal(targetStatus(3600, 1, 0.1), "on-target");
  assert.equal(targetStatus(4000, 1, 0.1), "slow");
  assert.equal(targetStatus(3000, 1, 0.1), "fast");
  assert.equal(targetStatus(null, 1, 0.1), "not-reached");
  assert.equal(targetStatus(3600, null, 0.1), null);
});
