import { simulate } from "./engine.js";
self.onmessage = ({ data }) => {
  try {
    const base = simulate(data.config);
    const comparison = data.compare == null ? null : simulate({ ...data.config, paidMultiplier: data.compare });
    self.postMessage({ base, comparison });
  } catch (error) { self.postMessage({ error: error.message }); }
};
