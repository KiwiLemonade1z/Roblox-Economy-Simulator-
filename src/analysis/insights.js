import { formatDuration, formatNumber, formatPercent } from "../report/format.js";

const SEVERITY = { high: 0, medium: 1, low: 2, good: 3 };
const BLOCK_ADVICE = {
  rebirths: ["Rebirth requirements", "To speed these up, lower the rebirths required or the rebirth price. Changing business prices will do little."],
  cash: ["Saving cash", "To speed these up, lower the price or raise the income available just before."],
  skills: ["Skill requirements", "To speed these up, give more skill points earlier, or lower the cost of the required skill."],
  earnings: ["Lifetime earnings requirements", "To speed these up, lower the lifetime earnings requirement."],
};

/**
 * Turn simulation results into plain-language findings, worst first.
 * These are rules of thumb: every threshold is listed in docs/MODEL.md.
 */
export function findInsights(result) {
  const { scenario, businesses, targetClock } = result;
  const findings = [];
  const add = (severity, code, title, detail, suggestion = "") => findings.push({ severity, code, title, detail, suggestion });

  for (const item of [...businesses, result.firstRebirth]) {
    const median = item[targetClock].median;
    const target = item.targetHours === null ? null : formatDuration(item.targetHours * 3600);
    if (item.status === "not-reached")
      add("high", "target-missed", `${item.name} is not reached by most players`, `Target ${target}. ${item.reached} of ${result.trials} simulated players got there in time.`, "Check what blocks it below, or run the balancer.");
    else if (item.status === "slow" || item.status === "fast") {
      const ratio = median / (item.targetHours * 3600);
      add(ratio > 2 || ratio < 0.5 ? "high" : "medium", `target-${item.status}`, `${item.name} arrives too ${item.status === "slow" ? "late" : "early"}`, `Median ${formatDuration(median)} against a target of ${target}.`, item.status === "slow" ? "Lower its price or raise earlier income." : "Raise its price or lower earlier income.");
    } else if (!item.status && item.id && item.reached < result.trials / 2)
      add("medium", "unreachable", `${item.name} is rarely reached`, `Only ${item.reached} of ${result.trials} simulated players unlocked it in ${formatDuration(result.durationSeconds)}.`, "Simulate for longer, or make it easier to reach.");
  }

  // What players were waiting for before each unlock, grouped by cause.
  const waits = new Map();
  for (const item of businesses.slice(1)) {
    const total = Object.values(item.blockedSeconds).reduce((a, b) => a + b, 0);
    const [reason, seconds] = Object.entries(item.blockedSeconds).sort((a, b) => b[1] - a[1])[0];
    if (total > result.durationSeconds * 0.1 && seconds > total * 0.6)
      waits.set(reason, [...(waits.get(reason) ?? []), `${item.name} (${formatPercent(seconds / total)} of ${formatDuration(total)})`]);
  }
  for (const [reason, names] of waits) {
    const [label, advice] = BLOCK_ADVICE[reason];
    add("low", `blocked-${reason}`, `${label} set${reason === "cash" ? "s" : ""} the pace`, `Share of the wait before each unlock spent on this: ${names.join(", ")}.`, advice);
  }

  // Walls: a wait much longer than the one before it.
  const reached = businesses.filter((b) => b[targetClock].median !== null).map((b) => ({ name: b.name, at: b[targetClock].median, hasTarget: b.targetHours > 0 })).sort((a, b) => a.at - b.at);
  for (let i = 2; i < reached.length; i++) {
    const wait = reached[i].at - reached[i - 1].at;
    const previous = reached[i - 1].at - reached[i - 2].at;
    if (previous > 60 && wait > previous * 5 && wait > 1800)
      add(reached[i].hasTarget ? "low" : "medium", "wall", `Progress slows sharply before ${reached[i].name}`, `It takes ${formatDuration(wait)}, ${formatNumber(wait / previous)} times longer than the unlock before it.`, "Add an intermediate goal, or spread the price increase over more unlocks.");
  }

  const gap = result.pacing.longestGapSeconds.median;
  if (gap > 1800) add(gap > 7200 ? "high" : "medium", "quiet-stretch", `Players go ${formatDuration(gap)} of play without buying anything`, `The longest quiet stretch starts around ${formatDuration(result.pacing.longestGapStart.median)}.`, "Add cheaper upgrades or goals that land in this window.");
  const quietEnd = result.pacing.quietEndSeconds.median;
  if (quietEnd > 1800 && quietEnd > result.final.playtimeSeconds.median * 0.1)
    add("medium", "content-runs-out", "Players run out of things to do", `The last purchase or rebirth comes at ${formatDuration(result.pacing.lastEvent.median)}, then nothing for ${formatDuration(quietEnd)} of play.`, "Add late-game goals, or shorten the simulation if this is the intended end.");

  // Money.
  if (result.shortage.affected) {
    const share = result.shortage.seconds.median / result.durationSeconds;
    add(share > 0.05 ? "high" : "medium", "cash-shortage", "Players cannot pay their bills", `${result.shortage.affected} of ${result.trials} players ran out of cash, first around ${formatDuration(result.shortage.firstAt)}. The typical player spent ${formatPercent(share, 1)} of the time short of cash.`, "Lower wages, overhead or upkeep, or raise early income.");
  }
  const costs = result.ledger.wages + result.ledger.upkeep + result.ledger.tax;
  if (result.ledger.revenue > 0 && costs / result.ledger.revenue > 0.7)
    add("medium", "thin-margin", "Running costs take most of the income", `Wages, upkeep and tax are ${formatPercent(costs / result.ledger.revenue)} of revenue.`, "Players may feel they earn very little. Lower costs or raise prices.");
  const lastNet = result.final.netPerSecond.median;
  if (lastNet < 0) add("high", "losing-money", "The typical player ends up losing money", `Net income finishes at ${formatNumber(lastNet)} per second.`, "Lower running costs, or raise revenue in the last business.");

  // Production limits.
  const advice = { labour: "Hire more staff or raise their efficiency.", machines: "Add more or faster machines.", demand: "Extra machines are wasted here. Raise demand, or lower the machine limit." };
  const names = { labour: "a lack of staff", machines: "machine output", demand: "customer demand" };
  for (const item of businesses) {
    const total = Object.values(item.limitedSeconds).reduce((a, b) => a + b, 0);
    for (const kind of ["labour", "demand"])
      if (total > 0 && item.limitedSeconds[kind] > total * 0.5)
        add("low", `limited-${kind}`, `${item.name} is held back by ${names[kind]}`, `This was the limit for ${formatPercent(item.limitedSeconds[kind] / total)} of its production time.`, advice[kind]);
  }

  // Dead content.
  const unused = ["upgrades", "employees", "equipment"].flatMap((kind) => result.owned[kind].filter((item) => item.average === 0 && item.max > 0).map((item) => item.name));
  if (unused.length && scenario.player.strategy !== "rush")
    add("low", "never-bought", `${unused.length === 1 ? "One item is" : `${unused.length} items are`} never bought`, `${unused.slice(0, 6).join(", ")}${unused.length > 6 ? " and more" : ""}. They cost too much for what they give, or sit in a business that is not reached.`, "Lower the price, raise the benefit, or remove them.");

  const spacing = result.rebirthTimes.slice(0, 20).map((t) => t.median).filter((t) => t !== null);
  const quick = spacing.filter((t, i) => i > 0 && t - spacing[i - 1] < 60).length;
  if (quick >= 3) add("low", "rebirth-spam", "Some rebirths come less than a minute apart", `${quick} of the first ${spacing.length} rebirths follow the previous one within 60 seconds.`, "Raise the rebirth price growth, or keep less cash after a rebirth.");

  if (result.final.cash.median > 2 ** 53)
    add("low", "large-numbers", "Cash passes 9 quadrillion", `The typical player ends with ${formatNumber(result.final.cash.median)}. Above 9.007e15, Luau numbers stop storing every whole number exactly.`, "Expect small rounding errors, or slow down late-game growth.");

  const targets = [...businesses, result.firstRebirth].filter((b) => b.status);
  if (targets.length && targets.every((b) => b.status === "on-target"))
    add("good", "targets-met", "Every target is met", `All ${targets.length} targets land within ${formatPercent(scenario.simulation.targetTolerance)}.`);
  return findings.sort((a, b) => SEVERITY[a.severity] - SEVERITY[b.severity]);
}
