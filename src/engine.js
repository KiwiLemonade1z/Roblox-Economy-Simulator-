/** Pure, deterministic progression model. Times are seconds and income is cash/second. */
export function validateConfig(c) {
  if (!c || typeof c !== "object") throw new Error("Configuration must be an object.");
  const number = (v, label, min, max, integer = false) => {
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v)))
      throw new Error(label + " must be " + (integer ? "an integer " : "") + "between " + min + " and " + max + ".");
  };
  number(c.durationHours, "Duration", 0.01, 1000);
  number(c.stepSeconds, "Step seconds", 1, 3600, true);
  number(c.trials, "Trials", 1, 1000, true);
  number(c.seed, "Seed", 0, 4294967295, true);
  number(c.activeFraction, "Active fraction", 0, 1);
  number(c.offlineEfficiency, "Offline efficiency", 0, 1);
  number(c.paidMultiplier, "Paid multiplier", 1, 1000);
  number(c.startingCash, "Starting cash", 0, 1e18);
  number(c.variability ?? 0, "Variability", 0, 1);
  number(c.playerVariation ?? 0, "Player variation", 0, 1);
  if (!c.rebirth || typeof c.rebirth !== "object") throw new Error("Rebirth settings are required.");
  const r = c.rebirth;
  number(r.baseCost, "Rebirth base cost", 0.000001, 1e18);
  number(r.costGrowth, "Rebirth cost growth", 1.01, 100);
  number(r.bonus, "Rebirth bonus", 0, 100);
  number(r.diminishing, "Rebirth diminishing factor", 0, 100);
  number(r.keepFraction, "Cash keep fraction", 0, 1);
  number(r.keepCap, "Cash keep cap", 0, 1);
  if (!Array.isArray(c.businesses) || !c.businesses.length || c.businesses.length > 100) throw new Error("Provide 1–100 businesses.");
  c.businesses.forEach((b, i) => {
    if (!b || typeof b.name !== "string" || !b.name.trim()) throw new Error("Each business needs a name.");
    number(b.cost, b.name + " cost", 0, 1e18);
    number(b.income, b.name + " income", 0, 1e18);
    number(b.rebirths, b.name + " rebirth requirement", 0, 1000, true);
    if (b.targetHours != null) number(b.targetHours, b.name + " target hours", 0, 1000);
    if (i && (b.rebirths < c.businesses[i-1].rebirths || b.cost < c.businesses[i-1].cost))
      throw new Error("Business costs and rebirth requirements must be ordered.");
  });
  if (c.businesses[0].cost !== 0 || c.businesses[0].rebirths !== 0) throw new Error("The first business must be free and require zero rebirths.");
  if (!Array.isArray(c.upgrades) || c.upgrades.length > 100) throw new Error("Provide an upgrades array.");
  c.upgrades.forEach(u => {
    if (!u || typeof u.name !== "string" || !u.name.trim()) throw new Error("Each upgrade needs a name.");
    number(u.baseCost, u.name + " base cost", 0.000001, 1e18);
    number(u.costGrowth, u.name + " cost growth", 1, 100);
    number(u.multiplier, u.name + " multiplier", 1, 10);
    number(u.maxLevel, u.name + " max level", 0, 100, true);
  });
  if (Math.ceil(c.durationHours * 3600 / c.stepSeconds) * c.trials > 10_000_000)
    throw new Error("Simulation exceeds 10 million steps. Increase step size or reduce duration or trials.");
  return c;
}

export function randomGenerator(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ t >>> 15, t | 1);
    t ^= t + Math.imul(t ^ t >>> 7, t | 61);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

export function rebirthCost(r, count) { return r.baseCost * r.costGrowth ** count; }
export function rebirthMultiplier(r, count) {
  let m = 1;
  for (let i = 0; i < count; i++) m *= 1 + r.bonus / (1 + r.diminishing * i);
  return m;
}
export function keptCash(cash, price, r, startingCash) {
  return Math.max(startingCash, Math.min(cash * r.keepCap, price * r.keepFraction));
}
export function upgradeCost(u, level) { return u.baseCost * u.costGrowth ** level; }

