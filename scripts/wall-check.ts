// Batch G3 check: real battles feed records → challenge wall. A strong 460-mouse mix runs every node at
// tides 1..3 (one seed each); wins update tides/records exactly as the debrief does, then the wall settles.
import { BattleSim, type DeployGroup } from "../src/sim/battle";
import { getStage } from "../src/sim/stages";
import { CAMPAIGN } from "../src/sim/campaign";
import { stockTemplate, referenceFlankSword } from "../src/sim/templates";
import { newCampaign, migrate, serializeCampaign } from "../src/app/state";
import { CHALLENGES, recordWin, settleChallenges } from "../src/app/challenges";
const ref = referenceFlankSword();
const SW = { ...ref, weights: { ...ref.weights, kite: 0.8, phalanx: 0.8, surround: 0.8, siege: 0.8, danger: 0.9, preSpread: 0.9 } };
const deploy: DeployGroup[] = [
  { template: SW, count: 300 },
  { template: stockTemplate("shield"), count: 80 },
  { template: stockTemplate("net"), count: 50 },
  { template: stockTemplate("record"), count: 30 },
];
const c = newCampaign();
let sortie = 0;
for (const node of CAMPAIGN.filter((n) => n.kind !== "tutorial")) {
  const st = getStage(node.id);
  const row: string[] = [];
  for (const tide of [1, 2, 3]) {
    const sim = new BattleSim({ stage: st, deploy, seed: st.seed, headless: true, maxMice: 600, tide });
    while (sim.outcome === "running") sim.step(1 / 20);
    sortie++;
    const s = sim.stats;
    if (sim.outcome === "victory") {
      c.tides[node.id] = Math.max(c.tides[node.id] ?? 0, tide);
      recordWin(c, `${node.id}@${tide}`, s.miceAlive, s.miceStart, s.time);
    }
    const got = settleChallenges(c, `${st.name} 潮${tide} · 第 ${sortie} 次`).map((ch) => `★${ch.title}`);
    row.push(`t${tide}:${sim.outcome[0]}${s.miceAlive}/${s.miceStart} ${s.time.toFixed(0)}s`, ...got);
  }
  console.log(node.id.padEnd(18), row.join("  "));
}
console.log("---");
for (const ch of CHALLENGES) { const [a, b] = ch.progress(c); console.log(`${c.challenges[ch.id] ? "✓" : " "} ${ch.title.padEnd(6)} ${a}/${b}  ${c.challenges[ch.id] ?? ""}`); }
console.log("cheese from wall:", c.cheese - newCampaign().cheese);
// Round-trip through the save path: records/challenges survive, junk is dropped.
const back = migrate(JSON.parse(serializeCampaign(c)).c);
const ok = JSON.stringify(back.records) === JSON.stringify(c.records) && JSON.stringify(back.challenges) === JSON.stringify(c.challenges);
const junk = migrate({ ...JSON.parse(serializeCampaign(c)).c, records: { "x@1": 5, "west-road@1": { wins: -3, bestAlive: 9e9, fastest: "a", flawless: null } }, challenges: { a: 3, b: "ok" } } as never);
console.log("roundtrip:", ok, "junk→", JSON.stringify(junk.records), JSON.stringify(junk.challenges));
