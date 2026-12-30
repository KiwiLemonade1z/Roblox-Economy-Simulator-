import { balance } from "./analysis/balance.js";
import { compareBranches, compareOffers } from "./analysis/compare.js";
import { simulate } from "./engine/simulate.js";

const TASKS = { simulate, balance, offers: compareOffers, branches: compareBranches };

self.onmessage = ({ data: { task, scenario, options } }) => {
  let lastReport = 0;
  const onProgress = (progress) => {
    const now = Date.now();
    if (now - lastReport < 60) return;
    lastReport = now;
    self.postMessage({ progress });
  };
  try {
    self.postMessage({ result: TASKS[task](scenario, { ...options, onProgress }) });
  } catch (error) {
    self.postMessage({ error: error.message, issues: error.issues ?? null });
  }
};
