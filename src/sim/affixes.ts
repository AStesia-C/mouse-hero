import type { BoidWeights, EnemyKind, Mutation, TraitVec } from "./types";

/**
 * Affixes ("词条"). Every affix has a real runtime effect inside BattleSim
 * (keyed by its bit) and/or a one-time weight shift when first acquired.
 * The text says what it actually does; reports quote the counters it bumps.
 */
export interface AffixDef extends Mutation {
  bit: number;
  /** One-time shift applied when a candidate first gains the affix. */
  shift?: (w: BoidWeights, a: TraitVec) => void;
  /** Rare-catalyst source that raises the odds of rolling this affix. */
  catalyst?: EnemyKind;
  /** Only obtainable through its catalyst. */
  catalystOnly?: boolean;
  conflicts?: string[];
  /** Base roll weight in the random pool. */
  weight: number;
  /** Counter key in BattleStats.aff this affix bumps; fact(n) renders it. */
  fact?: (n: number) => string;
  /** Visible tell on the battlefield. */
  tell: string;
}

export const AFFIX_BIT = {
  sharpSpot: 1 << 0,
  lastMark: 1 << 1,
  autoSpread: 1 << 2,
  leadShot: 1 << 3,
  lidHunter: 1 << 4,
  shellHate: 1 << 5,
  overChase: 1 << 6,
  shellPhobia: 1 << 7,
  overHold: 1 << 8,
  ethic: 1 << 9,
  onlyIron: 1 << 10,
  blastSac: 1 << 11,
  ironJaw: 1 << 12,
  slick: 1 << 13,
  pincer: 1 << 14,
  glutton: 1 << 15,
  loud: 1 << 16,
  toxinSkin: 1 << 17,
  sprinter: 1 << 18,
  royalShell: 1 << 19,
} as const;

