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
  /** Stationary target that counts for siege objectives. */
  structure?: boolean;
  boss?: boolean;
  /** Rare variant name + what capturing it unlocks. */
  rareName?: string;
  rareNote?: string;
  /** Bestiary page shown after the first live capture (or kill for uncapturables). */
  dissect: string;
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
    dissect: "解剖备忘：甲壳在侧后只有正面的三分之一厚。接缝处有一圈软膜，咬对位置就像开罐头。",
    rareName: "金壳虫",
    rareNote: "活捉后得到催化样本：训练时更容易长出「铁颚」。",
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
    dissect: "解剖备忘：没有骨头，也没有固定的正面。它转向的速度比鼠快三倍，但跑直线时会留下一道可以预判的黏痕。",
    rareName: "闪光软泥",
    rareNote: "活捉后得到催化样本：训练时更容易长出「滑溜」。",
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
    dissect: "解剖备忘：毒囊在下巴底下，吐一次要歇四秒多。四秒，够一支散开的潮水绕过去。",
    rareName: "翡翠毒蛙",
    rareNote: "活捉后得到催化样本：训练时更容易长出「抗毒皮」。",
  },
  wagon: {
    kind: "wagon",
    label: "运输车队",
    hp: 360,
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
    dissect: "解剖备忘：车里一半是奶酪，一半是更多奶酪。车夫没有找到。",
  },
  bomber: {
    kind: "bomber",
    label: "爆囊虫",
    hp: 260,
    radius: 20,
    speed: 30,
    accel: 50,
    damage: 6,
    attackRange: 24,
    attackCd: 1.1,
    turnRate: 1.4,
    traits: makeTraits({ blast: 1, soft: 0.3 }),
    frontCone: 1.4,
    frontArmor: 0.8,
    rearCone: 0.9,
    rearBonus: 1.3,
    color: "#c2553a",
    shell: "#f0a070",
    blurb: "走向鼠最密的地方。受重伤后引信点燃，一秒多之后连自己带周围一起炸开。",
    dissect: "解剖备忘：囊壁在受重伤后开始升温，引信从点燃到炸开大约一秒半。活着的时候，它们自己也很怕挤。",
    rareName: "双囊爆虫",
    rareNote: "活捉后得到催化样本：训练时才可能长出「鼓胀囊」。",
  },
  ant: {
    kind: "ant",
    label: "工蚁群",
    hp: 70,
    radius: 9,
    speed: 74,
    accel: 220,
    damage: 10,
    attackRange: 14,
    attackCd: 0.5,
    turnRate: 5,
    traits: makeTraits({ swarm: 1, speed: 0.35 }),
    frontCone: 1.4,
    frontArmor: 0.9,
    rearCone: 0.9,
    rearBonus: 1.1,
    color: "#3a2a24",
    shell: "#7a5a44",
    blurb: "单只很弱，但总是挑邻居最少的鼠下嘴。落单就是被分食。",
    dissect: "解剖备忘：单只工蚁咬合力很弱，但它们靠气味判断谁落了单。三只以上挤在一起的鼠，在它们闻来像一块石头。",
  },
  crab: {
    kind: "crab",
    label: "巨钳蟹",
    hp: 11000,
    radius: 38,
    speed: 22,
    accel: 34,
    damage: 25,
    attackRange: 58,
    attackCd: 1.9,
    turnRate: 1.15,
    traits: makeTraits({ large: 1, armor: 0.45, weakspot: 0.35 }),
    frontCone: 1.3,
    frontArmor: 0.45,
    rearCone: 1.2,
    rearBonus: 1.35,
    color: "#b4472f",
    shell: "#e07a52",
    blurb: "钳子一扫就是一片。挤在钳前的潮水只是在排队。",
    dissect: "解剖备忘：钳子只能向前扫一个扇面。被三面围住时它不知道先转向哪一边，腹甲会露出来。",
    rareName: "白玉巨钳",
    rareNote: "活捉后得到催化样本：训练时才可能长出「钳形咬合」。",
  },
  tower: {
    kind: "tower",
    label: "孢子哨塔",
    hp: 2600,
    radius: 30,
    speed: 0,
    accel: 0,
    damage: 0,
    attackRange: 0,
    attackCd: 3.4,
    turnRate: 0,
    traits: makeTraits({ structure: 1, toxic: 0.4 }),
    frontCone: 0,
    frontArmor: 0.55,
    rearCone: 0,
    rearBonus: 1,
    color: "#7a6a9a",
    shell: "#c8b8e8",
    blurb: "不会动，只会朝鼠最密的地方抛孢子弹。追着活物跑的潮水，会在塔下一直挨砸。",
    dissect: "解剖备忘：塔基是一团菌根，砍断以后整座塔会自己塌掉。孢子弹总是飞向最密的地方。",
    structure: true,
  },
  queen: {
    kind: "queen",
    label: "铁壳母后",
    hp: 85000,
    radius: 54,
    speed: 18,
    accel: 30,
    damage: 26,
    attackRange: 70,
    attackCd: 1.4,
    turnRate: 0.62,
    traits: makeTraits({ armor: 1, large: 0.85, weakspot: 0.7 }),
    frontCone: 1.25,
    frontArmor: 0.03,
    rearCone: 1.0,
    rearBonus: 1.7,
    color: "#3d4656",
    shell: "#8a9cb4",
    blurb: "会转身护住后背，定时召唤护卫，踩地震开挤在身边的鼠。后背的裂缝过一阵会重新封上。",
    dissect: "解剖备忘：后背的裂缝会在八秒左右重新封上。召唤来的护卫都是它的孩子，它会为它们转身。",
    rareName: "母后甲片",
    rareNote: "击倒母后后拾到甲片（催化样本）：训练时才可能长出「母后甲片」。",
    boss: true,
  },
};

export function stockTemplateName(role: MouseRole): string {
  switch (role) {
    case "sword":
      return "库存剑鼠";
    case "shield":
      return "库存盾鼠";
    case "net":
      return "库存网鼠";
    case "record":
      return "库存记录鼠";
  }
}
