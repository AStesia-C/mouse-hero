// Batch F2 check: each combo pair on a sword swarm; does the combined effect actually fire?
import { BattleSim } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate } from "../src/sim/templates";
import { AFFIX_BY_ID, SYNERGIES } from "../src/sim/affixes";

const stageFor: Record<string, string> = { "seam-relay": "iron-hill-rematch", "slip-run": "ant-pass", "iron-pincer": "crab-estuary", "clean-lung": "spore-watch", "dinner-thought": "dusk-mix", "scream-bomb": "bomb-greenhouse" };
for (const syn of SYNERGIES) {
  const st = getStage(stageFor[syn.id] ?? "dusk-mix");
  const base = stockTemplate("sword");
  const t = { ...base, id: "combo-" + syn.id, mutations: syn.pair.map((id) => ({ ...AFFIX_BY_ID[id]! })) };
  const sim = new BattleSim({ stage: st, seed: st.seed, headless: true, maxMice: 600, deploy: [{ template: t as typeof base, count: 300 }, { template: stockTemplate("shield"), count: 80 }] });
  while (sim.outcome === "running") sim.step(1 / 20);
  console.log(`${syn.name.padEnd(6)} ${st.name}  触发 ${sim.stats.syn[syn.id] ?? 0}  ${sim.outcome}`);
}
