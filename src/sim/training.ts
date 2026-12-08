import type {
  BoidWeights,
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
import { AFFIXES, AFFIX_BY_ID, MAX_AFFIXES, catalystAffix, conflictsWith, toMutation } from "./affixes";
import { combineScores, primaryKindsFromSamples, runValidation } from "./validate";
import type { ValField, ValResult } from "./validate";

export interface TrainConfig {
  base: Template;
  samples: SampleStack[];
  goal: TrainGoal;
  highRisk: boolean;
  count: number;
  seed?: number;
  serial?: number;
  /** Validation fields the lab has built; undefined = all. */
  fields?: ValField[];
  /**
   * 选课: which field is the main course (default: decided by the samples) and which
   * field the front-runners are spot-checked on (default: mixed).
   */
  course?: { primary?: ValField; check?: ValField };
}

/** Main validation field for a config (course choice wins when the lab has that field). */
export function primaryField(cfg: TrainConfig): ValField {
  const p = cfg.course?.primary;
  if (p && (!cfg.fields || cfg.fields.includes(p))) return p;
  return primaryKindsFromSamples(cfg.samples.map((s) => s.enemy), cfg.fields);
}

/** Spot-check field for the front-runners. */
export function checkField(cfg: TrainConfig): ValField {
  const c = cfg.course?.check;
  if (c && (!cfg.fields || cfg.fields.includes(c) || c === "mixed")) return c;
  return "mixed";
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
  const push = (cfg.highRisk ? 0.85 : 0.7) * (0.75 + 0.4 * sampleFreshness(cfg.samples));
  adapt.armor += target.armor * push + rng.gaussian(0, 0.14 * risk);
  adapt.speed += target.speed * push + rng.gaussian(0, 0.14 * risk);
  adapt.soft += target.soft * push + rng.gaussian(0, 0.12 * risk);
  adapt.toxic += target.toxic * push + rng.gaussian(0, 0.12 * risk);
  adapt.mobile += target.mobile * push + rng.gaussian(0, 0.12 * risk);
  adapt.weakspot += target.weakspot * push + rng.gaussian(0, 0.14 * risk);
  for (const k of ["blast", "large", "swarm", "structure"] as const) {
    if (target[k] > 0.02 || base.adapt[k] > 0.02) adapt[k] += target[k] * push + rng.gaussian(0, 0.12 * risk);
  }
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
  // New dimensions: each trait drives one visible formation habit.
  w.kite += adapt.blast * 1.05 + adapt.large * 0.2 + (adapt.blast > 0.05 ? rng.gaussian(0, 0.1 * risk) : 0);
  w.surround += adapt.large * 1.1 + (adapt.large > 0.05 ? rng.gaussian(0, 0.1 * risk) : 0);
  w.phalanx += adapt.swarm * 1.1 + (adapt.swarm > 0.05 ? rng.gaussian(0, 0.1 * risk) : 0);
  w.cohesion += adapt.swarm * 0.12;
  w.siege += adapt.structure * 1.15 + (adapt.structure > 0.05 ? rng.gaussian(0, 0.1 * risk) : 0);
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

  const { mutations, fresh } = rollAffixes(cfg, rng, w, adapt);

  // A few duds always exist so the report has a graveyard
  if (rng.chance(0.08 * risk)) {
    w.flank *= 0.2;
    w.weakspot *= 0.3;
    w.seek += 0.3;
  }

  const clampedA = clampTraits(adapt, 0, 1.45);
  const clampedW = clampWeights(w);
  return cloneTemplate(base, {
    id: nextId("c"),
    name: `#${index}`,
    generation: base.generation + 1,
    parentId: base.id,
    adapt: clampedA,
    weights: clampedW,
    mutations,
    fresh,
    lineage: lineageOf(base),
    fusedFrom: undefined,
    origin: mutations.some((m) => m.kind === "weird") ? "mutant" : "trained",
    candidateIndex: index,
    notes: (fresh.length ? AFFIX_BY_ID[fresh[0]!]?.blurb : undefined) ?? base.notes,
    trainedOn: [...new Set([...(base.trainedOn ?? []), ...cfg.samples.map((s) => s.enemy)])],
  });
}

export function lineageOf(base: Template): string[] {
  const prev = base.lineage ?? [];
  if (base.origin === "stock") return prev.slice(0, 5);
  return [base.name, ...prev].slice(0, 5);
}

/** Catalyst affixes made likelier by rare stacks in the training set. */
export function catalystsIn(samples: SampleStack[]): { id: string; boost: number }[] {
  const out: { id: string; boost: number }[] = [];
  for (const s of samples) {
    if (!s.rare) continue;
    const def = catalystAffix(s.enemy);
    if (!def) continue;
    const boost = Math.min(0.5, 0.22 + 0.08 * s.count);
    const hit = out.find((o) => o.id === def.id);
    if (hit) hit.boost = Math.max(hit.boost, boost);
    else out.push({ id: def.id, boost });
  }
  return out;
}

/**
 * Inherit the base template's affixes (each can be lost), maybe roll new ones,
 * resolve conflicts (newer wins) and cap the count. Weight shifts apply only
 * to newly gained affixes; inherited ones are already baked into the base.
 */
function rollAffixes(cfg: TrainConfig, rng: Rng, w: BoidWeights, adapt: TraitVec): { mutations: Mutation[]; fresh: string[] } {
  const keep: string[] = [];
  for (const m of cfg.base.mutations) {
    const def = AFFIX_BY_ID[m.id];
    if (!def) continue;
    const p = def.kind === "negative" ? 0.85 : def.kind === "weird" ? 0.72 : 0.8;
    if (rng.chance(p)) keep.push(def.id);
  }
  const fresh: string[] = [];
  const add = (id: string) => {
    if (keep.includes(id) || fresh.includes(id)) return;
    for (const list of [keep, fresh]) {
      for (let i = list.length - 1; i >= 0; i--) if (conflictsWith(list[i]!, id)) list.splice(i, 1);
    }
    fresh.push(id);
  };
  for (const c of catalystsIn(cfg.samples)) {
    if (rng.chance(c.boost)) add(c.id);
  }
  const mutChance = cfg.highRisk ? 0.3 : 0.11;
  if (rng.chance(mutChance)) {
    const pool = AFFIXES.filter((a) => !a.catalystOnly && !keep.includes(a.id) && !fresh.includes(a.id));
    const total = pool.reduce((s, a) => s + a.weight * (cfg.highRisk && a.kind !== "positive" ? 1.4 : 1), 0);
    let r = rng.next() * total;
    for (const a of pool) {
      r -= a.weight * (cfg.highRisk && a.kind !== "positive" ? 1.4 : 1);
      if (r <= 0) {
        add(a.id);
        break;
      }
    }
  }
  let ids = [...keep, ...fresh];
  while (ids.length > MAX_AFFIXES) {
    // Overflow pushes out the oldest inherited affix first.
    const drop = ids.find((id) => keep.includes(id)) ?? ids[0]!;
    ids = ids.filter((x) => x !== drop);
  }
  const freshKept = fresh.filter((id) => ids.includes(id));
  for (const id of freshKept) AFFIX_BY_ID[id]?.shift?.(w, adapt);
  return { mutations: ids.map((id) => toMutation(AFFIX_BY_ID[id]!)), fresh: freshKept };
}

/** Mean sample quality, count-weighted: stale samples train weaker. */
export function sampleFreshness(samples: SampleStack[]): number {
  let q = 0;
  let n = 0;
  for (const s of samples) {
    q += s.quality * s.count;
    n += s.count;
  }
  return n > 0 ? q / n : 0.6;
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
  const primary = primaryField(cfg);
  const check = checkField(cfg);
  const records: CandidateRecord[] = [];

  for (let i = 0; i < candidates.length; i++) {
    const tpl = candidates[i]!;
    const armor = runValidation(tpl, primary, seed + i * 17);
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
    const isMut = (r.template.fresh?.length ?? 0) > 0 || r.template.origin === "mutant";
    if (i < extraN || isMut) {
      r.mixed = runValidation(r.template, check, seed + 9000 + i);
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
