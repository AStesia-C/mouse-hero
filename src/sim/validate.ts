import { BattleSim } from "./battle";
import { stockTemplate } from "./templates";
import type { EnemyKind, StageDef, Template, TemplateScores, TrainGoal } from "./types";
import { ENEMY_DEFS } from "./catalog";

export interface ValResult {
  id: string;
  specialist: number;
  generalist: number;
  capture: number;
  casualties: number;
  crackTime: number;
  rearRatio: number;
  poisonDeaths: number;
  killed: number;
  captured: number;
  time: number;
  notes: string[];
  field: ValField;
  blastDeaths: number;
  sweepDeaths: number;
  swarmDeaths: number;
  structures: number;
  structuresTotal: number;
  enemies: number;
  /** Lowest remaining hp fraction among large targets (1 = untouched). */
  largeHp: number;
  /** Affix fact counters from this run. */
  aff?: Record<string, number>;
}

export type ValField = "armor" | "mixed" | "capture" | "speed" | "blast" | "swarm" | "large" | "structure";

export const FIELD_LABEL: Record<ValField, string> = {
  armor: "纯铁壳",
  mixed: "混编抽检",
  capture: "活体拖拽",
  speed: "高速通道",
  blast: "爆囊温室",
  swarm: "蚁潮通道",
  large: "巨钳水槽",
  structure: "哨塔靶场",
};

/** Validation field is intentionally not identical to live stages. */
export function validationStage(kind: ValField): StageDef {
  const base = { blurb: "", objective: "", width: 1100, height: 720, suggestedTotal: 48, timeLimit: 16 };
  if (kind === "blast") {
    return { ...base, id: "val-blast", name: "验证场 · 爆囊温室", mode: "encounter", seed: 83, enemies: [{ kind: "bomber", count: 4, spread: 110 }] };
  }
  if (kind === "swarm") {
    return { ...base, id: "val-swarm", name: "验证场 · 蚁潮通道", mode: "encounter", seed: 87, enemies: [{ kind: "ant", count: 14, spread: 90 }] };
  }
  if (kind === "large") {
    return { ...base, id: "val-large", name: "验证场 · 巨钳水槽", mode: "encounter", seed: 89, timeLimit: 18, enemies: [{ kind: "crab", count: 1, spread: 10 }] };
  }
  if (kind === "structure") {
    return {
      ...base,
      id: "val-structure",
      name: "验证场 · 哨塔靶场",
      mode: "siege",
      seed: 91,
      timeLimit: 18,
      enemies: [
        { kind: "tower", count: 1, x: 860, y: 240, spread: 1 },
        { kind: "tower", count: 1, x: 860, y: 480, spread: 1 },
        { kind: "slime", count: 2, spread: 90, x: 620 },
      ],
    };
  }
  if (kind === "mixed") {
    return {
      id: "val-mixed",
      name: "验证场 · 混编抽检",
      mode: "encounter",
      blurb: "",
      objective: "",
      width: 1100,
      height: 720,
      seed: 77,
      enemies: [
        { kind: "beetle", count: 2, spread: 70 },
        { kind: "frog", count: 1, spread: 40 },
        { kind: "slime", count: 1, spread: 80 },
      ],
      suggestedTotal: 48,
      timeLimit: 16,
    };
  }
  if (kind === "capture") {
    return {
      id: "val-cap",
      name: "验证场 · 活体拖拽",
      mode: "capture",
      blurb: "",
      objective: "",
      width: 1100,
      height: 720,
      seed: 81,
      enemies: [
        { kind: "slime", count: 3, spread: 100 },
        { kind: "beetle", count: 1, spread: 40 },
      ],
      suggestedTotal: 40,
      captureGoal: 2,
      timeLimit: 16,
    };
  }
  if (kind === "speed") {
    return {
      id: "val-speed",
      name: "验证场 · 高速通道",
      mode: "encounter",
      blurb: "",
      objective: "",
      width: 1200,
      height: 700,
      seed: 99,
      enemies: [{ kind: "slime", count: 4, spread: 120 }],
      suggestedTotal: 40,
      timeLimit: 14,
    };
  }
  // Specialist field: almost pure iron shells — this is how overfitting happens.
  return {
    id: "val-armor",
    name: "验证场 · 纯铁壳",
    mode: "encounter",
    blurb: "",
    objective: "",
    width: 1100,
    height: 720,
    seed: 71,
    enemies: [{ kind: "beetle", count: 3, spread: 80 }],
    suggestedTotal: 48,
    timeLimit: 16,
  };
}

