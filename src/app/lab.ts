import type { Campaign } from "./state";
import type { EnemyKind, SampleStack, Template } from "../sim/types";
import type { ValField } from "../sim/validate";
import { FIELD_LABEL } from "../sim/validate";
import { AFFIX_BY_ID, MAX_AFFIXES, conflictsWith, toMutation } from "../sim/affixes";
import { cloneTemplate, nextId } from "../sim/templates";
import { Rng, hashString } from "../sim/rng";

export type FacilityId = "furnace" | "cold" | "archive" | "workshop" | "field";
export type Branch = "a" | "b";

export interface BranchDef {
  name: string;
  /** What level 2 and level 3 give on this branch. */
  levels: [string, string];
}

export interface FacilityDef {
  id: FacilityId;
  name: string;
  /** What each level gives, index 0 = level 1. */
  levels: string[];
  /** Cost to reach level 2, 3. */
  costs: { cheese: number; biomass: number }[];
  blurb: string;
  /** Level 2 asks for one of two directions; level 3 deepens the chosen one. */
  branches?: Record<Branch, BranchDef>;
}

export const FACILITIES: FacilityDef[] = [
  {
    id: "furnace", name: "训练炉",
    levels: ["一炉最多 192 个候选", "一炉最多 320 个候选", "一炉最多 512 个候选"],
    costs: [{ cheese: 40, biomass: 30 }, { cheese: 90, biomass: 70 }],
    blurb: "炉膛越大，一次能烧出的候选越多，极端个体也越容易冒出来。",
    branches: {
      a: { name: "大炉膛", levels: ["一炉最多 320 个候选", "一炉最多 512 个候选"] },
      b: { name: "省料炉", levels: ["一炉最多 256 个候选 · 每炉只吃样本的 15%", "一炉最多 320 个候选 · 每炉只吃样本的 10%"] },
    },
  },
  {
    id: "cold", name: "冷库",
    levels: ["每次出征样本质量 -6%", "每次出征样本质量 -3%", "每次出征样本质量 -1%"],
    costs: [{ cheese: 30, biomass: 25 }, { cheese: 70, biomass: 60 }],
    blurb: "样本放久了会变质，变质的样本训出来的推力更弱。稀有活体不会变质。",
    branches: {
      a: { name: "深冷", levels: ["每次出征样本质量 -3% · 每叠上限 180", "每次出征样本质量 -1% · 每叠上限 240"] },
      b: { name: "大库容", levels: ["每次出征样本质量 -5% · 活体不变质 · 每叠上限 260", "每次出征样本质量 -4% · 活体不变质 · 每叠上限 360"] },
    },
  },
  {
    id: "archive", name: "档案室",
    levels: ["6 个正式槽位", "8 个正式槽位", "10 个正式槽位"],
    costs: [{ cheese: 35, biomass: 20 }, { cheese: 80, biomass: 50 }],
    blurb: "存得下的模板越多，谱系就能留得越长。",
  },
  {
    id: "workshop", name: "复制车间",
    levels: ["一场最多 480 只 · 3 个档案模板", "一场最多 520 只 · 3 个档案模板", "一场最多 560 只 · 4 个档案模板"],
    costs: [{ cheese: 50, biomass: 35 }, { cheese: 110, biomass: 80 }],
    blurb: "复制槽越多，潮水越厚。",
    branches: {
      a: { name: "大潮", levels: ["一场最多 520 只 · 3 个档案模板", "一场最多 560 只 · 4 个档案模板"] },
      b: { name: "精编", levels: ["一场最多 490 只 · 4 个档案模板 · 出征奶酪 -30%", "一场最多 500 只 · 4 个档案模板 · 出征奶酪 -40%"] },
    },
  },
  {
    id: "field", name: "验证场",
    levels: ["纯铁壳 / 混编 / 活体拖拽 / 高速通道", "加建 爆囊温室、蚁潮通道", "加建 巨钳水槽、哨塔靶场"],
    costs: [{ cheese: 35, biomass: 25 }, { cheese: 70, biomass: 50 }],
    blurb: "没有对应靶场时，炉子只能拿混编场去验，新敌人的走位就训不准。",
  },
];

