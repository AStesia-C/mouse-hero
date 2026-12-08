// Batch F check: the same reference swarm on cleared nodes at tide 1/2/3 (3 seeds each).
import { BattleSim } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate, referenceFlankSword } from "../src/sim/templates";

const ref = referenceFlankSword();
const SW = { ...ref, weights: { ...ref.weights, kite: 0.8, phalanx: 0.8, surround: 0.8, siege: 0.8, danger: 0.9, preSpread: 0.9 } };
for (const id of (process.argv[2] ?? "iron-hill-rematch,west-road,dusk-mix,bomb-greenhouse,crab-estuary,dusk-highland").split(",")) {
  const st = getStage(id);
  for (const tide of [1, 2, 3]) {
    const row: string[] = [];
    for (const k of [0, 1, 2]) {
      const sim = new BattleSim({ stage: st, tide, seed: st.seed + k * 7, headless: true, maxMice: 600, deploy: [
        { template: SW, count: 300 }, { template: stockTemplate("shield"), count: 80 },
        { template: stockTemplate("net"), count: 50 }, { template: stockTemplate("record"), count: 30 } ] });
      while (sim.outcome === "running") sim.step(1 / 20);
      const el = Object.entries(sim.stats.elites).map(([a, [n, d]]) => `${a}${d}/${n}`).join(",");
      row.push(`${sim.outcome[0]}${sim.stats.miceAlive}/${sim.time.toFixed(0)}s${el ? " [" + el + "]" : ""}${sim.stats.rockfalls ? ` 石${sim.stats.rockfalls}砸${sim.stats.rockHits}` : ""}`);
    }
    console.log(`${id.padEnd(18)} 潮${tide} ${row.join("  ")}`);
  }
}