export function runValidation(template: Template, kind: ValField, seed: number): ValResult {
  const stage = validationStage(kind);
  const mice = Math.min(48, stage.suggestedTotal);
  const support = supportFor(template);
  const sim = new BattleSim({
    stage,
    seed,
    headless: true,
    maxMice: mice + 16,
    deploy: [
      { template, count: Math.round(mice * 0.72) },
      ...support,
    ],
  });
  const dt = 1 / 18;
  const limit = stage.timeLimit;
  let crackTime = limit;
  while (sim.outcome === "running" && sim.time < limit) {
    sim.step(dt);
    if (crackTime === limit && sim.enemies.some((e) => e.cracked)) crackTime = sim.time;
  }
  const st = sim.stats;
  const start = st.miceStart || 1;
  const survive = st.miceAlive / start;
  const killed = st.enemiesKilled + st.captured;
  const rearRatio = st.rearHits + st.frontHits > 0 ? st.rearHits / (st.rearHits + st.frontHits) : 0;
  const timeScore = 1 - Math.min(1, sim.time / limit);
  const casualtyScore = survive;
  const killScore = killed / Math.max(1, st.enemiesStart);

  let specialist = 0;
  let generalist = 0;
  let capture = 0;
  if (kind === "armor") {
    specialist = killScore * 0.5 + rearRatio * 0.3 + casualtyScore * 0.12 + timeScore * 0.08;
    if (crackTime < limit) specialist += 0.06;
  } else if (kind === "mixed") {
    generalist = killScore * 0.45 + casualtyScore * 0.3 + (1 - Math.min(1, st.poisonDeaths / 12)) * 0.25;
  } else if (kind === "capture") {
    capture = Math.min(1, st.captured / Math.max(1, stage.captureGoal ?? 2)) * 0.7 + casualtyScore * 0.15;
    if (st.enemiesKilled > st.captured) capture -= 0.15;
    capture = Math.max(0, capture);
  } else if (kind === "blast") {
    specialist = killScore * 0.35 + casualtyScore * 0.3 + (1 - Math.min(1, st.blastDeaths / (start * 0.5))) * 0.35;
  } else if (kind === "swarm") {
    specialist = killScore * 0.4 + casualtyScore * 0.25 + (1 - Math.min(1, st.swarmDeaths / (start * 0.5))) * 0.35;
  } else if (kind === "large") {
    specialist = killScore * 0.45 + casualtyScore * 0.2 + (1 - Math.min(1, st.sweepDeaths / (start * 0.5))) * 0.25 + timeScore * 0.1;
  } else if (kind === "structure") {
    const s = st.structuresTotal > 0 ? st.structuresDestroyed / st.structuresTotal : 0;
    specialist = s * 0.55 + casualtyScore * 0.2 + timeScore * 0.25;
  } else {
    specialist = killScore * 0.4 + timeScore * 0.2;
    generalist = killScore * 0.3;
  }

  const notes: string[] = [];
  if (kind === "armor" && rearRatio < 0.2 && killScore < 0.5) notes.push("仍在正面耗牙齿");
  if (kind === "armor" && rearRatio > 0.55) notes.push("绕背路径清晰");
  if (kind === "mixed" && st.poisonDeaths > 8) notes.push("毒雾里没有散开");
  if (kind === "capture" && st.enemiesKilled > st.captured) notes.push("下手太死，活体不够");
  if (kind === "speed" && killScore < 0.4) notes.push("追着影子跑");
  if (kind === "blast" && st.blastDeaths > start * 0.3) notes.push("爆炸前没有散开");
  if (kind === "blast" && st.blastDeaths < start * 0.08) notes.push("引信一亮就退");
  if (kind === "swarm" && st.swarmDeaths > start * 0.3) notes.push("落单的被蚁群分食");
  if (kind === "large" && st.sweepDeaths > start * 0.25) notes.push("在钳子前排队");
  if (kind === "structure" && st.structuresDestroyed < st.structuresTotal) notes.push("哨塔没拆完");

  return {
    id: template.id,
    specialist,
    generalist,
    capture,
    casualties: 1 - survive,
    crackTime,
    rearRatio,
    poisonDeaths: st.poisonDeaths,
    killed,
    captured: st.captured,
    time: sim.time,
    notes,
    field: kind,
    blastDeaths: st.blastDeaths,
    sweepDeaths: st.sweepDeaths,
    swarmDeaths: st.swarmDeaths,
    structures: st.structuresDestroyed,
    structuresTotal: st.structuresTotal,
    enemies: st.enemiesStart,
    aff: { ...st.aff },
    largeHp: sim.enemies.filter((e) => e.traits.large > 0.5).reduce((m, e) => Math.min(m, e.alive ? e.hp / e.maxHp : 0), 1),
  };
}

