import { compileModel } from "../engine/economy.js";
import { trialSeed } from "../engine/random.js";
import { COST_FORMULAS, compileFormula } from "../model/formulas.js";
import { percentile } from "../engine/statistics.js";
import { simulate } from "../engine/simulate.js";
import { runTrial } from "../engine/trial.js";
import { estimateSteps, loadScenario } from "../model/schema.js";

export const DEFAULT_LEVERS = { rebirthRequirement: true, businessCost: true, businessIncome: true, rebirthCost: true };

/** Multiply a rebirth price formula by a factor without changing its shape. */
export function scaleCostFormula(formula, factor, digits = 3) {
  const scaled = structuredClone(formula);
  if (factor === 1) return scaled;
  for (const key of ["base", "increment"]) if (key in scaled) scaled[key] = roundTo(scaled[key] * factor, digits);
  if (scaled.type === "table") scaled.values = scaled.values.map((v) => roundTo(v * factor, digits));
  if (scaled.type === "expression") scaled.expression = `${factor} * (${scaled.expression})`;
  return scaled;
}

/** Round to a number of significant digits, so prices look hand-picked. */
export const roundTo = (value, digits) => (value === 0 ? 0 : Number(value.toPrecision(digits)));

/**
 * Search for prices and incomes that make each target land on time.
 *
 * Targets are handled from earliest to latest. When rebirths are what holds a
 * business back, the number of rebirths required is tried first. Next comes the
 * business price. If that cannot do it either, the income of the business that
 * leads to it is changed, which leaves earlier unlocks alone. Prices and incomes
 * are found by bisection on a log scale. Upgrades, staff, machines, skills and
 * offers are never changed.
 */