export function facility(id: FacilityId): FacilityDef {
  return FACILITIES.find((f) => f.id === id)!;
}

export function level(c: Campaign, id: FacilityId): number {
  return Math.max(1, Math.min(3, c.lab?.[id] ?? 1));
}

export function branchOf(c: Campaign, id: FacilityId): Branch {
  return c.branch?.[id] === "b" ? "b" : "a";
}

/** Upgrades bought so far across all facilities. */
export function purchases(c: Campaign): number {
  return FACILITIES.reduce((n, f) => n + level(c, f.id) - 1, 0);
}

/** Every upgrade bought makes the next one 18% dearer (of its base price). */
export const COST_STEP = 0.18;

export function upgradeCost(c: Campaign, id: FacilityId): { cheese: number; biomass: number } | null {
  const lv = level(c, id);
  if (lv >= 3) return null;
  const base = facility(id).costs[lv - 1]!;
  const k = 1 + COST_STEP * purchases(c);
  return { cheese: Math.round(base.cheese * k), biomass: Math.round(base.biomass * k) };
}

/** Text for the next level, following the chosen (or offered) branch. */
export function nextLevelText(c: Campaign, id: FacilityId, branch?: Branch): string | null {
  const f = facility(id);
  const lv = level(c, id);
  if (lv >= 3) return null;
  if (f.branches) {
    const b = branch ?? branchOf(c, id);
    return f.branches[b].levels[lv - 1]!;
  }
  return f.levels[lv]!;
}

export function levelText(c: Campaign, id: FacilityId): string {
  const f = facility(id);
  const lv = level(c, id);
  if (lv >= 2 && f.branches) return `${f.branches[branchOf(c, id)].name} · ${f.branches[branchOf(c, id)].levels[lv - 2]}`;
  return f.levels[lv - 1]!;
}

export function canUpgrade(c: Campaign, id: FacilityId): boolean {
  const cost = upgradeCost(c, id);
  return !!cost && c.cheese >= cost.cheese && c.biomass >= cost.biomass;
}

export function upgrade(c: Campaign, id: FacilityId, branch?: Branch): boolean {
  const cost = upgradeCost(c, id);
  if (!cost || !canUpgrade(c, id)) return false;
  const lv = level(c, id);
  if (lv === 1 && facility(id).branches) c.branch = { ...(c.branch ?? {}), [id]: branch ?? "a" };
  c.cheese -= cost.cheese;
  c.biomass -= cost.biomass;
  c.lab[id] = lv + 1;
  if (id === "archive") {
    const size = archiveSize(c);
    while (c.archive.length < size) c.archive.push(null);
  }
  return true;
}

export function archiveSize(c: Campaign): number {
  return [6, 8, 10][level(c, "archive") - 1]!;
}

export function maxMice(c: Campaign): number {
  const b = branchOf(c, "workshop");
  return (b === "b" ? [480, 490, 500] : [480, 520, 560])[level(c, "workshop") - 1]!;
}

export function maxTemplates(c: Campaign): number {
  const b = branchOf(c, "workshop");
  return (b === "b" ? [3, 4, 4] : [3, 3, 4])[level(c, "workshop") - 1]!;
}

/** Deploy cheese: one per ten mice, cheaper on the 精编 branch. */
export function deployCostFor(c: Campaign, total: number): number {
  const lv = level(c, "workshop");
  const k = branchOf(c, "workshop") === "b" ? [1, 0.7, 0.6][lv - 1]! : 1;
  return Math.max(0, Math.ceil((total / 10) * k));
}

export function maxCandidates(c: Campaign): number {
  const b = branchOf(c, "furnace");
  return (b === "b" ? [192, 256, 320] : [192, 320, 512])[level(c, "furnace") - 1]!;
}