export const AFFIXES: AffixDef[] = [
  {
    id: "sharp-spot", name: "接缝嗅觉", kind: "positive", bit: AFFIX_BIT.sharpSpot, weight: 10,
    blurb: "咬到侧后接缝时多咬进两成，开壳进度涨得更快。",
    shift: (w, a) => { w.weakspot += 0.35; a.weakspot += 0.2; },
    fact: (n) => `接缝上多咬进去 ${n} 口`,
    tell: "背后咬击火花更亮",
  },
  {
    id: "last-mark", name: "临死标记", kind: "positive", bit: AFFIX_BIT.lastMark, weight: 9,
    blurb: "倒下时把咬死自己的那只标记出来，同伴打它会更狠。",
    shift: (w) => { w.weakspot += 0.12; w.cohesion += 0.08; },
    fact: (n) => `临死标记了 ${n} 次`,
    tell: "倒下处飘出记号",
  },
  {
    id: "auto-spread", name: "自动分散", kind: "positive", bit: AFFIX_BIT.autoSpread, weight: 9,
    blurb: "看见毒雾或亮起的引信会提前拉开距离。",
    shift: (w) => { w.preSpread += 0.5; w.danger += 0.35; w.separation += 0.15; },
    tell: "毒雾边缘自动散开",
  },
  {
    id: "lead-shot", name: "预判脚步", kind: "positive", bit: AFFIX_BIT.leadShot, weight: 8,
    blurb: "网和脚步落在对手未来的位置，而不是它现在的影子。",
    shift: (w, a) => { w.intercept += 0.5; a.speed += 0.15; a.mobile += 0.12; },
    tell: "网落在软泥前方",
  },
  {
    id: "lid-hunter", name: "见圆就咬", kind: "weird", bit: AFFIX_BIT.lidHunter, weight: 5,
    blurb: "对一切圆形硬物过分激动：路过石头会停下来啃两口。",
    risk: "地形里石头越多，越容易掉队",
    shift: (w, a) => { a.armor += 0.25; w.seek += 0.2; w.cohesion -= 0.12; },
    fact: (n) => `啃了 ${n} 口石头`,
    tell: "贴着石头停下",
    conflicts: ["only-iron"],
  },
  {
    id: "shell-hate", name: "见壳不要命", kind: "weird", bit: AFFIX_BIT.shellHate, weight: 5,
    blurb: "咬甲壳目标多出三成力道，但躲毒雾只剩两成认真。",
    risk: "毒雾场里会成批倒下",
    shift: (w, a) => { a.armor += 0.35; w.flank += 0.25; w.seek += 0.25; w.alignment -= 0.3; w.cohesion -= 0.3; },
    fact: (n) => `对甲壳狠咬 ${n} 口`,
    tell: "冲向甲壳时不绕毒雾",
    conflicts: ["shell-phobia"],
  },
  {
    id: "over-chase", name: "过度追逐", kind: "negative", bit: AFFIX_BIT.overChase, weight: 7,
    blurb: "附近有更快的目标就会改追它，潮水被拉成长线。",
    risk: "阵型容易被软泥撕开",
    shift: (w) => { w.intercept += 0.25; w.seek += 0.35; w.cohesion -= 0.3; w.alignment -= 0.15; },
    fact: (n) => `中途改追 ${n} 次`,
    tell: "队尾被拉成长线",
  },
  {
    id: "shell-phobia", name: "绕得太开", kind: "negative", bit: AFFIX_BIT.shellPhobia, weight: 6,
    blurb: "被正面撞过之后，看见甲壳就绕出一大圈，咬甲壳只剩四成力。",
    risk: "攻坚变慢",
    shift: (w, a) => { w.flank += 0.55; w.seek -= 0.2; a.armor -= 0.1; },
    tell: "在甲壳外绕大圈",
    conflicts: ["shell-hate"],
  },
  {
    id: "over-hold", name: "控制过度", kind: "negative", bit: AFFIX_BIT.overHold, weight: 6,
    blurb: "网撒得更沉，但拖回进度只有一半。",
    risk: "捕获进度很忙，仓库却是空的",
    shift: (w) => { w.capture += 0.5; w.seek -= 0.15; },
    fact: (n) => `撒了 ${n} 张拖不回的网`,
    tell: "网叠网",
  },
  {
    id: "ethic-question", name: "中途想了想", kind: "weird", bit: AFFIX_BIT.ethic, weight: 2,
    blurb: "冲锋途中偶尔停下来一秒多，似乎在思考自己是不是勇者。",
    risk: "对科研伦理提出疑问",
    shift: (w) => { w.seek -= 0.1; },
    fact: (n) => `停下来想了 ${n} 次`,
    tell: "头顶冒问号",
  },
  {
    id: "only-iron", name: "只认铁壳", kind: "weird", bit: AFFIX_BIT.onlyIron, weight: 5,
    blurb: "咬铁壳像那么回事，咬别的只剩七成力。",
    risk: "验证场全是铁壳时分数漂亮，出了靶场未必如此",
    shift: (w, a) => { a.armor += 0.3; a.speed -= 0.15; a.toxic -= 0.2; a.soft -= 0.15; w.danger -= 0.1; w.flank += 0.15; },
    fact: (n) => `对非铁壳软咬 ${n} 口`,
    tell: "面对软泥发愣",
    conflicts: ["lid-hunter"],
  },
  {
    id: "blast-sac", name: "鼓胀囊", kind: "weird", bit: AFFIX_BIT.blastSac, weight: 1, catalyst: "bomber", catalystOnly: true,
    blurb: "肚子里长了个小囊。倒下时会炸开，伤到身边的敌人，也会溅到同伴。",
    risk: "扎堆时会连带炸伤自己人",
    fact: (n) => `倒下时炸开 ${n} 次`,
    tell: "倒下处一团小火花",
  },
  {
    id: "iron-jaw", name: "铁颚", kind: "positive", bit: AFFIX_BIT.ironJaw, weight: 1, catalyst: "beetle", catalystOnly: true,
    blurb: "牙口硬到能在正面甲壳上咬出痕，正面伤害至少保留四成。",
    shift: (_w, a) => { a.armor += 0.1; },
    fact: (n) => `正面硬啃 ${n} 口`,
    tell: "正面也溅火星",
  },
  {
    id: "slick", name: "滑溜", kind: "positive", bit: AFFIX_BIT.slick, weight: 1, catalyst: "slime", catalystOnly: true,
    blurb: "皮毛沾了软泥的光泽，约两成的啃咬、横扫和蚁咬会滑开。",
    fact: (n) => `滑开 ${n} 次攻击`,
    tell: "挨打时一闪",
  },
  {
    id: "pincer", name: "钳形咬合", kind: "positive", bit: AFFIX_BIT.pincer, weight: 1, catalyst: "crab", catalystOnly: true,
    blurb: "从侧后咬大型目标时伤害多三成五。",
    shift: (w, a) => { w.surround += 0.2; a.large += 0.1; },
    fact: (n) => `钳形咬合 ${n} 口`,
    tell: "围着巨物咬",
  },
  {
    id: "glutton", name: "贪吃", kind: "negative", bit: AFFIX_BIT.glutton, weight: 6,
    blurb: "附近有敌人倒下，就停下来啃一秒半。血量略多一点，因为它胖。",
    risk: "清场越快，队伍停得越久",
    fact: (n) => `停下来啃尸体 ${n} 次`,
    tell: "围着残骸不走",
    conflicts: ["sprinter"],
  },
  {
    id: "loud", name: "大嗓门", kind: "weird", bit: AFFIX_BIT.loud, weight: 5,
    blurb: "挨打会尖叫，把身边的同伴惊得往外弹开。",
    risk: "对爆炸是好事，对蚁群是坏事",
    fact: (n) => `尖叫惊散 ${n} 次`,
    tell: "挨打处同伴炸开",
  },
  {
    id: "toxin-skin", name: "抗毒皮", kind: "positive", bit: AFFIX_BIT.toxinSkin, weight: 2, catalyst: "frog",
    blurb: "毒雾伤害减到不到一半。",
    fact: (n) => `毒雾少扣 ${n} 点血`,
    tell: "在毒雾里不闪红",
  },
  {
    id: "sprinter", name: "短命快跑", kind: "weird", bit: AFFIX_BIT.sprinter, weight: 5,
    blurb: "跑得快两成五，血量只有七成。",
    risk: "先到，也先倒",
    shift: (w) => { w.seek += 0.1; },
    tell: "冲在最前面",
    conflicts: ["glutton", "royal-shell"],
  },
  {
    id: "royal-shell", name: "母后甲片", kind: "positive", bit: AFFIX_BIT.royalShell, weight: 1, catalyst: "queen", catalystOnly: true,
    blurb: "背上长出一小片母后的甲。受到的伤害少两成，跑慢一点点。",
    fact: (n) => `甲片挡掉 ${n} 点伤害`,
    tell: "背上反光",
    conflicts: ["sprinter"],
  },
];

