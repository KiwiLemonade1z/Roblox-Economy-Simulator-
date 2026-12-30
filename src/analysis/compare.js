import { simulate } from "../engine/simulate.js";
import { loadScenario } from "../model/schema.js";

/** Share of the Robux price a developer keeps after Roblox's 30% marketplace fee. */
export const DEVELOPER_SHARE = 0.7;

function compareVariants(scenario, variants, onProgress) {
  const total = variants.length + 1;
  const run = (config, i) => simulate(config, { onProgress: (p) => onProgress?.((i + p) / total) });
  const baseline = run(scenario, 0);
  const clock = baseline.targetClock;
  return {
    baseline,
    variants: variants.map((variant, i) => {
      const result = run(variant.scenario, i + 1);
      const milestones = [...result.businesses, result.firstRebirth].map((item, k) => {
        const before = (baseline.businesses[k] ?? baseline.firstRebirth)[clock].median;
        const after = item[clock].median;
        return { name: item.name, before, after, savedSeconds: before !== null && after !== null ? before - after : null };
      });
      // The last business both kinds of player reach is the fairest single comparison.
      const last = milestones.slice(0, baseline.businesses.length).filter((m) => m.savedSeconds !== null && m.before > 0).at(-1) ?? null;
      const ratio = (a, b) => (b > 0 ? a / b : null);
      return {
        id: variant.id,
        name: variant.name,
        milestones,
        headline: last,
        speedup: last && last.after > 0 ? last.before / last.after : null,
        earnedRatio: ratio(result.final.earned.median, baseline.final.earned.median),
        rebirthsGained: result.final.rebirths.median - baseline.final.rebirths.median,
        ...variant.details,
        result,
      };
    }),
  };
}

/** Simulate the same players with and without each gamepass or boost. */
export function compareOffers(input, { onProgress } = {}) {
  const { scenario } = loadScenario(input);
  const base = structuredClone(scenario);
  const variants = scenario.offers.map((offer) => {
    const next = structuredClone(scenario);
    next.player.ownedOffers = [...new Set([...scenario.player.ownedOffers, offer.id])];
    const price = offer.priceRobux * (offer.type === "boost" ? offer.quantity : 1);
    return { id: offer.id, name: offer.name, scenario: next, details: { type: offer.type, priceRobux: price, developerRobux: price * DEVELOPER_SHARE, alreadyOwned: scenario.player.ownedOffers.includes(offer.id) } };
  });
  const comparison = compareVariants(base, variants, onProgress);
  for (const variant of comparison.variants) {
    const saved = variant.headline?.savedSeconds ?? null;
    variant.hoursSavedPer100Robux = saved !== null && variant.priceRobux > 0 ? saved / 3600 / (variant.priceRobux / 100) : null;
  }
  return comparison;
}

/** Groups of skills that lock each other out. Each group is one branch choice. */
export function branchGroups(skills) {
  const neighbours = new Map(skills.map((s) => [s.id, new Set(s.excludes)]));
  for (const skill of skills) for (const other of skill.excludes) neighbours.get(other)?.add(skill.id);
  const seen = new Set();
  const groups = [];
  for (const skill of skills) {
    if (seen.has(skill.id) || !neighbours.get(skill.id).size) continue;
    const group = [];
    const queue = [skill.id];
    seen.add(skill.id);
    while (queue.length) {
      const id = queue.shift();
      group.push(id);
      for (const next of neighbours.get(id)) {
        if (!seen.has(next)) {
          seen.add(next);
          queue.push(next);
        }
      }
    }
    groups.push(skills.filter((s) => group.includes(s.id)).map((s) => s.id));
  }
  return groups;
}

/** Skills on the way to `id`, in buying order, ending with `id` itself. */
function pathTo(skills, id, path = []) {
  const skill = skills.find((s) => s.id === id);
  const parents = skill.requiresMode === "any" ? skill.requires.slice(0, 1) : skill.requires;
  for (const parent of parents) pathTo(skills, parent, path);
  if (!path.includes(id)) path.push(id);
  return path;
}

/** Simulate the same players taking each side of every branch in the skill tree. */
export function compareBranches(input, { onProgress } = {}) {
  const { scenario } = loadScenario(input);
  const variants = branchGroups(scenario.skills).flatMap((group) =>
    group.map((id) => {
      const next = structuredClone(scenario);
      const rivals = new Set(scenario.skills.filter((s) => s.id !== id && (s.excludes.includes(id) || scenario.skills.find((k) => k.id === id).excludes.includes(s.id))).map((s) => s.id));
      const path = pathTo(scenario.skills, id);
      next.player.skillPriority = [...path, ...scenario.player.skillPriority.filter((s) => !rivals.has(s) && !path.includes(s))];
      return { id, name: scenario.skills.find((s) => s.id === id).name, scenario: next, details: { group: group.join("|") } };
    }),
  );
  return compareVariants(scenario, variants, onProgress);
}
