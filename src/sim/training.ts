import type {
  BoidWeights,
  MouseRole,
  Mutation,
  SampleStack,
  Template,
  TrainGoal,
  TraitVec,
} from "./types";
import { Rng, hashString } from "./rng";
import { clampTraits, clampWeights, copyTraits, copyWeights } from "./traits";
import { weightedTraits } from "./samples";
import { cloneTemplate, nextId, stockTemplate } from "./templates";
import { MUTATION_LIBRARY, candidateName } from "./flavor";
import { combineScores, primaryKindsFromSamples, runValidation } from "./validate";
import type { ValResult } from "./validate";

export interface TrainConfig {
  base: Template;
  samples: SampleStack[];
  goal: TrainGoal;
  highRisk: boolean;
  count: number;
  seed?: number;
  serial?: number;
}

export interface CandidateRecord {
  template: Template;
  armor?: ValResult;
  mixed?: ValResult;
  capture?: ValResult;
  score: number;
  rank: number;
}

export interface TrainOutput {
  batchId: string;
  seed: number;
  candidates: CandidateRecord[];
  elapsedMs: number;
}

export function generateCandidates(cfg: TrainConfig): Template[] {
  const rng = new Rng(cfg.seed ?? hashString(cfg.base.id + cfg.goal + String(cfg.count)));
  const target = weightedTraits(cfg.samples);
  const out: Template[] = [];
  for (let i = 0; i < cfg.count; i++) {
    out.push(mutateOne(cfg, target, rng, i));
  }
  return out;
}

function mutateOne(cfg: TrainConfig, target: TraitVec, rng: Rng, index: number): Template {
  const risk = cfg.highRisk ? 1.65 : 1;
  const goal = cfg.goal;
  const base = cfg.base;
  const adapt = copyTraits(base.adapt);
  const push = cfg.highRisk ? 0.85 : 0.7;
  adapt.armor += target.armor * push + rng.gaussian(0, 0.14 * risk);
  adapt.speed += target.speed * push + rng.gaussian(0, 0.14 * risk);
  adapt.soft += target.soft * push + rng.gaussian(0, 0.12 * risk);
  adapt.toxic += target.toxic * push + rng.gaussian(0, 0.12 * risk);
  adapt.mobile += target.mobile * push + rng.gaussian(0, 0.12 * risk);
  adapt.weakspot += target.weakspot * push + rng.gaussian(0, 0.14 * risk);
  // Failure samples about armor teach "don't bite the front"
  const failArmor = cfg.samples.some((s) => s.kind === "failure" && s.traits.armor > 0.5);
  if (failArmor) {
    adapt.armor += 0.12;
    adapt.weakspot += 0.1;
  }

  const w = copyWeights(base.weights);
  // Trait-driven behavior (this is the visible training effect)
  w.flank += adapt.armor * 0.9 + adapt.weakspot * 0.55 + rng.gaussian(0, 0.12 * risk);
  w.weakspot += adapt.weakspot * 0.8 + adapt.armor * 0.35 + rng.gaussian(0, 0.1 * risk);
  w.intercept += adapt.speed * 0.9 + adapt.mobile * 0.7 + rng.gaussian(0, 0.1 * risk);
  w.danger += adapt.toxic * 0.95 + rng.gaussian(0, 0.08 * risk);
  w.preSpread += adapt.toxic * 0.9 + rng.gaussian(0, 0.08 * risk);
  w.capture += goal === "capture" ? 0.55 : 0;
  w.capture += rng.gaussian(0, 0.08 * risk);

  if (goal === "specialize") {
    w.flank += 0.18;
    w.seek += 0.08;
    w.cohesion -= 0.05;
  } else if (goal === "generalize") {
    w.danger += 0.15;
    w.preSpread += 0.12;
    w.separation += 0.08;
    // soften extreme specialist spikes
    w.flank *= 0.88;
  } else {
    w.capture += 0.35;
    w.intercept += 0.15;
    w.seek -= 0.08;
  }

  const mutations: Mutation[] = [];
  const mutChance = cfg.highRisk ? 0.28 : 0.1;
  if (rng.chance(mutChance)) {
    const pool = MUTATION_LIBRARY.filter((m) => {
      if (m.id === "ethic-question") return rng.chance(0.2);
      return true;
    });
    const mut = { ...rng.pick(pool) };
    mutations.push(mut);
    applyMutation(w, adapt, mut);
  }

  // A few duds always exist so the report has a graveyard
  if (rng.chance(0.08 * risk)) {
    w.flank *= 0.2;
    w.weakspot *= 0.3;
    w.seek += 0.3;
  }

  const clampedA = clampTraits(adapt, 0, 1.45);
  const clampedW = clampWeights(w);
  const quality = guessQuality(clampedW, clampedA, mutations, base.role);

  return cloneTemplate(base, {
    id: nextId("c"),
    name: candidateName(base.role, quality, rng),
    generation: base.generation + 1,
    parentId: base.id,
    adapt: clampedA,
    weights: clampedW,
    mutations,
    origin: mutations.some((m) => m.kind === "weird") ? "mutant" : "trained",
    candidateIndex: index,
    notes: mutations[0]?.blurb,
  });
}

