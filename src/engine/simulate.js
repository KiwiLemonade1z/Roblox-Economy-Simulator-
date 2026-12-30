import { loadScenario } from "../model/schema.js";
import { compileModel } from "./economy.js";
import { trialSeed } from "./random.js";
import { mean, percentile, summarise } from "./statistics.js";
import { SAMPLES, SERIES, runTrial } from "./trial.js";

/** Compare a milestone time in seconds with a target in hours. */
export function targetStatus(seconds, targetHours, tolerance) {
  if (targetHours === null || targetHours <= 0) return null;
  if (seconds === null) return "not-reached";
  const ratio = seconds / (targetHours * 3600);
  if (ratio > 1 + tolerance) return "slow";
  if (ratio < 1 - tolerance) return "fast";
  return "on-target";
}

const averageObjects = (objects) => Object.fromEntries(Object.keys(objects[0]).map((key) => [key, mean(objects.map((o) => o[key] ?? 0))]));

/** Run every simulated player and summarise them. */
export function simulate(input, { onProgress, keepRuns = false } = {}) {
  const { scenario, warnings, migrated } = loadScenario(input);
  const model = compileModel(scenario);
  const { trials, seed, targetClock, targetTolerance, durationHours } = scenario.simulation;
  const runs = [];
  for (let i = 0; i < trials; i++) {
    runs.push(runTrial(model, trialSeed(seed, i), { record: i === 0 }));
    onProgress?.((i + 1) / trials);
  }

  const milestone = (name, targetHours, times) => {
    const result = {
      name,
      targetHours,
      elapsed: summarise(times.map((t) => t?.elapsed ?? Infinity)),
      playtime: summarise(times.map((t) => t?.playtime ?? Infinity)),
      times: times.map((t) => (t ? t[targetClock] : null)),
    };
    result.reached = result.elapsed.reached;
    result.status = targetStatus(result[targetClock].median, targetHours, targetTolerance);
    return result;
  };
  const businesses = scenario.businesses.map((business, i) => ({
    id: business.id,
    ...milestone(business.name, business.targetHours, runs.map((r) => r.milestones[i])),
    blockedSeconds: averageObjects(runs.map((r) => r.blocked[i])),
    limitedSeconds: averageObjects(runs.map((r) => r.limited[i])),
    averageRevenue: mean(runs.map((r) => r.revenueByBusiness[i])),
  }));
  const mostRebirths = Math.max(...runs.map((r) => r.rebirths));
  const series = { time: Array.from({ length: SAMPLES + 1 }, (_, i) => (durationHours * 3600 * i) / SAMPLES) };
  for (const key of SERIES) {
    series[key] = { p10: [], median: [], p90: [] };
    for (let i = 0; i <= SAMPLES; i++) {
      const s = summarise(runs.map((r) => r.samples[key][i]));
      series[key].p10.push(s.p10);
      series[key].median.push(s.median);
      series[key].p90.push(s.p90);
    }
  }
  const first = runs[0];
  return {
    scenario,
    warnings,
    migrated,
    trials,
    seed,
    targetClock,
    durationSeconds: durationHours * 3600,
    businesses,
    firstRebirth: milestone("First rebirth", scenario.rebirth.enabled ? scenario.rebirth.targetHours : null, runs.map((r) => r.rebirthTimes[0] ?? null)),
    rebirthTimes: Array.from({ length: Math.min(mostRebirths, 200) }, (_, i) => summarise(runs.map((r) => r.rebirthTimes[i]?.[targetClock] ?? Infinity))),
    final: {
      cash: summarise(runs.map((r) => r.cash)),
      earned: summarise(runs.map((r) => r.earned)),
      rebirths: summarise(runs.map((r) => r.rebirths)),
      playtimeSeconds: summarise(runs.map((r) => r.played)),
      netPerSecond: summarise(runs.map((r) => r.samples.net[SAMPLES])),
    },
    ledger: averageObjects(runs.map((r) => r.ledger)),
    shortage: {
      affected: runs.filter((r) => r.shortage.count > 0).length,
      seconds: summarise(runs.map((r) => r.shortage.seconds)),
      layoffs: mean(runs.map((r) => r.shortage.layoffs)),
      firstAt: percentile(runs.map((r) => r.shortage.firstAt ?? Infinity), 0.5),
    },
    pacing: {
      longestGapSeconds: summarise(runs.map((r) => r.longestGap.seconds)),
      longestGapStart: summarise(runs.map((r) => (scenario.simulation.targetClock === "playtime" ? r.longestGap.startPlaytime : r.longestGap.startElapsed))),
      lastEvent: summarise(runs.map((r) => r.lastEvent[targetClock])),
      quietEndSeconds: summarise(runs.map((r) => r.played - r.lastEvent.playtime)),
    },
    owned: {
      upgrades: scenario.upgrades.map((u, i) => ({ id: u.id, name: u.name, average: mean(runs.map((r) => r.upgrades[i])), max: u.maxLevel })),
      employees: scenario.employees.map((e, i) => ({ id: e.id, name: e.name, average: mean(runs.map((r) => r.employees[i])), max: e.maxCount })),
      equipment: scenario.equipment.map((m, i) => ({ id: m.id, name: m.name, average: mean(runs.map((r) => r.machines[i])), max: m.maxCount })),
      skills: scenario.skills.map((s, i) => ({ id: s.id, name: s.name, share: mean(runs.map((r) => Number(r.skills[i]))) })),
    },
    series,
    firstPlayer: { events: first.events, eventCount: first.eventCount },
    ...(keepRuns ? { runs } : {}),
  };
}
