import assert from "node:assert/strict";
import test from "node:test";
import { simulate } from "../src/engine/simulate.js";
import { basic, near, play, randomScenario } from "./helpers.js";

const HOUR = 3600;

test("plain income adds up", () => {
  assert.equal(play(basic()).cash, 1000);
});

test("rebirths match a hand calculation", () => {
  // 10/s. Price 100 at t=10, then 200 at t=30, then 400 is not reached by t=36.
  const run = play(basic({ simulation: { durationHours: 0.01 }, rebirth: { cost: { type: "exponential", base: 100, growth: 2 }, bonus: { type: "additive", bonus: 0 } } }));
  assert.deepEqual(run.rebirthTimes.map((t) => t.elapsed), [10, 30]);
  assert.equal(run.cash, 60);
});

test("rebirth bonuses raise income", () => {
  // Rebirth at t=10, then 90 s at 20/s.
  const run = play(basic({ rebirth: { maxRebirths: 1, cost: { type: "linear", base: 100, increment: 0 }, bonus: { type: "additive", bonus: 1 } } }));
  assert.equal(run.cash, 1800);
});

test("tax, overhead and upkeep are charged", () => {
  const scenario = basic({ expenses: { taxRate: 0.2, overheadPerSecond: 3 } });
  scenario.businesses[0].upkeepPerSecond = 1;
  near(play(scenario).cash, 100 * (10 * 0.8 - 4));
});

test("average activity blends active and offline income", () => {
  near(play(basic({ player: { paidMultiplier: 2, activity: { mode: "average", activeFraction: 0.5, offlineEfficiency: 0.4 } } })).cash, 1000 * 2 * 0.7);
});

test("sessions earn offline income up to the cap", () => {
  const scenario = basic({
    simulation: { durationHours: 24, stepSeconds: 60 },
    player: { activity: { mode: "sessions", sessionsPerDay: 2, sessionMinutes: 60, offlineEfficiency: 0.25, offlineCapHours: 4 } },
  });
  const run = play(scenario);
  near(run.cash, 2 * (HOUR * 10 + 4 * HOUR * 10 * 0.25));
  near(run.played, 2 * HOUR);
  // A longer cap than the gap only pays for the gap.
  scenario.player.activity.offlineCapHours = 100;
  near(play(scenario).cash, 2 * (HOUR * 10 + 11 * HOUR * 10 * 0.25));
});

test("players can only buy things while online", () => {
  const scenario = basic({
    simulation: { durationHours: 24, stepSeconds: 60 },
    player: { activity: { mode: "sessions", sessionsPerDay: 2, sessionMinutes: 60, offlineEfficiency: 1, offlineCapHours: 24 } },
  });
  scenario.businesses.push({ id: "second", name: "Second", cost: 50000, income: 0 });
  // 50,000 is reached offline after 5,000 s, but bought at the 12 hour login.
  assert.deepEqual(play(scenario).milestones[1], { elapsed: 12 * HOUR, playtime: HOUR });
});

test("sessions filling the whole day equal constant play", () => {
  const sessions = basic({ simulation: { durationHours: 24, stepSeconds: 60 }, player: { activity: { mode: "sessions", sessionsPerDay: 4, sessionMinutes: 360 } } });
  near(play(sessions).cash, 864000);
  near(play(sessions).played, 86400);
});

test("machines are limited by staff, then by demand", () => {
  const scenario = basic({
    player: { startingCash: 0 },
    employees: [{ id: "worker", name: "Worker", business: "shop", hireCost: 0, maxCount: 2, wagePerSecond: 0, labour: 1 }],
    equipment: [{ id: "press", name: "Press", business: "shop", cost: 0, costGrowth: 1, maxCount: 4, unitsPerSecond: 3, labourNeeded: 1 }],
  });
  Object.assign(scenario.businesses[0], { income: 0, unitPrice: 5 });
  scenario.simulation.durationHours = 1;
  const staffed = play(scenario);
  // Two workers can run two of the presses: 6 units a second for 5 each.
  const last = staffed.samples.net.at(-1);
  near(last, 30);
  scenario.businesses[0].demandPerSecond = 4;
  near(play(scenario).samples.net.at(-1), 20);
});