export function balance(input, { levers = {}, trials = 15, passes = 2, maxFactor = 1000, maxIncomeFactor = 10, digits = 3, onProgress } = {}) {
  const { scenario: original } = loadScenario(input);
  const allowed = { ...DEFAULT_LEVERS, ...levers };
  const { targetClock, targetTolerance } = original.simulation;
  const goals = original.businesses
    .map((b, i) => ({ kind: "business", index: i, name: b.name, targetHours: b.targetHours }))
    .filter((g) => g.index > 0 && g.targetHours > 0);
  if (original.rebirth.enabled && original.rebirth.targetHours > 0) goals.push({ kind: "rebirth", name: "First rebirth", targetHours: original.rebirth.targetHours });
  goals.sort((a, b) => a.targetHours - b.targetHours || (a.kind === "rebirth" ? -1 : 1));
  if (!goals.length) throw new Error("Set a target time on at least one business, or on the first rebirth, before balancing.");

  const { activity } = original.player;
  const playShare = activity.mode === "sessions" ? Math.min(1, (activity.sessionsPerDay * activity.sessionMinutes) / 1440) : activity.activeFraction;
  if (targetClock === "playtime" && playShare <= 0) throw new Error("Targets use time played, but this player is never active.");
  const elapsedHours = (hours) => (targetClock === "playtime" ? hours / playShare + (activity.mode === "sessions" ? 24 / activity.sessionsPerDay : 0) : hours);

  const working = structuredClone(original);
  const searchTrials = Math.min(trials, Math.max(5, original.simulation.trials));
  const measure = (goal, horizonFactor = 1.6) => {
    const candidate = structuredClone(working);
    candidate.simulation.durationHours = Math.min(10000, elapsedHours(goal.targetHours) * horizonFactor);
    candidate.simulation.trials = searchTrials;
    if (estimateSteps(candidate) > 10_000_000) throw new Error("Balancing needs too many steps. Use a larger step size.");
    const model = compileModel(candidate);
    const times = [];
    for (let i = 0; i < searchTrials; i++) {
      // Search on different players from the final check, so the result is not tuned to them.
      const run = runTrial(model, trialSeed(candidate.simulation.seed ^ 0x51ab, i));
      times.push((goal.kind === "rebirth" ? run.rebirthTimes[0] : run.milestones[goal.index])?.[targetClock] ?? Infinity);
    }
    return times;
  };
  /**
   * Log error, positive when too slow. Averaging three quartiles is steadier than
   * the median alone when unlocks can only happen at the start of a session.
   */
  const errorOf = (goal) => {
    const times = measure(goal);
    const target = goal.targetHours * 3600;
    // Players who never arrive count as twice the length that was simulated.
    const late = target * 3.2;
    return [0.25, 0.5, 0.75].reduce((sum, p) => sum + Math.log((percentile(times, p) ?? late) / target), 0) / 3;
  };

  const totalWork = goals.length * passes;
  let workDone = 0;

  /** Bisect a multiplier on one setting. `direction` is +1 when raising it slows the goal down. */
  const search = (goal, read, write, direction, factorLimit = maxFactor) => {
    const start = read();
    if (!(start > 0)) return Infinity;
    let best = { value: start, error: errorOf(goal) };
    const consider = (value) => {
      write(value);
      const error = errorOf(goal);
      if (Math.abs(error) < Math.abs(best.error)) best = { value, error };
      return error;
    };
    const close = targetTolerance * 0.1;
    if (Math.abs(best.error) > close) {
      const tooSlow = best.error > 0;
      const up = tooSlow === (direction < 0);
      const origin = Math.log(start);
      const limit = Math.log(factorLimit);
      let near = origin;
      let far = origin;
      let bracketed = false;
      // Widen the bracket until the goal flips from too slow to too fast. The
      // distance is tracked on its own, so rounding cannot stop it at the limit.
      for (let distance = 0, step = Math.log(2); distance < limit && !bracketed; step *= 2) {
        distance = Math.min(limit, distance + step);
        near = far;
        far = origin + (up ? distance : -distance);
        bracketed = consider(Math.min(1e18, Math.exp(far))) > 0 !== tooSlow;
      }
      for (let i = 0; bracketed && i < 14 && Math.abs(best.error) > close; i++) {
        const middle = (near + far) / 2;
        if (consider(Math.min(1e18, Math.exp(middle))) > 0 === tooSlow) near = middle;
        else far = middle;
      }
    }
    write(best.value);
    return best.error;
  };

  /** Try one more or one fewer required rebirth at a time until the goal flips. */
  const searchRequirement = (goal, business) => {
    const { maxRebirths } = original.rebirth;
    let best = { value: business.rebirths, error: errorOf(goal) };
    const tooSlow = best.error > 0;
    for (let value = best.value + (tooSlow ? -1 : 1), tries = 0; value >= 0 && value <= maxRebirths && tries < 60; value += tooSlow ? -1 : 1, tries++) {
      business.rebirths = value;
      const error = errorOf(goal);
      if (Math.abs(error) < Math.abs(best.error)) best = { value, error };
      if (error > 0 !== tooSlow) break;
    }
    business.rebirths = best.value;
    return best.error;
  };

  let rebirthScale = 1;
  const scaleRebirthPrice = (factor) => {
    rebirthScale = factor;
    working.rebirth.cost = scaleCostFormula(original.rebirth.cost, factor, digits);
  };

  const tune = (goal) => {
    if (goal.kind === "rebirth") {
      if (allowed.rebirthCost) search(goal, () => rebirthScale, (v) => scaleRebirthPrice(roundTo(v, digits)), 1);
      return;
    }
    const business = working.businesses[goal.index];
    const good = targetTolerance * 0.5;
    let error = Math.abs(errorOf(goal));
    if (error <= good) return;
    if (allowed.rebirthRequirement && business.rebirths > 0) {
      error = Math.abs(searchRequirement(goal, business));
      // Whole rebirths are coarse. Accept a near miss, because pushing the price
      // up until it matters more than the rebirths would change it a lot.
      if (error <= targetTolerance * 0.8) return;
    }
    const originalCost = business.cost;
    if (allowed.businessCost && business.cost > 0) {
      const after = Math.abs(search(goal, () => business.cost, (v) => { business.cost = roundTo(v, digits); }, 1));
      if (after <= good) return;
      // A price change that barely helps means something else is in the way. Undo it.
      if (after > error * 0.6) business.cost = originalCost;
      else error = after;
    }
    if (allowed.businessIncome) {
      const parents = business.requiresBusinesses.map((id) => working.businesses.findIndex((b) => b.id === id));
      const source = working.businesses[parents.length ? Math.max(...parents) : 0];
      const originalIncome = source.income;
      const after = Math.abs(search(goal, () => source.income, (v) => { source.income = roundTo(v, digits); }, -1, maxIncomeFactor));
      if (after >= error) source.income = originalIncome;
    }
  };

  for (let pass = 0; pass < passes; pass++) {
    for (const goal of goals) {
      tune(goal);
      onProgress?.(++workDone / (totalWork + 1));
    }
  }

  // Final check with the scenario's own players, over a period long enough to see every target.
  const longest = Math.max(...goals.map((g) => elapsedHours(g.targetHours)));
  const check = (scenario) => {
    const copy = structuredClone(scenario);
    copy.simulation.durationHours = Math.min(10000, Math.max(copy.simulation.durationHours, longest * 1.6));
    copy.simulation.trials = Math.min(copy.simulation.trials, Math.max(1, Math.floor(10_000_000 / Math.max(1, estimateSteps({ ...copy, simulation: { ...copy.simulation, trials: 1 } })))));
    const result = simulate(copy);
    return goals.map((g) => {
      const item = g.kind === "rebirth" ? result.firstRebirth : result.businesses[g.index];
      return { seconds: item[targetClock].median, status: item.status };
    });
  };
  const score = (rows) => rows.reduce((sum, row, i) => sum + Math.min(4, Math.abs(Math.log((row.seconds ?? Infinity) / (goals[i].targetHours * 3600)))), 0);
  const before = check(original);
  const after = check(working);
  const improved = score(after) < score(before) - 1e-9;
  onProgress?.(1);

  const changes = [];
  const compare = (path, name, setting, a, b) => {
    if (a !== b) changes.push({ path, name, setting, before: a, after: b });
  };
  if (improved) {
    working.businesses.forEach((b, i) => {
      compare(`businesses.${i}.rebirths`, b.name, "Rebirths required", original.businesses[i].rebirths, b.rebirths);
      compare(`businesses.${i}.cost`, b.name, "Price", original.businesses[i].cost, b.cost);
      compare(`businesses.${i}.income`, b.name, "Income per second", original.businesses[i].income, b.income);
    });
    const priceOf = (scenario) => compileFormula(scenario.rebirth.cost, COST_FORMULAS)(0);
    compare("rebirth.cost", "Rebirth", "First price", priceOf(original), priceOf(working));
  }
  const final = improved ? after : before;
  return {
    improved,
    scenario: improved ? working : original,
    changes,
    goals: goals.map((g, i) => ({ name: g.name, targetHours: g.targetHours, before: before[i].seconds, beforeStatus: before[i].status, after: final[i].seconds, afterStatus: final[i].status })),
    met: final.filter((f) => f.status === "on-target").length,
    total: goals.length,
  };
}