export const AFFIX_BY_ID: Record<string, AffixDef> = Object.fromEntries(AFFIXES.map((a) => [a.id, a]));

/** Named pairs with a real extra effect in the sim. */
export interface Synergy {
  id: string;
  name: string;
  pair: [string, string];
  kind: "good" | "bad";
  blurb: string;
  bit: number;
}

export const SYN_BIT = {
  seamRelay: 1 << 0,
  slipRun: 1 << 1,
  ironPincer: 1 << 2,
  cleanLung: 1 << 3,
  dinnerThought: 1 << 4,
  screamBomb: 1 << 5,
} as const;

export const SYNERGIES: Synergy[] = [
  { id: "seam-relay", name: "接缝接力", pair: ["sharp-spot", "last-mark"], kind: "good", bit: SYN_BIT.seamRelay,
    blurb: "临死标记时顺手在接缝上留道口子：开壳进度直接涨一截。" },
  { id: "slip-run", name: "抹油快跑", pair: ["slick", "sprinter"], kind: "good", bit: SYN_BIT.slipRun,
    blurb: "跑得快又滑，滑开的概率涨到三成多。" },
  { id: "iron-pincer", name: "铁嘴钳", pair: ["iron-jaw", "pincer"], kind: "good", bit: SYN_BIT.ironPincer,
    blurb: "对大型目标正面也能保留六成伤害。" },
  { id: "clean-lung", name: "不吸毒", pair: ["toxin-skin", "auto-spread"], kind: "good", bit: SYN_BIT.cleanLung,
    blurb: "毒雾伤害再砍一刀，只剩三成。" },
  { id: "dinner-thought", name: "饭后思考", pair: ["glutton", "ethic-question"], kind: "bad", bit: SYN_BIT.dinnerThought,
    blurb: "啃完尸体一定要停下来想一想，停顿翻倍。" },
  { id: "scream-bomb", name: "尖叫引爆", pair: ["loud", "blast-sac"], kind: "good", bit: SYN_BIT.screamBomb,
    blurb: "尖叫先把同伴推开，再炸：鼓胀囊不再炸伤自己人。" },
];

export function affixBits(ids: readonly string[]): number {
  let b = 0;
  for (const id of ids) b |= AFFIX_BY_ID[id]?.bit ?? 0;
  return b;
}

export function synergiesOf(ids: readonly string[]): Synergy[] {
  return SYNERGIES.filter((s) => ids.includes(s.pair[0]) && ids.includes(s.pair[1]));
}

export function synergyBits(ids: readonly string[]): number {
  let b = 0;
  for (const s of synergiesOf(ids)) b |= s.bit;
  return b;
}

export function conflictsWith(a: string, b: string): boolean {
  return !!AFFIX_BY_ID[a]?.conflicts?.includes(b) || !!AFFIX_BY_ID[b]?.conflicts?.includes(a);
}

export function toMutation(def: AffixDef): Mutation {
  const m: Mutation = { id: def.id, name: def.name, kind: def.kind, blurb: def.blurb };
  if (def.risk) m.risk = def.risk;
  return m;
}

/** Refresh names/blurbs of saved affixes (old saves carry older wording). */
export function refreshMutations(list: Mutation[] | undefined): Mutation[] {
  const out: Mutation[] = [];
  for (const m of list ?? []) {
    const def = AFFIX_BY_ID[m.id];
    if (def && !out.some((x) => x.id === def.id)) out.push(toMutation(def));
  }
  return out;
}

export const MAX_AFFIXES = 3;

export function catalystAffix(kind: EnemyKind): AffixDef | undefined {
  return AFFIXES.find((a) => a.catalyst === kind);
}

/** Facts line for one affix from battle counters (only what really happened). */
export function affixFact(id: string, counters: Record<string, number> | undefined): string | null {
  const def = AFFIX_BY_ID[id];
  const n = counters?.[id] ?? 0;
  if (!def?.fact || n <= 0) return null;
  return def.fact(Math.round(n));
}