function supportFor(template: Template): { template: Template; count: number }[] {
  // Always sprinkle a little stock support so a sword batch can still show flanking,
  // and a net batch has a few swords.
  if (template.role === "sword") {
    return [
      { template: stockTemplate("shield"), count: 8 },
      { template: stockTemplate("net"), count: 4 },
    ];
  }
  if (template.role === "net") {
    return [
      { template: stockTemplate("sword"), count: 8 },
      { template: stockTemplate("shield"), count: 4 },
    ];
  }
  if (template.role === "shield") {
    return [{ template: stockTemplate("sword"), count: 10 }];
  }
  return [
    { template: stockTemplate("sword"), count: 8 },
    { template: stockTemplate("shield"), count: 4 },
  ];
}

export function combineScores(
  a: ValResult | undefined,
  b: ValResult | undefined,
  c: ValResult | undefined,
  goal: TrainGoal,
): TemplateScores {
  const specialist = a?.specialist ?? 0;
  const generalist = b?.generalist ?? a?.generalist ?? 0;
  const capture = c?.capture ?? 0;
  const casualties = a?.casualties ?? 0;
  const crackTime = a?.crackTime ?? 99;
  const notes = [...(a?.notes ?? []), ...(b?.notes ?? []), ...(c?.notes ?? [])];
  if (goal === "specialize" && specialist > 0.7 && generalist < 0.35 && b) {
    notes.push(`在${FIELD_LABEL[a?.field ?? "armor"]}靶场很漂亮，混编抽检却有点愣`);
  }
  return { specialist, generalist, capture, casualties, crackTime, notes };
}

/** Which validation field a sample mix is mostly about. */
export function primaryKindsFromSamples(kinds: EnemyKind[], allowed?: ValField[]): ValField {
  const score: Partial<Record<EnemyKind, number>> = {};
  for (const k of kinds) score[k] = (score[k] ?? 0) + 1;
  const g = (k: EnemyKind) => score[k] ?? 0;
  const cand: [ValField, number][] = [
    ["armor", g("beetle") + g("queen") + g("frog") * 0.4 + 0.5],
    ["speed", g("slime") + g("wagon")],
    ["blast", g("bomber")],
    ["swarm", g("ant")],
    ["large", g("crab")],
    ["structure", g("tower")],
  ];
  cand.sort((a, b) => b[1] - a[1]);
  for (const [f] of cand) {
    if (!allowed || allowed.includes(f)) return f;
  }
  return "armor";
}

export function enemyHp(kind: EnemyKind): number {
  return ENEMY_DEFS[kind].hp;
}
