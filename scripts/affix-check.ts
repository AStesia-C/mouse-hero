// Affix sanity: training distribution with catalysts, generational inheritance,
// and each affix's real counters in a battle.
import { BattleSim } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate, referenceFlankSword, cloneTemplate } from "../src/sim/templates";
import { generateCandidates, evaluateCandidates } from "../src/sim/training";
import { buildReport } from "../src/sim/report";
import { makeStack, makeRareStack } from "../src/sim/samples";
import { AFFIXES, AFFIX_BY_ID, toMutation } from "../src/sim/affixes";
import type { Template } from "../src/sim/types";

const samples = [
  makeStack("beetle", "failure", 80, 0.62, "iron-hill"),
  makeStack("beetle", "combat", 40, 0.45, "iron-hill"),
  makeRareStack("beetle", 1, "gold-hunt"),
  makeRareStack("slime", 2, "gold-hunt"),
];
let base: Template = stockTemplate("sword");
for (let gen = 1; gen <= 3; gen++) {
  const cfg = { base, samples, goal: "specialize" as const, highRisk: true, count: 64, seed: 100 + gen, serial: gen };
  const c = generateCandidates(cfg);
  const out = evaluateCandidates(cfg, c);
  const rep = buildReport(cfg, out, gen);
  const dist: Record<string, number> = {};
  for (const t of c) for (const m of t.mutations) dist[m.name] = (dist[m.name] ?? 0) + 1;
  console.log(`gen ${gen} base=${base.name} affixes=${JSON.stringify(dist)}`);
  console.log(`  best ${rep.best.name} | ${rep.best.lines.join(" / ")}`);
  console.log(`  评语 ${rep.best.behavior}`);
  for (const m of rep.mutants) console.log(`  变异 ${m.name} | ${m.behavior} | ${m.risk ?? ""}`);
  base = out.candidates[0]!.template;
  console.log(`  lineage ${JSON.stringify(base.lineage)} gen=${base.generation} muts=${base.mutations.map((m) => m.name)}`);
}

console.log("\n=== per-affix battle counters ===");
const stages = ["dusk-highland", "crab-estuary", "west-road", "bomb-greenhouse"];
for (const a of AFFIXES) {
  const t = cloneTemplate(referenceFlankSword(), { mutations: [toMutation(a)] });
  const res: string[] = [];
  for (const sid of stages) {
    const sim = new BattleSim({ stage: getStage(sid), seed: 7, headless: true, deploy: [{ template: t, count: 300 }, { template: stockTemplate("shield"), count: 80 }, { template: stockTemplate("net"), count: 60 }] });
    while (sim.outcome === "running") sim.step(1 / 30);
    res.push(`${sid}:${sim.outcome[0]}${sim.stats.miceAlive} ${Math.round(sim.stats.aff[a.id] ?? 0)}`);
  }
  console.log(`${a.name.padEnd(6, "　")} ${res.join("  ")}`);
}
const base0: string[] = [];
for (const sid of stages) {
  const sim = new BattleSim({ stage: getStage(sid), seed: 7, headless: true, deploy: [{ template: referenceFlankSword(), count: 300 }, { template: stockTemplate("shield"), count: 80 }, { template: stockTemplate("net"), count: 60 }] });
  while (sim.outcome === "running") sim.step(1 / 30);
  base0.push(`${sid}:${sim.outcome[0]}${sim.stats.miceAlive}`);
}
console.log(`（无词条） ${base0.join("  ")}`);
void AFFIX_BY_ID;
