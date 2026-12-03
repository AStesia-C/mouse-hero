import { BattleSim } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate, referenceFlankSword } from "../src/sim/templates";
import { generateCandidates, evaluateCandidates, defaultTrainCount } from "../src/sim/training";
import { buildReport } from "../src/sim/report";
import { makeStack } from "../src/sim/samples";
import type { Template } from "../src/sim/types";

function deployStock(total = 460): { template: Template; count: number }[] {
  return [
    { template: stockTemplate("sword"), count: Math.round(total * 0.65) },
    { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
    { template: stockTemplate("net"), count: Math.round(total * 0.1) },
    { template: stockTemplate("record"), count: Math.round(total * 0.07) },
  ];
}

function deployTrained(total = 460): { template: Template; count: number }[] {
  return [
    { template: referenceFlankSword(), count: Math.round(total * 0.65) },
    { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
    { template: stockTemplate("net"), count: Math.round(total * 0.1) },
    { template: stockTemplate("record"), count: Math.round(total * 0.07) },
  ];
}

function run(label: string, deploy: { template: Template; count: number }[], stageId: string, seed = 1) {
  const stage = getStage(stageId);
  const sim = new BattleSim({ stage, deploy, seed, headless: true });
  const dt = 1 / 30;
  const t0 = Date.now();
  while (sim.outcome === "running") sim.step(dt);
  const ms = Date.now() - t0;
  const s = sim.stats;
  console.log(
    `${label}  outcome=${sim.outcome}  t=${s.time.toFixed(1)}s  mice=${s.miceAlive}/${s.miceStart}  ` +
      `kills=${s.enemiesKilled} cap=${s.captured} aliveE=${s.enemiesAlive} poison=${s.poisonDeaths}  front=${s.frontHits} rear=${s.rearHits}  ms=${ms}`,
  );
  return sim;
}

console.log("=== battle balance ===");
run("UNTRAINED iron-hill", deployStock(), "iron-hill", 11);
run("TRAINED   iron-hill-rematch", deployTrained(), "iron-hill-rematch", 11);
run("TRAINED   dusk-mix", deployTrained(), "dusk-mix", 22);

console.log("\n=== training microbatch ===");
const cfg = {
  base: stockTemplate("sword"),
  samples: [
    makeStack("beetle", "failure", 80, 0.62, "iron-hill"),
    makeStack("beetle", "combat", 40, 0.45, "iron-hill"),
  ],
  goal: "specialize" as const,
  highRisk: false,
  count: 32,
  seed: 2026,
  serial: 12,
};
const t0 = Date.now();
const cands = generateCandidates(cfg);
const out = evaluateCandidates(cfg, cands, (d, t) => {
  if (d === t || d % 16 === 0) console.log(`  validated ${d}/${t}`);
});
const report = buildReport(cfg, out, 12);
console.log(
  `trained ${cfg.count} in ${Date.now() - t0}ms (sim ${out.elapsedMs.toFixed(0)}ms). default would be ${defaultTrainCount()}`,
);
console.log(`best: #${report.best.index} ${report.best.name}  score=${report.best.score.toFixed(3)}`);
console.log("  " + report.best.lines.join("\n  "));
console.log("  behavior:", report.best.behavior);
console.log("  rec:", report.recommendation);
console.log("  risk:", report.riskNote);
console.log("  cull:", report.cull.join(" / "));
