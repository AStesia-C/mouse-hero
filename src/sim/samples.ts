import { ENEMY_LABEL, SAMPLE_LABEL, type EnemyKind, type SampleKind, type SampleStack, type TraitVec } from "./types";
import type { BattleStats, StageDef } from "./types";
import { copyTraits } from "./traits";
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

/** Merge stacks of the same enemy+kind, averaging quality by count. */
export function absorb(library: SampleStack[], incoming: SampleStack[]): SampleStack[] {
  const out = library.map((s) => ({ ...s, traits: copyTraits(s.traits) }));
  for (const inc of incoming) {
    if (inc.count <= 0) continue;
    const hit = out.find((s) => s.enemy === inc.enemy && s.kind === inc.kind);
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

export function stacksFromBattle(
  stage: StageDef,
  stats: BattleStats,
  enemiesPresent: EnemyKind[],
): SampleStack[] {
  const unique = Array.from(new Set(enemiesPresent));
  const primary = unique[0] ?? "beetle";
  const out: SampleStack[] = [];

  const combatEach = Math.max(1, Math.round(stats.samplesCombat / Math.max(1, unique.length)));
  for (const k of unique) {
    const share = k === primary ? 1.1 : 0.8;
    out.push(makeStack(k, "combat", Math.round(combatEach * share), 0.45, stage.id));
  }
  if (stats.samplesFailure > 0) {
    // Failures attach to the most punishing present enemy (beetle if any)
    const failTarget = unique.includes("beetle") ? "beetle" : primary;
    out.push(makeStack(failTarget, "failure", stats.samplesFailure, 0.62, stage.id));
  }
  if (stats.samplesLive > 0) {
    // Live captures: distribute across present kinds, prefer slimes in capture stages
    const liveKind = unique.includes("slime") && stage.mode === "capture" ? "slime" : primary;
    out.push(makeStack(liveKind, "live", stats.samplesLive, 0.92, stage.id));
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
  const acc: TraitVec = { armor: 0, speed: 0, soft: 0, toxic: 0, mobile: 0, weakspot: 0 };
  let w = 0;
  for (const s of samples) {
    const k = s.count * (0.4 + s.quality) * kindWeight(s.kind);
    w += k;
    acc.armor += s.traits.armor * k;
    acc.speed += s.traits.speed * k;
    acc.soft += s.traits.soft * k;
    acc.toxic += s.traits.toxic * k;
    acc.mobile += s.traits.mobile * k;
    acc.weakspot += s.traits.weakspot * k;
  }
  if (w <= 0) return acc;
  acc.armor /= w;
  acc.speed /= w;
  acc.soft /= w;
  acc.toxic /= w;
  acc.mobile /= w;
  acc.weakspot /= w;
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
