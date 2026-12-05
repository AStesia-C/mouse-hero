/** Headless pair-overlap + enemy-penetration metric for crowding quality. */
import { BattleSim } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate, referenceFlankSword } from "../src/sim/templates";

function deploy(field: string | undefined, total: number) {
  const sword = field ? { ...referenceFlankSword(), weights: { ...referenceFlankSword().weights, ...(field === "large" ? { surround: 1.3 } : field === "armor" ? {} : { surround: 0.8, kite: 0.8 }) } } : stockTemplate("sword");
  if (field === "armor") {
    const t = referenceFlankSword();
    return [
      { template: t, count: Math.round(total * 0.65) },
      { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
      { template: stockTemplate("net"), count: Math.round(total * 0.1) },
      { template: stockTemplate("record"), count: Math.round(total * 0.07) },
    ];
  }
  return [
    { template: field === "large" ? { ...referenceFlankSword(), weights: { ...referenceFlankSword().weights, surround: 1.35, flank: 0.9 } } : referenceFlankSword(), count: Math.round(total * 0.65) },
    { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
    { template: stockTemplate("net"), count: Math.round(total * 0.1) },
    { template: stockTemplate("record"), count: Math.round(total * 0.07) },
  ];
}

function sample(sim: BattleSim, thresh = 12) {
  const live = sim.mice.filter((m) => m.alive);
  let pairs = 0;
  let near = 0;
  const t2 = thresh * thresh;
  for (let i = 0; i < live.length; i++) {
    const a = live[i]!;
    for (let j = i + 1; j < live.length; j++) {
      const b = live[j]!;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d2 = dx * dx + dy * dy;
      if (d2 > 48 * 48) continue;
      near++;
      if (d2 < t2) pairs++;
    }
  }
  let inside = 0;
  for (const m of live) {
    for (const e of sim.enemies) {
      if (!e.alive || e.structure) continue;
      const dx = m.x - e.x, dy = m.y - e.y;
      if (dx * dx + dy * dy < (e.radius * 0.9) ** 2) inside++;
    }
  }
  // mean nearest-neighbor distance among live mice (sample 80)
  let nnSum = 0, nnN = 0;
  const step = Math.max(1, Math.floor(live.length / 80));
  for (let i = 0; i < live.length; i += step) {
    const a = live[i]!;
    let best = 1e9;
    for (let j = 0; j < live.length; j++) {
      if (j === i) continue;
      const b = live[j]!;
      const d2 = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
      if (d2 < best) best = d2;
    }
    if (best < 1e9) { nnSum += Math.sqrt(best); nnN++; }
  }
  return { live: live.length, pairs12: pairs, nearPairs: near, insideEnemy: inside, meanNN: nnN ? nnSum / nnN : 0 };
}

function run(stageId: string, field: string | undefined, at: number[]) {
  const st = getStage(stageId);
  const sim = new BattleSim({ stage: st, deploy: deploy(field, st.suggestedTotal), seed: st.seed + 7, headless: true, maxMice: 600 });
  const marks = new Set(at);
  const out: string[] = [];
  while (sim.outcome === "running" && sim.time < Math.max(...at) + 0.05) {
    sim.step(1 / 20);
    for (const t of [...marks]) {
      if (sim.time >= t) {
        const s = sample(sim);
        out.push(`${stageId} t=${t} live=${s.live} pairs<12=${s.pairs12} near=${s.nearPairs} insideEnemy=${s.insideEnemy} meanNN=${s.meanNN.toFixed(2)}`);
        marks.delete(t);
      }
    }
  }
  return out;
}

for (const line of [
  ...run("iron-hill-rematch", "armor", [8, 14]),
  ...run("crab-estuary", "large", [16, 28]),
  ...run("queen-nest", "armor", [20, 40]),
  ...run("ant-pass", "armor", [10]),
]) console.log(line);