function applyMutation(w: BoidWeights, adapt: TraitVec, mut: Mutation): void {
  switch (mut.id) {
    case "sharp-spot":
      w.weakspot += 0.45;
      adapt.weakspot += 0.25;
      break;
    case "last-mark":
      w.weakspot += 0.15;
      w.cohesion += 0.1;
      break;
    case "auto-spread":
      w.preSpread += 0.55;
      w.danger += 0.4;
      w.separation += 0.2;
      break;
    case "lead-shot":
      w.intercept += 0.55;
      adapt.speed += 0.2;
      adapt.mobile += 0.15;
      break;
    case "lid-hunter":
      adapt.armor += 0.3;
      w.seek += 0.25;
      w.cohesion -= 0.15;
      break;
    case "shell-hate":
      adapt.armor += 0.4;
      w.flank += 0.3;
      w.seek += 0.3;
      w.alignment -= 0.4;
      w.cohesion -= 0.4;
      break;
    case "over-chase":
      w.intercept += 0.3;
      w.seek += 0.4;
      w.cohesion -= 0.35;
      w.alignment -= 0.2;
      break;
    case "shell-phobia":
      w.flank += 0.6;
      w.seek -= 0.25;
      adapt.armor -= 0.1;
      break;
    case "over-hold":
      w.capture += 0.6;
      w.seek -= 0.2;
      break;
    case "ethic-question":
      w.seek -= 0.15;
      w.alignment -= 0.1;
      break;
    case "only-iron":
      adapt.armor += 0.35;
      adapt.speed -= 0.2;
      adapt.toxic -= 0.25;
      adapt.soft -= 0.2;
      w.danger -= 0.15;
      w.flank += 0.2;
      break;
  }
}

function guessQuality(
  w: BoidWeights,
  a: TraitVec,
  mutations: Mutation[],
  role: MouseRole,
): "good" | "weird" | "poor" {
  if (mutations.some((m) => m.kind === "weird" || m.kind === "negative")) return "weird";
  if (role === "sword" && w.flank < 0.25 && a.armor < 0.3) return "poor";
  if (role === "net" && w.intercept < 0.25) return "poor";
  if (w.flank + w.intercept + w.danger + a.armor + a.speed + a.toxic < 0.6) return "poor";
  return "good";
}

/**
 * Evaluate a list of already-generated candidates.
 * Most run only on the specialist field; top and flagged mutants also run mixed / capture.
 */
export function evaluateCandidates(
  cfg: TrainConfig,
  candidates: Template[],
  onProgress?: (done: number, total: number, preview?: Template) => void,
): TrainOutput {
  const t0 = now();
  const seed = cfg.seed ?? hashString(cfg.base.id + "val");
  const primary = primaryKindsFromSamples(cfg.samples.map((s) => s.enemy));
  const records: CandidateRecord[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const tpl = candidates[i]!;
    const armor = runValidation(tpl, primary === "speed" ? "speed" : "armor", seed + i * 17);
    records.push({
      template: tpl,
      armor,
      score: 0,
      rank: 0,
    });
    if (onProgress && (i % 8 === 0 || i === candidates.length - 1)) {
      onProgress(i + 1, candidates.length);
    }
  }

  // Preliminary score to pick who gets extra tests
  for (const r of records) {
    r.score = prelimScore(r, cfg.goal);
  }
  records.sort((a, b) => b.score - a.score);

  const extraN = Math.min(24, Math.max(8, Math.round(candidates.length * 0.1)));
  for (let i = 0; i < records.length; i++) {
    const r = records[i]!;
    const isMut = r.template.mutations.length > 0 || r.template.origin === "mutant";
    if (i < extraN || isMut) {
      r.mixed = runValidation(r.template, "mixed", seed + 9000 + i);
      if (cfg.goal === "capture" || r.template.role === "net") {
        r.capture = runValidation(r.template, "capture", seed + 18000 + i);
      }
    }
    const combined = combineScores(r.armor, r.mixed, r.capture, cfg.goal);
    r.template.scores = combined;
    r.score = finalScore(r, cfg.goal);
  }

  records.sort((a, b) => b.score - a.score);
  records.forEach((r, i) => {
    r.rank = i + 1;
  });

  // Give the actual best a stable, readable name if it's a sword armor run
  const best = records[0];
  if (best && best.template.role === "sword" && (best.armor?.rearRatio ?? 0) > 0.35) {
    if (!best.template.mutations.some((m) => m.kind === "weird")) {
      best.template.name = "开罐礼仪型";
    }
  }

  return {
    batchId: nextId("batch"),
    seed,
    candidates: records,
    elapsedMs: now() - t0,
  };
}

function prelimScore(r: CandidateRecord, goal: TrainGoal): number {
  const a = r.armor;
  if (!a) return 0;
  if (goal === "specialize") return a.specialist * 0.8 + (1 - a.casualties) * 0.2;
  if (goal === "generalize") return a.specialist * 0.4 + (1 - a.casualties) * 0.3;
  return a.captured * 0.2 + a.specialist * 0.3;
}

function finalScore(r: CandidateRecord, goal: TrainGoal): number {
  const s = r.template.scores;
  if (!s) return prelimScore(r, goal);
  if (goal === "specialize") {
    return s.specialist * 0.72 + s.generalist * 0.1 + (1 - s.casualties) * 0.18;
  }
  if (goal === "generalize") {
    return s.generalist * 0.55 + s.specialist * 0.25 + (1 - s.casualties) * 0.2;
  }
  return s.capture * 0.65 + s.generalist * 0.15 + (1 - s.casualties) * 0.2;
}

function now(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

export function defaultTrainCount(): number {
  return 192;
}

export { stockTemplate };