function runTrial(c, seed, record) {
  const random = randomGenerator(seed);
  const playerFactor = c.playerVariation ? 1 + c.playerVariation * (2 * random() - 1) : 1;
  let cash = c.startingCash, rebirths = 0, owned = 1, rebirthMult = 1;
  const levels = c.upgrades.map(() => 0);
  const businessTimes = c.businesses.map((_, i) => i === 0 ? 0 : null);
  const rebirthTimes = [];
  const trace = record ? [{ time: 0, cash, rebirths, businesses: owned }] : [];
  const end = c.durationHours * 3600;
  const interval = Math.max(c.stepSeconds, end / 200);
  let nextSample = interval;
  const activity = c.activeFraction + (1 - c.activeFraction) * c.offlineEfficiency;
  const incomeRate = () => {
    let base = 0;
    for (let i = 0; i < owned; i++) base += c.businesses[i].income;
    let mult = rebirthMult * c.paidMultiplier * activity * playerFactor;
    for (let i = 0; i < levels.length; i++) mult *= c.upgrades[i].multiplier ** levels[i];
    return base * mult;
  };
  for (let t = 0; t < end;) {
    const dt = Math.min(c.stepSeconds, end - t);
    t += dt;
    cash += incomeRate() * dt * (1 + (c.variability ?? 0) * (2 * random() - 1));
    // Buy eligible businesses in order, then rebirth if affordable.
    while (owned < c.businesses.length) {
      const b = c.businesses[owned];
      if (rebirths < b.rebirths || cash < b.cost) break;
      cash -= b.cost;
      businessTimes[owned++] = t;
    }
    const price = rebirthCost(c.rebirth, rebirths);
    if (cash >= price && rebirths < 1000) {
      cash = keptCash(cash, price, c.rebirth, c.startingCash);
      rebirthMult *= 1 + c.rebirth.bonus / (1 + c.rebirth.diminishing * rebirths);
      rebirths++;
      rebirthTimes.push(t);
    } else {
      // Buy at most one upgrade per step if its simple payback is shorter
      // than the estimated wait for the next available progression goal.
      const rate = incomeRate();
      const nextBusiness = c.businesses[owned];
      const goal = nextBusiness && nextBusiness.rebirths <= rebirths
        ? Math.min(price, nextBusiness.cost) : price;
      const wait = rate > 0 ? Math.max(0, goal - cash) / rate : Infinity;
      let best = -1, bestPayback = Infinity, bestCost = 0;
      for (let i = 0; i < levels.length; i++) {
        const u = c.upgrades[i], cost = upgradeCost(u, levels[i]);
        if (levels[i] >= u.maxLevel || cost > cash || rate <= 0 || u.multiplier <= 1) continue;
        const payback = cost / (rate * (u.multiplier - 1));
        if (payback < wait && payback < bestPayback) {
          best = i; bestPayback = payback; bestCost = cost;
        }
      }
      if (best >= 0) { cash -= bestCost; levels[best]++; }
    }
    if (!Number.isFinite(cash) || !Number.isFinite(incomeRate())) throw new Error("Numeric overflow. Reduce progression multipliers or duration.");
    if (record && (t >= nextSample || t >= end)) {
      trace.push({ time: t, cash, rebirths, businesses: owned });
      nextSample = (Math.floor(t / interval) + 1) * interval;
    }
  }
  return { cash, rebirths, owned, levels, businessTimes, rebirthTimes, trace };
}

export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a,b) => a-b);
  const index = (sorted.length - 1) * p, low = Math.floor(index);
  return sorted[low] + (sorted[Math.ceil(index)] - sorted[low]) * (index - low);
}

export function simulate(config) {
  const c = validateConfig(config);
  const runs = Array.from({length: c.trials}, (_, i) => runTrial(c, (c.seed + i) >>> 0, i === 0));
  const summarize = vals => ({ reached: vals.length, total: runs.length,
    p10: percentile(vals, .1), median: percentile(vals, .5), p90: percentile(vals, .9) });
  const business = c.businesses.map((b, i) => ({
    name: b.name, ...summarize(runs.map(r => r.businessTimes[i]).filter(v => v !== null))
  }));
  const firstRebirth = summarize(runs.map(r => r.rebirthTimes[0] ?? null).filter(v => v !== null));
  return { business, firstRebirth,
    finalCash: summarize(runs.map(r => r.cash)),
    finalRebirths: summarize(runs.map(r => r.rebirths)),
    trace: runs[0].trace, durationSeconds: c.durationHours * 3600, trials: c.trials, seed: c.seed };
}