test("a machine is bought together with the staff it needs", () => {
  const scenario = basic({
    simulation: { durationHours: 1 },
    employees: [{ id: "worker", name: "Worker", business: "shop", hireCost: 50, maxCount: 5, wagePerSecond: 1, labour: 0.5 }],
    equipment: [{ id: "press", name: "Press", business: "shop", cost: 100, maxCount: 1, unitsPerSecond: 10, labourNeeded: 1 }],
  });
  scenario.businesses[0].unitPrice = 1;
  const run = play(scenario);
  assert.equal(run.events[0].name, "Press + 2 Worker");
  near(run.events[0].cost, 100 + 50 + 50 * 1.15);
  near(run.samples.net.at(-1), 10 + 10 - 2);
});

test("synchronised shifts stop work during rests, whatever the step size", () => {
  const scenario = basic({
    simulation: { durationHours: 1 },
    employees: [{ id: "worker", name: "Worker", business: "shop", hireCost: 0, maxCount: 1, wagePerSecond: 0, incomePerSecond: 4, workSeconds: 90, restSeconds: 60, tiredEfficiency: 0.5, staggered: false }],
  });
  scenario.businesses[0].income = 0;
  const totals = [1, 7, 60].map((stepSeconds) => {
    scenario.simulation.stepSeconds = stepSeconds;
    return play(scenario).cash;
  });
  // Hired at the end of the first step, then 24 cycles an hour of 90 × 0.75 × 4 cash.
  near(totals[0], 24 * 90 * 0.75 * 4, 0.02);
  near(totals[1], totals[0], 0.02);
  near(totals[2], totals[0], 0.03);
});

test("unpaid bills are recorded and cash never goes negative", () => {
  const run = play(basic({ player: { startingCash: 100 }, expenses: { overheadPerSecond: 15 } }));
  assert.equal(run.cash, 0);
  near(run.ledger.unpaid, 100 * 5 - 100);
  assert.equal(run.shortage.count, 1);
  assert.equal(run.shortage.firstAt, 21);
});

test("layoffs remove a worker when wages cannot be paid", () => {
  // A 60 s boost makes the worker pay: 12 − 6 per second. Afterwards they lose 2 per second.
  const scenario = basic({
    simulation: { durationHours: 0.5 },
    player: { ownedOffers: ["boost"] },
    expenses: { onShortage: "layoff" },
    employees: [{ id: "worker", name: "Worker", business: "shop", hireCost: 0, maxCount: 1, wagePerSecond: 6, incomePerSecond: 4 }],
    offers: [{ id: "boost", name: "Boost", type: "boost", durationMinutes: 1, effects: [{ type: "income", value: 3 }] }],
  });
  scenario.businesses[0].income = 0;
  const run = play(scenario);
  assert.equal(run.shortage.layoffs, 1);
  assert.deepEqual(run.employees, [0]);
  // Hired at 1 s: earns 59 × 6 = 354, which covers 177 s of losses. The bill at 238 s fails.
  assert.equal(run.events.find((e) => e.type === "layoff").time, 238);
  assert.equal(run.ledger.unpaid, 2);
});
test("unpaid workers slow down until bills are paid", () => {
  const scenario = basic({
    player: { startingCash: 20 },
    expenses: { onShortage: "strike", strikeEfficiency: 0.5, overheadPerSecond: 0 },
    employees: [{ id: "worker", name: "Worker", business: "shop", hireCost: 0, maxCount: 1, wagePerSecond: 6, incomePerSecond: 8 }],
  });
  scenario.businesses[0].income = 0;
  const healthy = play(scenario);
  assert.equal(healthy.shortage.count, 0);
  scenario.expenses.overheadPerSecond = 3;
  // 8 − 6 − 3 = −1 per second until cash runs out, then income halves and stays halved.
  const run = play(scenario);
  assert.equal(run.shortage.count, 1);
  near(run.ledger.unpaid, (run.shortage.seconds - 1) * (9 - 4) + 1);
});

test("exclusive skills never appear together and priorities are followed", () => {
  const scenario = basic({
    skillPoints: { starting: 3, perRebirth: 0 },
    skills: [
      { id: "root", name: "Root", cost: 1, effects: [] },
      { id: "strong", name: "Strong", cost: 1, requires: ["root"], excludes: ["weak"], effects: [{ type: "income", value: 3 }] },
      { id: "weak", name: "Weak", cost: 1, requires: ["root"], effects: [{ type: "income", value: 1.5 }] },
      { id: "tip", name: "Tip", cost: 1, requires: ["weak", "strong"], requiresMode: "any", effects: [{ type: "businessIncome", value: 2, target: "shop" }] },
    ],
  });
  const free = play(scenario);
  assert.deepEqual(free.skills, [true, true, false, true]);
  near(free.cash, 10 + 99 * 60);
  scenario.player = { skillPriority: ["weak"] };
  const forced = play(scenario);
  assert.deepEqual(forced.skills, [true, false, true, true]);
  near(forced.cash, 10 + 99 * 30);
});