/** Share of each selected stack a batch eats. */
export function consumeShare(c: Campaign): number {
  if (branchOf(c, "furnace") !== "b") return 0.25;
  return [0.25, 0.15, 0.1][level(c, "furnace") - 1]!;
}

/** Furnace fuel in biomass: 128 candidates burn free, bigger batches cost. The first training is on the house. */
export function trainFuel(c: Campaign, count: number): number {
  if (!c.flags.firstTrainDone) return 0;
  return count <= 128 ? 0 : Math.ceil((count - 128) / 48);
}

/** Per-stack sample cap; anything over is pressed down and discarded. */
export function stackCap(c: Campaign): number {
  const lv = level(c, "cold");
  return (branchOf(c, "cold") === "b" ? [120, 260, 360] : [120, 180, 240])[lv - 1]!;
}

export function candidateOptions(c: Campaign): number[] {
  const max = maxCandidates(c);
  return [128, 192, 256, 320, 512].filter((n) => n <= max);
}

export function decayRate(c: Campaign): number {
  const b = branchOf(c, "cold");
  return (b === "b" ? [0.06, 0.05, 0.04] : [0.06, 0.03, 0.01])[level(c, "cold") - 1]!;
}

export function allowedFields(c: Campaign): ValField[] {
  const lv = level(c, "field");
  const out: ValField[] = ["armor", "mixed", "capture", "speed"];
  if (lv >= 2) out.push("blast", "swarm");
  if (lv >= 3) out.push("large", "structure");
  return out;
}

export function missingFieldFor(c: Campaign, kinds: EnemyKind[]): string | null {
  const allowed = allowedFields(c);
  const need: [EnemyKind, ValField][] = [["bomber", "blast"], ["ant", "swarm"], ["crab", "large"], ["queen", "large"], ["tower", "structure"]];
  for (const [k, f] of need) if (kinds.includes(k) && !allowed.includes(f)) return FIELD_LABEL[f];
  return null;
}

/** One sortie of spoilage. Rare catalysts keep. Returns how many stacks rotted away. */
export function decayLibrary(c: Campaign): number {
  const r = decayRate(c);
  const liveKeeps = branchOf(c, "cold") === "b" && level(c, "cold") >= 2;
  let lost = 0;
  c.library = c.library
    .map((s) => (s.rare || (s.kind === "live" && liveKeeps) ? s : { ...s, quality: s.quality * (1 - r) }))
    .filter((s) => {
      if (s.rare || s.quality >= 0.12) return true;
      lost++;
      return false;
    });
  return lost;
}

/** What a training run will eat from the selected stacks. */
export function consumptionPlan(stacks: SampleStack[], share = 0.25): { id: string; take: number }[] {
  return stacks.map((s) => ({ id: s.id, take: s.rare ? 1 : Math.max(1, Math.ceil(s.count * share)) }));
}

export function consumeSamples(c: Campaign, stacks: SampleStack[]): string {
  const plan = consumptionPlan(stacks, consumeShare(c));
  const parts: string[] = [];
  c.library = c.library
    .map((s) => {
      const p = plan.find((x) => x.id === s.id);
      if (!p) return s;
      parts.push(`${s.label} -${Math.min(s.count, p.take)}`);
      return { ...s, count: s.count - p.take };
    })
    .filter((s) => s.count > 0);
  return parts.join("，");
}

// ------------------------------------------------------------- bestiary

export interface BestiaryEntry {
  seen: number;
  killed: number;
  captured: number;
  rareSeen: number;
  rareCaptured: number;
  firstStage?: string;
  firstCaptureStage?: string;
}

