import type { BoidWeights, EnemyKind, MouseRole, TraitVec } from "./types";
import { defaultWeights, makeTraits } from "./traits";

export interface RoleDef {
  role: MouseRole;
  label: string;
  color: string;
  belly: string;
  ear: string;
  accent: string;
  hp: number;
  radius: number;
  speed: number;
  accel: number;
  damage: number;
  attackRange: number;
  attackCd: number;
  weights: BoidWeights;
  blurb: string;
}

export interface EnemyDef {
  kind: EnemyKind;
  label: string;
  hp: number;
  radius: number;
  speed: number;
  accel: number;
  damage: number;
  attackRange: number;
  attackCd: number;
  turnRate: number;
  traits: TraitVec;
  /** Front cone (radians) that enjoys armor. */
  frontCone: number;
  frontArmor: number;
  /** Rear cone that takes bonus damage and can crack the shell. */
  rearCone: number;
  rearBonus: number;
  color: string;
  shell: string;
  blurb: string;
}

export const ROLE_DEFS: Record<MouseRole, RoleDef> = {
  sword: {
    role: "sword",
    label: "剑鼠",
    color: "#e8a04a",
    belly: "#f3d5a0",
    ear: "#d4893a",
    accent: "#dfe6ee",
    hp: 18,
    radius: 7,
    speed: 86,
    accel: 240,
    damage: 4.2,
    attackRange: 16,
    attackCd: 0.38,
    weights: {
      ...defaultWeights(),
      seek: 1.05,
      flank: 0.06,
      frontline: 0.15,
    },
    blurb: "基础近战。训练后会从两翼包抄，专啃暴露的弱点。",
  },
  shield: {
    role: "shield",
    label: "盾鼠",
    color: "#5b7fa6",
    belly: "#c5d4e0",
    ear: "#4a6a8a",
    accent: "#c4a35a",
    hp: 42,
    radius: 8.5,
    speed: 70,
    accel: 200,
    damage: 1.6,
    attackRange: 15,
    attackCd: 0.55,
    weights: {
      ...defaultWeights(),
      separation: 0.85,
      cohesion: 0.85,
      seek: 0.9,
      flank: 0.02,
      frontline: 1.05,
      danger: 0.25,
    },
    blurb: "顶在潮头吸收冲击，给剑鼠换出绕背的空档。",
  },
  net: {
    role: "net",
    label: "网鼠",
    color: "#3f9b8c",
    belly: "#c8e6e1",
    ear: "#2f7d72",
    accent: "#e8f6f2",
    hp: 16,
    radius: 7,
    speed: 92,
    accel: 250,
    damage: 1.1,
    attackRange: 42,
    attackCd: 1.15,
    weights: {
      ...defaultWeights(),
      seek: 0.75,
      intercept: 0.2,
      capture: 0.35,
      frontline: -0.1,
      cohesion: 0.5,
    },
    blurb: "抛网减速、拦截逃兵，也是活体捕获的主力。",
  },
  record: {
    role: "record",
    label: "记录鼠",
    color: "#8b6bb0",
    belly: "#e4d4f0",
    ear: "#6f5590",
    accent: "#f0e4a8",
    hp: 11,
    radius: 6.5,
    speed: 80,
    accel: 220,
    damage: 0.4,
    attackRange: 52,
    attackCd: 0.8,
    weights: {
      ...defaultWeights(),
      seek: 0.45,
      flank: 0.15,
      weakspot: 0.4,
      frontline: -1.05,
      danger: 0.7,
      cohesion: 0.4,
    },
    blurb: "自己几乎不打。负责标出弱点、提高带回来的样本质量。",
  },
};

export const ENEMY_DEFS: Record<EnemyKind, EnemyDef> = {
  beetle: {
    kind: "beetle",
    label: "铁壳虫",
    hp: 980,
    radius: 24,
    speed: 26,
    accel: 46,
    damage: 16.5,
    attackRange: 34,
    attackCd: 0.9,
    turnRate: 0.72,
    traits: makeTraits({ armor: 1, weakspot: 0.85 }),
    frontCone: 1.15,
    frontArmor: 0.04,
    rearCone: 1.05,
    rearBonus: 2.55,
    color: "#3d4450",
    shell: "#6a7380",
    blurb: "正面几乎啃不动。甲壳在侧后变薄，那才是开罐的位置。",
  },
  slime: {
    kind: "slime",
    label: "高速软泥",
    hp: 95,
    radius: 16,
    speed: 110,
    accel: 220,
    damage: 6,
    attackRange: 18,
    attackCd: 0.55,
    turnRate: 3.4,
    traits: makeTraits({ speed: 1, soft: 0.95, mobile: 0.8 }),
    frontCone: 0.4,
    frontArmor: 0.9,
    rearCone: 0.4,
    rearBonus: 1.1,
    color: "#7ec8c0",
    shell: "#c8f0ea",
    blurb: "滑、快、没有固定正面。预判不到落点就会被它甩开。",
  },
  frog: {
    kind: "frog",
    label: "毒蛙",
    hp: 160,
    radius: 18,
    speed: 36,
    accel: 70,
    damage: 7,
    attackRange: 22,
    attackCd: 1.3,
    turnRate: 1.4,
    traits: makeTraits({ toxic: 1, soft: 0.25 }),
    frontCone: 0.6,
    frontArmor: 0.75,
    rearCone: 0.7,
    rearBonus: 1.2,
    color: "#5aaa3e",
    shell: "#8fd46a",
    blurb: "定期吐出毒雾。扎堆冲进去的批次，会变成一锅绿色的汤。",
  },
  wagon: {
    kind: "wagon",
    label: "运输车队",
    hp: 180,
    radius: 24,
    speed: 42,
    accel: 40,
    damage: 8,
    attackRange: 20,
    attackCd: 1.2,
    turnRate: 0.7,
    traits: makeTraits({ mobile: 1, armor: 0.3 }),
    frontCone: 0.8,
    frontArmor: 0.7,
    rearCone: 0.6,
    rearBonus: 1.4,
    color: "#8a5a32",
    shell: "#c4a07a",
    blurb: "沿道路推进的移动目标。拦截靠预判，硬追只会吃尾尘。",
  },
};

export function stockTemplateName(role: MouseRole): string {
  switch (role) {
    case "sword":
      return "热血冲锋型";
    case "shield":
      return "第一排志愿者";
    case "net":
      return "实习网手";
    case "record":
      return "见习书记";
  }
}
