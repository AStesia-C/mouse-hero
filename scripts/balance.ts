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


console.log("\n=== portrayal samples ===");
const seeds = [2026, 7, 99, 2024, 31415, 888];
let brandHits = 0;
let nameCollisions = 0;
const bannedEnd: string[] = [];
for (const seed of seeds) {
  const scfg = { ...cfg, count: 32, seed, serial: seed % 50 };
  const scands = generateCandidates(scfg);
  const sout = evaluateCandidates(scfg, scands);
  const sreport = buildReport(scfg, sout, scfg.serial);
  const names = sout.candidates.map((c) => c.template.name);
  const uniq = new Set(names);
  if (uniq.size !== names.length) {
    nameCollisions++;
    console.log(`  COLLISION seed=${seed}`);
  }
  for (const n of names) {
    if (/开罐礼仪型|钳形志愿兵|恐壳症携带者|锅盖通缉犯/.test(n)) brandHits++;
    if (/[型者官班]$/.test(n) || /「[^」]*[型者官班]」$/.test(n)) bannedEnd.push(n);
  }
  const m = sreport.mutants[0];
  console.log(`--- seed ${seed}  batch=${sreport.batchName} ---`);
  console.log(`  首选  ${sreport.best.name}`);
  console.log(`        评语：${sreport.best.behavior}`);
  if (sreport.best.risk) console.log(`        风险：${sreport.best.risk}`);
  if (sreport.runnerUp) {
    console.log(`  备选  ${sreport.runnerUp.name}`);
    console.log(`        评语：${sreport.runnerUp.behavior}`);
  }
  if (m) {
    console.log(`  变异  ${m.name}`);
    console.log(`        评语：${m.behavior}`);
  } else {
    console.log("  变异  （本炉未单列）");
  }
  console.log(`  废弃  ${sreport.cull.join(" / ")}`);
}

const fullCfg = { ...cfg, count: 192, seed: 4242, serial: 3 };
const t1 = Date.now();
const fc = generateCandidates(fullCfg);
const fo = evaluateCandidates(fullCfg, fc);
const fr = buildReport(fullCfg, fo, 3);
const fnames = fo.candidates.map((c) => c.template.name);
const funiq = new Set(fnames);
const nick = fnames.filter((n) => n.includes("「")).length;
const plain = fnames.length - nick;
console.log(`\n--- full batch 192 in ${Date.now() - t1}ms  ${fr.batchName} ---`);
console.log(`  unique ${funiq.size}/${fnames.length}  nicknames=${nick}  numbered=${plain}`);
const plains = fo.candidates.filter((c) => !c.template.name.includes("「")).slice(0, 5);
for (const c of plains) {
  console.log(`  平名  ${c.template.name}`);
  if (c.template.notes) console.log(`        评语：${c.template.notes}`);
}
console.log(`  首选  ${fr.best.name}`);
console.log(`        评语：${fr.best.behavior}`);
if (fr.best.risk) console.log(`        风险：${fr.best.risk}`);
if (fr.runnerUp) {
  console.log(`  备选  ${fr.runnerUp.name}`);
  console.log(`        评语：${fr.runnerUp.behavior}`);
}
for (const m of fr.mutants) {
  console.log(`  变异  ${m.name}`);
  console.log(`        评语：${m.behavior}`);
}
console.log(`  推荐  ${fr.recommendation}`);
console.log(`  风险  ${fr.riskNote}`);
console.log(`  废弃  ${fr.cull.join(" / ")}`);
if (fnames.some((n) => /开罐礼仪型|钳形志愿兵|恐壳症携带者|锅盖通缉犯/.test(n))) {
  brandHits++;
  console.log("  BRAND NAME IN FULL BATCH");
}
if (funiq.size !== fnames.length) {
  nameCollisions++;
  console.log("  COLLISION IN FULL BATCH");
}
for (const n of fnames) {
  if (/[型者官班]$/.test(n) || /「[^」]*[型者官班]」$/.test(n)) bannedEnd.push(n);
}
console.log(`\nchecks: brandHits=${brandHits} collisions=${nameCollisions} bannedEndings=${bannedEnd.length}`);
if (bannedEnd.length) console.log("  banned:", bannedEnd.slice(0, 8).join(" | "));
