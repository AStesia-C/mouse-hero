import type { BoidWeights, TraitKey, TraitVec } from "./types";
import { TRAIT_KEYS } from "./types";

export function zeroTraits(): TraitVec {
  return { armor: 0, speed: 0, soft: 0, toxic: 0, mobile: 0, weakspot: 0, blast: 0, large: 0, swarm: 0, structure: 0 };
}

export function makeTraits(partial: Partial<TraitVec>): TraitVec {
  return { ...zeroTraits(), ...partial };
}

export function copyTraits(t: TraitVec): TraitVec {
  return { ...t };
}

export function clampTraits(t: TraitVec, lo = 0, hi = 1.4): TraitVec {
  const out = zeroTraits();
  for (const k of TRAIT_KEYS) out[k] = Math.min(hi, Math.max(lo, t[k]));
  return out;
}

export function addTraits(a: TraitVec, b: TraitVec, scale = 1): TraitVec {
  const out = zeroTraits();
  for (const k of TRAIT_KEYS) out[k] = a[k] + b[k] * scale;
  return out;
}

export function scaleTraits(a: TraitVec, s: number): TraitVec {
  const out = zeroTraits();
  for (const k of TRAIT_KEYS) out[k] = a[k] * s;
  return out;
}

export function mixTraits(a: TraitVec, b: TraitVec, t: number): TraitVec {
  const out = zeroTraits();
  for (const k of TRAIT_KEYS) out[k] = a[k] + (b[k] - a[k]) * t;
  return out;
}

export function traitDot(a: TraitVec, b: TraitVec): number {
  let s = 0;
  for (const k of TRAIT_KEYS) s += a[k] * b[k];
  return s;
}

export function traitSum(t: TraitVec): number {
  let s = 0;
  for (const k of TRAIT_KEYS) s += t[k];
  return s;
}

export function dominantTraits(t: TraitVec, min = 0.25): TraitKey[] {
  return TRAIT_KEYS.filter((k) => t[k] >= min).sort((a, b) => t[b] - t[a]);
}

export function defaultWeights(): BoidWeights {
  return {
    separation: 1,
    alignment: 0.7,
    cohesion: 0.65,
    seek: 1,
    danger: 0.35,
    flank: 0.05,
    intercept: 0.05,
    weakspot: 0.08,
    capture: 0.05,
    frontline: 0,
    preSpread: 0.05,
    kite: 0,
    surround: 0,
    phalanx: 0,
    siege: 0,
  };
}

export function copyWeights(w: BoidWeights): BoidWeights {
  return { ...w };
}

export function clampWeights(w: BoidWeights): BoidWeights {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return {
    separation: clamp(w.separation, 0.15, 2.4),
    alignment: clamp(w.alignment, 0.05, 1.8),
    cohesion: clamp(w.cohesion, 0.05, 1.8),
    seek: clamp(w.seek, 0.2, 2.2),
    danger: clamp(w.danger, 0, 2.6),
    flank: clamp(w.flank, 0, 2.2),
    intercept: clamp(w.intercept, 0, 2.2),
    weakspot: clamp(w.weakspot, 0, 2.2),
    capture: clamp(w.capture, 0, 2.0),
    frontline: clamp(w.frontline, -1.5, 1.5),
    preSpread: clamp(w.preSpread, 0, 2.2),
    kite: clamp(w.kite ?? 0, 0, 2),
    surround: clamp(w.surround ?? 0, 0, 2),
    phalanx: clamp(w.phalanx ?? 0, 0, 2),
    siege: clamp(w.siege ?? 0, 0, 2),
  };
}

/** How well a template's adaptation matches an enemy's traits. 0..~2 */
export function fitness(adapt: TraitVec, traits: TraitVec): number {
  return Math.max(0, traitDot(adapt, traits));
}

/** Fill keys missing from older saves. */
export function normalizeTraits(t: Partial<TraitVec> | undefined): TraitVec {
  return { ...zeroTraits(), ...(t ?? {}) };
}

export function normalizeWeights(w: Partial<BoidWeights> | undefined): BoidWeights {
  return clampWeights({ ...defaultWeights(), ...(w ?? {}) } as BoidWeights);
}
