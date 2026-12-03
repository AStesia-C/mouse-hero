import { ENEMY_LABEL, SAMPLE_LABEL, type EnemyKind, type SampleKind, type SampleStack, type TraitVec } from "./types";
import type { BattleStats, StageDef } from "./types";
import { copyTraits, zeroTraits } from "./traits";
import { TRAIT_KEYS } from "./types";
import { ENEMY_DEFS } from "./catalog";
import { nextId } from "./templates";

export function makeStack(
  enemy: EnemyKind,
  kind: SampleKind,
  count: number,
  quality: number,
  sourceStage?: string,
): SampleStack {
  const traits = copyTraits(ENEMY_DEFS[enemy].traits);
  return {
    id: nextId("smp"),
    enemy,
    kind,
    count: Math.max(0, Math.round(count)),
    quality: Math.max(0.15, Math.min(1, quality)),
    traits,
    label: `${SAMPLE_LABEL[kind]} · ${ENEMY_LABEL[enemy]}`,
    sourceStage,
  };
}

export function makeRareStack(enemy: EnemyKind, count: number, sourceStage?: string): SampleStack {
  const s = makeStack(enemy, "live", count, 1, sourceStage);
  s.rare = true;
  s.label = `稀有活体 · ${ENEMY_DEFS[enemy].rareName ?? ENEMY_LABEL[enemy]}`;
  return s;
}

/** Merge stacks of the same enemy+kind, averaging quality by count. */
export function absorb(library: SampleStack[], incoming: SampleStack[]): SampleStack[] {
  const out = library.map((s) => ({ ...s, traits: copyTraits(s.traits) }));
  for (const inc of incoming) {
    if (inc.count <= 0) continue;
    const hit = out.find((s) => s.enemy === inc.enemy && s.kind === inc.kind && !!s.rare === !!inc.rare);
    if (!hit) {
      out.push({ ...inc, traits: copyTraits(inc.traits) });
      continue;
    }
    const q =
      (hit.quality * hit.count + inc.quality * inc.count) / Math.max(1, hit.count + inc.count);
    hit.count += inc.count;
    hit.quality = q;
  }
  return out;
}

const BITE_PRIORITY: EnemyKind[] = ["queen", "beetle", "crab", "frog", "slime", "ant", "wagon", "bomber", "tower"];

/**
 * Turn what actually happened into samples. Failures are attributed by the
 * cause of death the sim recorded, kills and captures by enemy kind.
 */
export function stacksFromBattle(
  stage: StageDef,
  stats: BattleStats,
  enemiesPresent: EnemyKind[],
): SampleStack[] {
  const unique = Array.from(new Set(enemiesPresent));
  const primary = unique[0] ?? "beetle";
  const out: SampleStack[] = [];
  const has = (k: EnemyKind) => unique.includes(k);
  const byKind = stats.byKind ?? {};

  // Combat samples: split by who was actually fought (kills weigh most).
  const weights = unique.map((k) => (byKind[k]?.[0] ?? 0) + 0.5);
  const wsum = weights.reduce((s, x) => s + x, 0) || 1;
  unique.forEach((k, i) => {
    const n = Math.round((stats.samplesCombat * weights[i]!) / wsum);
    const share = k === primary ? 1.1 : 0.8;
    out.push(makeStack(k, "combat", Math.max(1, Math.round(n * share)), 0.45, stage.id));
  });

  // Failure samples by cause of death.
  let fail = stats.samplesFailure;
  const take = (k: EnemyKind | undefined, n: number) => {
    if (!k || n <= 0) return;
    const c = Math.min(fail, n);
    if (c <= 0) return;
    fail -= c;
    out.push(makeStack(k, "failure", c, 0.62, stage.id));
  };
  take(has("bomber") ? "bomber" : undefined, stats.blastDeaths ?? 0);
  take(has("crab") ? "crab" : has("queen") ? "queen" : undefined, stats.sweepDeaths ?? 0);
  take(has("ant") ? "ant" : undefined, stats.swarmDeaths ?? 0);
  take(has("tower") ? "tower" : has("frog") ? "frog" : undefined, stats.poisonDeaths ?? 0);
  take(BITE_PRIORITY.find(has) ?? primary, fail);

  // Live captures by kind; rare variants become catalyst stacks.
  const rareLeft: Partial<Record<EnemyKind, number>> = {};
  for (const k of stats.rareKinds ?? []) rareLeft[k] = (rareLeft[k] ?? 0) + 1;
  let liveTotal = 0;
  for (const k of unique) {
    const caught = byKind[k]?.[1] ?? 0;
    if (caught <= 0) continue;
    const rare = Math.min(caught, rareLeft[k] ?? 0);
    if (rare > 0) out.push(makeRareStack(k, rare, stage.id));
    if (caught - rare > 0) out.push(makeStack(k, "live", caught - rare, 0.92, stage.id));
    liveTotal += caught;
  }
  if (stats.samplesLive > liveTotal) {
    const liveKind = unique.includes("slime") && stage.mode === "capture" ? "slime" : primary;
    out.push(makeStack(liveKind, "live", stats.samplesLive - liveTotal, 0.92, stage.id));
  }
  if (stats.bossKilled) {
    const shard = makeRareStack("queen", 1, stage.id);
    shard.kind = "combat";
    shard.label = `催化样本 · ${ENEMY_DEFS.queen.rareName ?? "母后甲片"}`;
    out.push(shard);
  }
  if (stats.samplesRecord > 0) {
    out.push(makeStack(primary, "record", stats.samplesRecord, 0.8, stage.id));
  }
  return out.filter((s) => s.count > 0);
}

export function compositionText(samples: SampleStack[]): string {
  const total = samples.reduce((s, x) => s + x.count * x.quality, 0) || 1;
  const parts = samples
    .slice()
    .sort((a, b) => b.count * b.quality - a.count * a.quality)
    .map((s) => {
      const pct = Math.round(((s.count * s.quality) / total) * 100);
      return `${s.label} ${pct}%`;
    });
  return parts.join("，") || "（空训练集）";
}

export function weightedTraits(samples: SampleStack[]): TraitVec {
  const acc = zeroTraits();
  let w = 0;
  for (const s of samples) {
    const k = s.count * (0.4 + s.quality) * kindWeight(s.kind);
    w += k;
    for (const key of TRAIT_KEYS) acc[key] += (s.traits[key] ?? 0) * k;
  }
  if (w <= 0) return acc;
  for (const key of TRAIT_KEYS) acc[key] /= w;
  return acc;
}

function kindWeight(kind: SampleKind): number {
  switch (kind) {
    case "live":
      return 1.35;
    case "record":
      return 1.15;
    case "failure":
      return 1.1;
    case "combat":
      return 0.85;
  }
}

export function totalCount(samples: SampleStack[]): number {
  return samples.reduce((s, x) => s + x.count, 0);
}
