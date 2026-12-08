// Farming check: replay the richest nodes several times with a stock swarm and print what
// each run actually pays after the repeat discount. Infinite money would show as flat lines.
import { BattleSim } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate } from "../src/sim/templates";
import { newCampaign, bankLoot } from "../src/app/state";
import { deployCostFor } from "../src/app/lab";

const c = newCampaign();
for (const id of ["ant-pass", "west-road", "crab-estuary"]) {
  const st = getStage(id);
  const total = 460;
  const row: string[] = [];
  let net = 0;
  for (let run = 0; run < 6; run++) {
    const sim = new BattleSim({ stage: st, seed: st.seed + run, headless: true, maxMice: 600, deploy: [
      { template: stockTemplate("sword"), count: 300 }, { template: stockTemplate("shield"), count: 80 },
      { template: stockTemplate("net"), count: 50 }, { template: stockTemplate("record"), count: 30 } ] });
    while (sim.outcome === "running") sim.step(1 / 20);
    const cost = deployCostFor(c, total);
    const paid = bankLoot(c, id, sim.stats.cheeseLoot, sim.stats.biomassLoot);
    net += paid.cheese - cost;
    row.push(`${sim.outcome[0]} 奶${paid.cheese}-${cost} 生${paid.biomass} (${Math.round(paid.share * 100)}%)`);
  }
  console.log(`${id.padEnd(14)} ${row.join(" | ")}  六次净奶酪 ${net}`);
}
