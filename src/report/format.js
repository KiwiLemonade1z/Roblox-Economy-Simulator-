const SUFFIXES = ["", "K", "M", "B", "T", "Qa", "Qi", "Sx", "Sp", "Oc", "No", "Dc"];

/** Short game-style numbers: 1234 → 1.23K, 5e15 → 5Qa. */
export function formatNumber(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  if (!Number.isFinite(value)) return value > 0 ? "∞" : "−∞";
  const sign = value < 0 ? "−" : "";
  let size = Math.abs(value);
  if (size < 1000) return sign + trim(size < 0.01 && size > 0 ? size.toExponential(1) : size.toFixed(size < 100 ? 2 : 1));
  let tier = 0;
  while (size >= 999.5 && tier < SUFFIXES.length - 1) {
    size /= 1000;
    tier++;
  }
  if (size >= 999.5) return sign + Math.abs(value).toExponential(2);
  return sign + trim(size.toFixed(size < 10 ? 2 : size < 100 ? 1 : 0)) + SUFFIXES[tier];
}

const trim = (text) => (text.includes(".") && !text.includes("e") ? text.replace(/\.?0+$/, "") : text);

/** Durations: 45s, 12.5 min, 3.25 h, 4.2 days. */
export function formatDuration(seconds) {
  if (seconds === null || seconds === undefined) return "—";
  if (seconds < 59.5) return `${Math.round(seconds)}s`;
  if (seconds < 3570) return `${trim((seconds / 60).toFixed(1))} min`;
  if (seconds < 100 * 3600) return `${trim((seconds / 3600).toFixed(2))} h`;
  return `${trim((seconds / 86400).toFixed(1))} days`;
}

export const formatMilestone = (seconds) => (seconds === null || seconds === undefined ? "Not reached" : seconds === 0 ? "Start" : formatDuration(seconds));
export const formatPercent = (fraction, digits = 0) => (fraction === null || !Number.isFinite(fraction) ? "—" : `${(fraction * 100).toFixed(digits)}%`);

export const STATUS_LABELS = { "on-target": "On target", fast: "Too fast", slow: "Too slow", "not-reached": "Not reached" };

/** Read a number the way players write them: 1500, 1,500, 1.5K, 2.5e6, 3Qa. Returns NaN when unclear. */
export function parseNumber(text) {
  const match = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)$/i.exec(text.trim().replace(/(\d),(?=\d{3})/g, "$1"));
  if (!match) return NaN;
  const tier = SUFFIXES.findIndex((suffix) => suffix.toLowerCase() === match[2].toLowerCase());
  // Building "1.5e6" avoids the rounding error of multiplying 1.5 by 1e6 for awkward decimals.
  return tier < 0 ? NaN : tier === 0 ? Number(match[1]) : /e/i.test(match[1]) ? Number(match[1]) * 1000 ** tier : Number(`${match[1]}e${tier * 3}`);
}
