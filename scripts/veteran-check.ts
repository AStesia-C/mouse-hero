// Batch D2 check: which mouse (if any) stands out per battle, its title, and a captain's fate.
import { BattleSim } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate, referenceFlankSword } from "../src/sim/templates";
import { pickVeteran, foldCaptain, type Veteran } from "../src/sim/veterans";

const ref = referenceFlankSword();
let vet: Veteran | null = null;
let serial = 1;
for (const id of ["iron-hill", "iron-hill-rematch", "catch-pasture", "west-road", "dusk-mix", "bomb-greenhouse", "ant-pass", "crab-estuary", "dusk-highland", "queen-nest"]) {
  const st = getStage(id);
  const deploy = [
    { template: id === "iron-hill" ? stockTemplate("sword") : ref, count: 300, captain: vet && vet.alive && vet.role === "sword" ? { id: vet.id, battles: vet.battles } : undefined },
    { template: stockTemplate("shield"), count: 80 },
    { template: stockTemplate("net"), count: 50 },
    { template: stockTemplate("record"), count: 30 },
  ];
  const sim = new BattleSim({ stage: st, deploy, seed: st.seed, headless: true, maxMice: 600 });
  while (sim.outcome === "running") sim.step(1 / 20);
  const fresh = pickVeteran(sim, st.name, () => "剑", serial++);
  let capLine = "";
  if (vet && sim.captainId >= 0) {
    vet = foldCaptain(vet, sim, st.name);
    capLine = ` | 队长「${vet.title}」${vet.alive ? "回营" : "阵亡：" + vet.fell} 助攻${sim.stats.captainAssists}`;
    if (!vet.alive) vet = null;
  }
  if (!vet && fresh) vet = fresh;
  console.log(`${id.padEnd(18)} ${sim.outcome.padEnd(8)} 新老兵 ${fresh ? `「${fresh.title}」${fresh.log[0]}` : "无"}${capLine}`);
}
