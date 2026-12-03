import { ROLE_DEFS, stockTemplateName } from "./catalog";
import { copyTraits, copyWeights, defaultWeights, makeTraits, zeroTraits } from "./traits";
import type { BoidWeights, MouseRole, Template, TraitVec } from "./types";

let seq = 1;

export function nextId(prefix = "tpl"): string {
  seq += 1;
  return `${prefix}-${seq.toString(36)}-${Math.floor(Math.random() * 1e5).toString(36)}`;
}

export function resetId(n = 1): void {
  seq = n;
}

export function stockTemplate(role: MouseRole): Template {
  const def = ROLE_DEFS[role];
  return {
    id: `stock-${role}`,
    name: stockTemplateName(role),
    role,
    generation: 0,
    adapt: zeroTraits(),
    weights: copyWeights(def.weights),
    mutations: [],
    origin: "stock",
    notes: def.blurb,
  };
}

export function allStock(): Template[] {
  return (["sword", "shield", "net", "record"] as const).map(stockTemplate);
}

export function cloneTemplate(t: Template, patch: Partial<Template> = {}): Template {
  return {
    ...t,
    adapt: copyTraits(t.adapt),
    weights: copyWeights(t.weights),
    mutations: t.mutations.map((m) => ({ ...m })),
    ...patch,
    id: patch.id ?? nextId(),
  };
}

/** A known-good flanking sword used only by balance scripts, never as a tutorial brand. */
export function referenceFlankSword(): Template {
  return {
    id: nextId("ref"),
    name: "参照·绕侧剑鼠",
    role: "sword",
    generation: 1,
    parentId: "stock-sword",
    adapt: makeTraits({ armor: 0.95, weakspot: 0.85 }),
    weights: {
      ...defaultWeights(),
      seek: 1.05,
      flank: 1.35,
      weakspot: 1.1,
      cohesion: 0.55,
      separation: 1.05,
      frontline: 0.05,
    },
    mutations: [],
    origin: "trained",
    notes: "验证用参照批次：更愿意从侧后集火。不作为训练招牌名。",
  };
}

export function defaultDeployWeights(
  w: BoidWeights,
): BoidWeights {
  return copyWeights(w);
}

export function describeAdapt(adapt: TraitVec): string[] {
  const pairs: [string, number][] = [
    ["甲壳", adapt.armor],
    ["高速", adapt.speed],
    ["柔体", adapt.soft],
    ["毒性", adapt.toxic],
    ["移动目标", adapt.mobile],
    ["弱点暴露", adapt.weakspot],
  ];
  return pairs
    .filter(([, v]) => v >= 0.18)
    .sort((a, b) => b[1] - a[1])
    .map(([k, v]) => `${k} ${v >= 0.8 ? "很熟" : v >= 0.45 ? "有感觉" : "刚入门"}`);
}
