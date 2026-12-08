// Batch D check: same swarm, different posts, three seeds per layout. Prints outcome / survivors / time.
import { BattleSim, type DeployGroup, type Post } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate, referenceFlankSword } from "../src/sim/templates";
const ref = referenceFlankSword();
const SW = { ...ref, weights: { ...ref.weights, kite: 0.8, phalanx: 0.8, surround: 0.8, siege: 0.8, danger: 0.9, preSpread: 0.9 } };

function mix(p: Partial<Record<"sword" | "sword2" | "shield" | "net" | "record", Post>>): DeployGroup[] {
  return [
    { template: SW, count: 200, post: p.sword ?? "auto" },
    { template: SW, count: 100, post: p.sword2 ?? "auto" },
    { template: stockTemplate("shield"), count: 80, post: p.shield ?? "auto" },
    { template: stockTemplate("net"), count: 50, post: p.net ?? "auto" },
    { template: stockTemplate("record"), count: 30, post: p.record ?? "auto" },
  ];
}
const layouts: [string, Parameters<typeof mix>[0]][] = [
  ["全自动", {}],
  ["盾先锋", { shield: "van" }],
  ["剑两翼", { sword: "wings" }],
  ["100剑预备", { sword2: "reserve" }],
  ["100剑拆塔", { sword2: "siege" }],
];
for (const id of (process.argv[2] ?? "west-road,ant-pass,spore-watch,dusk-highland").split(",")) {
  const st = getStage(id);
  for (const [name, p] of layouts) {
    const row: string[] = [];
    for (const k of [0, 1, 2]) {
      const sim = new BattleSim({ stage: st, deploy: mix(p), seed: st.seed + k * 7, headless: true, maxMice: 600 });
      while (sim.outcome === "running") sim.step(1 / 20);
      const razed = sim.stats.structuresDestroyed;
      row.push(`${sim.outcome[0]}${sim.stats.miceAlive}/${sim.time.toFixed(0)}s k${sim.stats.enemiesKilled}${razed ? " 塔" + razed : ""}${sim.stats.reserveAt >= 0 ? `(预${sim.stats.reserveAt}s ${sim.stats.reserveWhy})` : ""}`);
    }
    console.log(`${id.padEnd(14)} ${name.padEnd(8)} ${row.join("  ")}`);
  }
}
