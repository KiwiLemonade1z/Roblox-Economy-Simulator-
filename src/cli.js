import { readFile } from "node:fs/promises";
import { defaultConfig } from "./defaults.js";
import { simulate } from "./engine.js";
try {
  const scenario = process.argv.slice(2).find(arg => arg !== "--json");
  const config = scenario ? JSON.parse(await readFile(scenario,"utf8")) : defaultConfig;
  const result = simulate(config);
  if (process.argv.includes("--json")) console.log(JSON.stringify(result,null,2));
  else {
    const time = s => s == null ? "not reached" : (s/3600).toFixed(3) + " h";
    console.log("Scenario:",config.name,"· trials:",result.trials);
    console.log("First rebirth:",time(result.firstRebirth.median));
    console.table(result.business.map(b=>({business:b.name,median:time(b.median),reached:b.reached+"/"+b.total})));
    console.log("Median final cash:",result.finalCash.median,"· rebirths:",result.finalRebirths.median);
  }
} catch (error) { console.error(error.message); process.exitCode=1; }
