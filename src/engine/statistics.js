/**
 * Percentile with linear interpolation. Players who never reached a milestone
 * are passed as Infinity, so they count as "later than everyone who did". The
 * result is null when the percentile falls among those players.
 */
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = Float64Array.from(values).sort();
  return percentileOfSorted(sorted, p);
}

function percentileOfSorted(sorted, p) {
  const index = (sorted.length - 1) * p;
  const low = Math.floor(index);
  const high = Math.ceil(index);
  if (sorted[high] === Infinity) return null;
  return sorted[low] + (sorted[high] - sorted[low]) * (index - low);
}

/** Approximate 95% confidence interval for the median, from order statistics. */
function medianInterval(sorted) {
  const n = sorted.length;
  if (n < 6) return null;
  const spread = 0.98 * Math.sqrt(n);
  const low = sorted[Math.max(0, Math.floor(n / 2 - spread))];
  const high = sorted[Math.min(n - 1, Math.ceil(n / 2 + spread))];
  return [low === Infinity ? null : low, high === Infinity ? null : high];
}

export function summarise(values) {
  const sorted = Float64Array.from(values).sort();
  let reached = sorted.length;
  while (reached > 0 && sorted[reached - 1] === Infinity) reached--;
  return {
    reached,
    total: sorted.length,
    p10: sorted.length ? percentileOfSorted(sorted, 0.1) : null,
    median: sorted.length ? percentileOfSorted(sorted, 0.5) : null,
    p90: sorted.length ? percentileOfSorted(sorted, 0.9) : null,
    medianInterval: medianInterval(sorted),
  };
}

export const mean = (values) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