test("a business that needs a skill steers skill points towards it", () => {
  const scenario = basic({
    skillPoints: { starting: 2 },
    skills: [
      { id: "tempting", name: "Tempting", cost: 1, effects: [{ type: "income", value: 2 }] },
      { id: "path", name: "Path", cost: 1, effects: [] },
      { id: "key", name: "Key", cost: 1, requires: ["path"], effects: [] },
    ],
  });
  scenario.businesses.push({ id: "vault", name: "Vault", cost: 50, income: 0, requiresSkills: ["key"] });
  const run = play(scenario);
  assert.deepEqual(run.skills, [false, true, true]);
  assert.equal(run.milestones[1].elapsed, 5);
});

test("boost timers can count play time or all time", () => {
  const boost = { id: "boost", name: "Boost", type: "boost", quantity: 2, durationMinutes: 15, startHours: 0.75, effects: [{ type: "income", value: 3 }] };
  const scenario = (clock) =>
    basic({
      simulation: { durationHours: 24, stepSeconds: 60 },
      player: { ownedOffers: ["boost"], activity: { mode: "sessions", sessionsPerDay: 2, sessionMinutes: 60, offlineEfficiency: 0.5, offlineCapHours: 1 } },
      offers: [{ ...boost, clock }],
    });
  const base = 2 * (HOUR * 10 + HOUR * 5);
  // Playing only: 15 min in session one, offline income while it is paused, 15 min in session two.
  near(play(scenario("playtime")).cash, base + 2 * 20 * 900 + 2 * 10 * HOUR * 0.5);
  // All the time: 15 min playing, then 15 min offline at half rate.
  near(play(scenario("elapsed")).cash, base + 20 * 900 + 20 * 900 * 0.5);
});

test("businesses can branch, need lifetime earnings and reset on rebirth", () => {
  const scenario = basic({ rebirth: { cost: { type: "linear", base: 500, increment: 1e9 }, bonus: { type: "additive", bonus: 0 }, resets: { businesses: true } } });
  scenario.businesses.push({ id: "a", name: "A", cost: 100, income: 0 }, { id: "b", name: "B", cost: 0, income: 0, requiresBusinesses: ["shop"], minEarned: 300 });
  const run = play(scenario);
  assert.equal(run.milestones[1].elapsed, 10);
  assert.equal(run.milestones[2].elapsed, 30);
  assert.equal(run.rebirths, 1);
  assert.deepEqual(run.owned, [true, true, true]);
  // A is paid for twice, but its first unlock time is kept.
  assert.equal(run.ledger.businesses, 200);
});

test("money is conserved in 300 random scenarios", () => {
  for (let seed = 1; seed <= 300; seed++) {
    const scenario = randomScenario(seed);
    Object.assign(scenario.player, { playerVariation: 0.3, incomeNoise: 0.5 });
    const { ledger: l, cash, milestones, samples } = play(scenario, seed);
    const expected = l.startingCash + l.revenue - l.tax - l.wages - l.upkeep + l.unpaid - l.businesses - l.upgrades - l.employees - l.machines - l.skills - l.rebirths;
    const scale = Math.max(1, l.revenue, l.startingCash);
    assert.ok(Math.abs(cash - expected) < scale * 1e-9, `seed ${seed}: ${cash} vs ${expected}`);
    assert.ok(cash >= 0);
    assert.ok(samples.cash.every((v) => v >= 0 && Number.isFinite(v)));
    assert.ok(milestones.every((m) => !m || m.playtime <= m.elapsed + 1e-6));
  }
});

test("the same seed repeats exactly and a new seed does not", () => {
  const scenario = { ...randomScenario(4), player: { playerVariation: 0.2, incomeNoise: 0.2 } };
  scenario.simulation.trials = 4;
  assert.deepEqual(simulate(scenario), simulate(scenario));
  const other = structuredClone(scenario);
  other.simulation.seed++;
  assert.notDeepEqual(simulate(other).final.cash, simulate(scenario).final.cash);
});
