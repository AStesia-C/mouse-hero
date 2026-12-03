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
}

/** Validation field is intentionally not identical to live stages. */
export function validationStage(kind: "armor" | "mixed" | "capture" | "speed"): StageDef {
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

export function runValidation(template: Template, kind: "armor" | "mixed" | "capture" | "speed", seed: number): ValResult {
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
    notes.push("在纯铁壳靶场很漂亮，混编抽检却有点愣");
  }
  return { specialist, generalist, capture, casualties, crackTime, notes };
}

export function primaryKindsFromSamples(kinds: EnemyKind[]): "armor" | "speed" | "capture" {
  const score = { beetle: 0, slime: 0, frog: 0, wagon: 0 } as Record<EnemyKind, number>;
  for (const k of kinds) score[k] += 1;
  if ((score.slime ?? 0) + (score.wagon ?? 0) > (score.beetle ?? 0) + 0.5) return "speed";
  return "armor";
}

export function enemyHp(kind: EnemyKind): number {
  return ENEMY_DEFS[kind].hp;
}
