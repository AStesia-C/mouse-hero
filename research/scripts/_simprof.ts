import { BattleSim } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { stockTemplate, referenceFlankSword } from "../src/sim/templates";
const names = ["rebuildHash", "updateMice", "resolveCrowding", "updateEnemies", "updateHazards", "refreshStats", "checkOutcome"];
const acc: Record<string, number> = {}; const calls: Record<string, number> = {};
for (const n of names) {
  const orig = (BattleSim.prototype as any)[n]; acc[n] = 0; calls[n] = 0;
  (BattleSim.prototype as any)[n] = function (...a: any[]) { const t = performance.now(); const r = orig.apply(this, a); acc[n]! += performance.now() - t; calls[n]!++; return r; };
}
function run(stageId: string, total: number, steps: number) {
  for (const n of names) { acc[n] = 0; calls[n] = 0; }
  const st = getStage(stageId);
  const deploy = [
    { template: referenceFlankSword(), count: Math.round(total * 0.65) },
    { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
    { template: stockTemplate("net"), count: Math.round(total * 0.1) },
    { template: stockTemplate("record"), count: Math.round(total * 0.07) },
  ];
  const sim = new BattleSim({ stage: st, seed: st.seed, deploy, maxMice: total });
  // warm
  for (let i = 0; i < 60; i++) sim.step(1 / 30);
  for (const n of names) { acc[n] = 0; calls[n] = 0; }
  const t0 = performance.now(); let n = 0;
  const per: number[] = [];
  for (; n < steps && sim.outcome === "running"; n++) { const a = performance.now(); sim.step(1 / 30); per.push(performance.now() - a); }
  const tot = performance.now() - t0;
  per.sort((a, b) => a - b);
  const row: any = { stage: stageId, mice: total, alive: sim.livingMice(), steps: n, avgMs: +(tot / n).toFixed(3), p95: +per[Math.floor(per.length * 0.95)]!.toFixed(3), max: +per[per.length - 1]!.toFixed(2) };
  for (const k of names) row[k] = +(acc[k]! / n).toFixed(3);
  console.log(JSON.stringify(row));
}
for (const [id, tot] of [["iron-hill", 500], ["iron-hill", 1000], ["iron-hill", 1500], ["iron-hill", 3000], ["ant-pass", 1000]] as const) run(id, tot, 240);
