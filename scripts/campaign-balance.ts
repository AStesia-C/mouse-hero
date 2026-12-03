import { BattleSim } from "../src/sim/battle";
import { STAGES } from "../src/sim/stages";
import { stockTemplate, referenceFlankSword } from "../src/sim/templates";
import type { Template, TraitKey } from "../src/sim/types";

type W = Partial<Template["weights"]>;
function spec(extra: W, adapt: Partial<Record<TraitKey, number>>): Template {
  const t = referenceFlankSword();
  return { ...t, weights: { ...t.weights, ...extra }, adapt: { ...t.adapt, ...adapt } };
}
function netSpec(): Template {
  const t = stockTemplate("net");
  return { ...t, id: "net-spec", weights: { ...t.weights, intercept: 1.2, capture: 1.0 }, adapt: { ...t.adapt, speed: 0.8, mobile: 0.7 } };
}

const SPECS: Record<string, Template> = {
  armor: referenceFlankSword(),
  blast: spec({ kite: 1.3 }, { blast: 1 }),
  swarm: spec({ phalanx: 1.3, cohesion: 0.9 }, { swarm: 1 }),
  large: spec({ surround: 1.3, kite: 0.3 }, { large: 1 }),
  structure: spec({ siege: 1.3 }, { structure: 1 }),
  mixed: spec({ kite: 0.8, phalanx: 0.8, surround: 0.8, siege: 0.8, danger: 0.9, preSpread: 0.9 }, { blast: 0.6, swarm: 0.6, large: 0.6, structure: 0.6, toxic: 0.5 }),
};
const PICK: Record<string, string> = {
  "bomb-greenhouse": "blast",
  "ant-pass": "swarm",
  "crab-estuary": "large",
  "spore-watch": "structure",
  "dusk-highland": "mixed",
  "queen-nest": "mixed",
};

function deploy(sword: Template, total: number, net = stockTemplate("net")) {
  return [
    { template: sword, count: Math.round(total * 0.65) },
    { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
    { template: net, count: Math.round(total * 0.1) },
    { template: stockTemplate("record"), count: Math.round(total * 0.07) },
  ];
}

const only = process.argv[2];
for (const st of STAGES) {
  if (only && st.id !== only) continue;
  const rows: [string, Template, Template?][] = [["stock", stockTemplate("sword")], ["armor", SPECS.armor!]];
  const k = PICK[st.id];
  if (k) rows.push([k, SPECS[k]!]);
  if (st.mode === "capture" || st.mode === "convoy") rows.push(["net+", SPECS.armor!, netSpec()]);
  for (const [label, sw, net] of rows) {
    const res: string[] = [];
    for (const seed of [11, 23]) {
      const sim = new BattleSim({ stage: st, deploy: deploy(sw, st.suggestedTotal, net), seed, headless: true });
      const t0 = Date.now();
      while (sim.outcome === "running") sim.step(1 / 30);
      const s = sim.stats;
      res.push(
        `${sim.outcome[0]!.toUpperCase()} ${s.time.toFixed(0)}s ${s.miceAlive}/${s.miceStart} k${s.enemiesKilled} c${s.captured} ` +
          `bl${s.blastDeaths} sw${s.sweepDeaths} sm${s.swarmDeaths} po${s.poisonDeaths} tw${s.structuresDestroyed}/${s.structuresTotal}${s.bossKilled ? " BOSS" : ""} ${Date.now() - t0}ms`,
      );
    }
    console.log(`${st.id.padEnd(18)} ${label.padEnd(9)} ${res.join("  |  ")}`);
  }
}