export function recordBestiary(
  c: Campaign,
  stageName: string,
  present: { kind: EnemyKind; rare: boolean }[],
  byKind: Record<string, [number, number]>,
  rareKinds: EnemyKind[],
  bossKilled: boolean,
): EnemyKind[] {
  const firsts: EnemyKind[] = [];
  const b = c.bestiary;
  for (const p of present) {
    const e = (b[p.kind] ??= { seen: 0, killed: 0, captured: 0, rareSeen: 0, rareCaptured: 0 });
    if (e.seen === 0) e.firstStage = stageName;
    e.seen++;
    if (p.rare) e.rareSeen++;
  }
  for (const [k, [kill, cap]] of Object.entries(byKind)) {
    const e = b[k];
    if (!e) continue;
    if (cap > 0 && e.captured === 0) {
      e.firstCaptureStage = stageName;
      firsts.push(k as EnemyKind);
    }
    e.killed += kill;
    e.captured += cap;
  }
  for (const k of rareKinds) {
    const e = b[k];
    if (e) e.rareCaptured++;
  }
  if (bossKilled && b.queen) {
    if (!b.queen.firstCaptureStage) {
      b.queen.firstCaptureStage = stageName;
      firsts.push("queen");
    }
    b.queen.rareCaptured++;
  }
  return firsts;
}

/** Page unlocked: captured once, or (for things that can't be captured) destroyed once. */
export function dissected(e: BestiaryEntry | undefined, kind: EnemyKind): boolean {
  if (!e) return false;
  if (kind === "tower") return e.killed > 0;
  if (kind === "queen") return !!e.firstCaptureStage;
  return e.captured > 0;
}

// ------------------------------------------------------------- fusion

export const FUSION_COST = { cheese: 25, biomass: 30 };

export function canFuse(a: Template | null | undefined, b: Template | null | undefined): string | null {
  if (!a || !b) return "选两份档案模板";
  if (a.id === b.id) return "不能和自己融合";
  if (a.role !== b.role) return "只有同职业的模板能融合";
  return null;
}

/**
 * Fuse two archived templates. Traits take the better of the two, softened;
 * weights average; affixes pool together, conflicts resolved by seeded coin,
 * capped. Generation = max + 1. Lineage joins both sides.
 */
export function fuse(a: Template, b: Template, serial: number): Template {
  const rng = new Rng(hashString(a.id + b.id) ^ serial);
  const adapt = { ...a.adapt };
  for (const k of Object.keys(adapt) as (keyof typeof adapt)[]) {
    const hi = Math.max(a.adapt[k], b.adapt[k]);
    const lo = Math.min(a.adapt[k], b.adapt[k]);
    adapt[k] = hi * 0.8 + lo * 0.2;
  }
  const weights = { ...a.weights };
  for (const k of Object.keys(weights) as (keyof typeof weights)[]) {
    weights[k] = (a.weights[k] + b.weights[k]) / 2 + rng.gaussian(0, 0.04);
  }
  const pool = [...a.mutations.map((m) => m.id), ...b.mutations.map((m) => m.id)];
  let ids: string[] = [];
  for (const id of pool) {
    if (ids.includes(id) || !AFFIX_BY_ID[id]) continue;
    const clash = ids.find((x) => conflictsWith(x, id));
    if (clash) {
      if (rng.chance(0.5)) ids = ids.filter((x) => x !== clash).concat(id);
      continue;
    }
    ids.push(id);
  }
  while (ids.length > MAX_AFFIXES) ids.splice(rng.int(0, ids.length - 1), 1);
  const lineage = [a.name, b.name, ...(a.lineage ?? []), ...(b.lineage ?? [])].filter((x, i, arr) => arr.indexOf(x) === i).slice(0, 6);
  return cloneTemplate(a, {
    id: nextId("fx"),
    name: `${shortName(a.name)}×${shortName(b.name)}`,
    generation: Math.max(a.generation, b.generation) + 1,
    parentId: a.id,
    adapt,
    weights,
    mutations: ids.map((id) => toMutation(AFFIX_BY_ID[id]!)),
    fresh: [],
    lineage,
    fusedFrom: [a.name, b.name],
    trainedOn: [...new Set([...(a.trainedOn ?? []), ...(b.trainedOn ?? [])])],
    origin: "trained",
    scores: undefined,
    notes: undefined,
  });
}

function shortName(n: string): string {
  const m = n.match(/^(#\d+)/);
  return m ? m[1]! : n.slice(0, 6);
}
