/** Print random scenarios with this engine's results, one JSON object per line. */
import { compileModel } from "../src/engine/economy.js";
import { runTrial } from "../src/engine/trial.js";
import { loadScenario } from "../src/model/schema.js";
import { EXAMPLES, randomScenario, readExample } from "../tests/helpers.js";

const count = Number(process.argv[2] ?? 300);
const inputs = [...EXAMPLES.map(readExample), ...Array.from({ length: count }, (_, i) => randomScenario(i + 1))];
const lines = inputs.map((input) => {
  const { scenario } = loadScenario(input);
  // Randomness is checked by the JavaScript tests. This compares the rules.
  Object.assign(scenario.player, { playerVariation: 0, incomeNoise: 0 });
  scenario.player.activity.sessionVariation = 0;
  const r = runTrial(compileModel(scenario), 1);
  const { cash, earned, played, rebirths, owned, upgrades, employees, machines, skills, milestones, rebirthTimes, ledger, shortage, eventCount } = r;
  return JSON.stringify({ scenario, result: { cash, earned, played, rebirths, owned, upgrades, employees, machines, skills, milestones, rebirthTimes, ledger, shortage, eventCount } });
});
process.stdout.write(lines.join("\n") + "\n");
