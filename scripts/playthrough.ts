// Headless "player" campaign run: fight → train on what came back → save best →
// deploy → upgrade facilities when affordable. Uses the real game rules
// (decay, consumption, costs, unlocks). Reports attempts and economy per node.
import { BattleSim, type DeployGroup } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate } from "../src/sim/templates";
import { generateCandidates, evaluateCandidates } from "../src/sim/training";
import { buildReport } from "../src/sim/report";
import { stacksFromBattle } from "../src/sim/samples";
import { newCampaign, addSamples, recordResult, refreshUnlocks, bankLoot } from "../src/app/state";
import { allowedFields, consumeSamples, decayLibrary, deployCostFor, maxMice, purchases, upgrade, upgradeCost, recordBestiary, archiveSize, type FacilityId } from "../src/app/lab";
import { CAMPAIGN } from "../src/sim/campaign";
import type { EnemyKind, Template } from "../src/sim/types";

let c = newCampaign();
const seedBase = Number(process.argv[2] ?? 1);
let battles = 0;
let trains = 0;
const log: string[] = [];
const curve: string[] = [];

function fight(stageId: string, deploy: DeployGroup[], seed: number) {
  const st = getStage(stageId);
  const total = deploy.reduce((s, g) => s + g.count, 0);
  if (!st.tutorialLoss) {
    c.cheese -= deployCostFor(c, total);
    decayLibrary(c);
    c.sorties++;
  }
  const sim = new BattleSim({ stage: st, deploy, seed, headless: true, maxMice: 600 });
  while (sim.outcome === "running") sim.step(1 / 20);
  battles++;
  const kinds = [...new Set(sim.enemies.map((e) => e.kind))];
  c = addSamples(c, stacksFromBattle(st, sim.stats, kinds));
  bankLoot(c, stageId, sim.stats.cheeseLoot, sim.stats.biomassLoot);
  recordBestiary(c, st.name, sim.enemies.map((e) => ({ kind: e.kind, rare: e.rare })), sim.stats.byKind, sim.stats.rareKinds, sim.stats.bossKilled);
  if (stageId === "iron-hill") c.flags.firstBattleDone = true;
  if (stageId === "iron-hill-rematch" && sim.outcome === "victory") c.flags.rematchDone = true;
  const reward = recordResult(c, stageId, sim.outcome === "victory");
  return { sim, reward };
}

function train(enemies: EnemyKind[], goal: "specialize" | "generalize" | "capture", role: Template["role"] = "sword"): Template | null {
  const samples = c.library.filter((s) => enemies.includes(s.enemy));
  if (!samples.length) return null;
  const base = c.archive.find((t) => t && t.role === role) ?? stockTemplate(role);
  const cfg = { base, samples, goal, highRisk: false, count: 128, seed: 1000 + trains * 7 + seedBase, serial: c.serial, fields: allowedFields(c) };
  consumeSamples(c, samples);
  const out = evaluateCandidates(cfg, generateCandidates(cfg));
  const rep = buildReport(cfg, out, c.serial);
  c.serial++;
  trains++;
  const best = out.candidates[0]!.template;
  const idx = c.archive.findIndex((t) => t && t.role === role);
  const slot = idx >= 0 ? idx : c.archive.findIndex((t) => !t);
  if (slot >= 0) c.archive[slot] = best;
  c.flags.firstTrainDone = true;
  log.push(`    train[${enemies.join("+")}/${goal}] → ${rep.best.name} 词条:${best.mutations.map((m) => m.name).join("、") || "无"}`);
  return best;
}

function deploy(): DeployGroup[] {
  const total = maxMice(c) - 20;
  const sw = c.archive.find((t) => t && t.role === "sword") ?? stockTemplate("sword");
  const net = c.archive.find((t) => t && t.role === "net") ?? stockTemplate("net");
  return [
    { template: sw, count: Math.round(total * 0.65) },
    { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
    { template: net, count: Math.round(total * 0.1) },
    { template: stockTemplate("record"), count: Math.round(total * 0.07) },
  ];
}

function tryUpgrades() {
  const order: FacilityId[] = ["field", "field", "cold", "furnace", "workshop", "archive"];
  for (const f of order) {
    const cost = upgradeCost(c, f);
    if (cost && c.cheese - cost.cheese >= 60 && c.biomass >= cost.biomass) {
      upgrade(c, f);
      log.push(`    升级 ${f} → ${c.lab[f]}`);
    }
  }
}

const KINDS: Record<string, EnemyKind[]> = {};
for (const n of CAMPAIGN) KINDS[n.id] = [...new Set(getStage(n.id).enemies.map((e) => e.kind))];

fight("iron-hill", deploy(), 11);
train(["beetle"], "specialize");
refreshUnlocks(c);
const order = ["iron-hill-rematch", "catch-pasture", "west-road", "dusk-mix", "gold-hunt", "bomb-greenhouse", "ant-pass", "crab-estuary", "spore-watch", "dusk-highland", "queen-nest"];
for (const id of order) {
  let tries = 0;
  while (!c.cleared.includes(id) && tries < 5) {
    refreshUnlocks(c);
    if (!c.unlocked.includes(id)) { log.push(`  ${id} 未解锁`); break; }
    if (c.cheese < deployCostFor(c, maxMice(c))) { c.cheese += 30; log.push("    食堂救济 +30"); }
    tries++;
    const { sim, reward } = fight(id, deploy(), 100 + tries * 13 + seedBase);
    const s = sim.stats;
    log.push(`  ${id} 第${tries}次 ${sim.outcome} 存活${s.miceAlive}/${s.miceStart} t=${s.time.toFixed(0)} 奶酪${c.cheese} 生物质${c.biomass}${reward ? " 首通+" + reward.cheese : ""}`);
    if (!c.cleared.includes(id)) {
      const goal = getStage(id).mode === "capture" ? "capture" : KINDS[id]!.length > 2 ? "generalize" : "specialize";
      train(KINDS[id]!, goal, goal === "capture" ? "net" : "sword");
    }
    tryUpgrades();
  }
  curve.push(`${id}:${c.cheese}/${c.biomass}/升${purchases(c)}`);
}
console.log("经济曲线（节点:奶酪/生物质/已购升级）", curve.join("  "));
console.log(log.join("\n"));
console.log(`\n通关 ${c.cleared.length} 关，战斗 ${battles} 场，训练 ${trains} 炉；奶酪 ${c.cheese} 生物质 ${c.biomass}；设施 ${JSON.stringify(c.lab)}；档案 ${c.archive.filter(Boolean).length}/${archiveSize(c)}`);
console.log("图鉴", Object.entries(c.bestiary).map(([k, e]) => `${k}:${e.seen}/${e.killed}/${e.captured}/稀有${e.rareCaptured}`).join(" "));
console.log("样本库", c.library.map((s) => `${s.label}×${s.count}@${Math.round(s.quality * 100)}`).join("，"));
