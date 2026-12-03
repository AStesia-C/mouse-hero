import type { EnemyKind, MouseRole, Mutation, TrainGoal } from "./types";
import { ENEMY_LABEL, GOAL_LABEL } from "./types";

export function batchName(role: MouseRole, goal: TrainGoal, serial: number): string {
  const n = serial > 0 ? serial : 1;
  return `${roleLabel(role)}·${GOAL_LABEL[goal]} 第${n}炉`;
}

export function roleLabel(role: MouseRole): string {
  switch (role) {
    case "sword":
      return "剑鼠";
    case "shield":
      return "盾鼠";
    case "net":
      return "网鼠";
    case "record":
      return "记录鼠";
  }
}

export function enemyWord(kind: EnemyKind): string {
  switch (kind) {
    case "beetle":
      return "铁壳虫";
    case "slime":
      return "高速软泥";
    case "frog":
      return "毒蛙";
    case "wagon":
      return "运输车队";
    default:
      return ENEMY_LABEL[kind];
  }
}

export const MUTATION_LIBRARY: Mutation[] = [
  {
    id: "sharp-spot",
    name: "更强弱点识别",
    kind: "positive",
    blurb: "会把攻击几乎全部送到甲壳接缝上。适合短时攻坚。",
  },
  {
    id: "last-mark",
    name: "死亡前传递标记",
    kind: "positive",
    blurb: "倒下前会把弱点位置传给附近同伴。伤亡不再是纯损耗。",
  },
  {
    id: "auto-spread",
    name: "自动分散避险",
    kind: "positive",
    blurb: "还没走进毒雾就会自己拉开。团灭概率下降。",
  },
  {
    id: "lead-shot",
    name: "移动预判加强",
    kind: "positive",
    blurb: "会把网和脚步放到对手未来的位置，而不是它现在的影子。",
  },
  {
    id: "lid-hunter",
    name: "见圆就咬",
    kind: "weird",
    blurb: "对任何圆形硬物都过分激动。",
    risk: "可能把锅盖识别为敌人",
  },
  {
    id: "shell-hate",
    name: "见壳不要命",
    kind: "weird",
    blurb: "看见甲壳就不要命，队形纪律会先崩再打。",
    risk: "建议仅限短时攻坚，不要带到混编场",
  },
  {
    id: "over-chase",
    name: "过度追逐",
    kind: "negative",
    blurb: "谁跑追谁，潮水会被一只要跑的软泥撕开。",
    risk: "阵型容易崩坏",
  },
  {
    id: "shell-phobia",
    name: "绕得太开",
    kind: "negative",
    blurb: "被正面撞击吓过之后，看见铁壳会绕得太开。",
    risk: "攻坚变慢，可能达不成集火",
  },
  {
    id: "over-hold",
    name: "控制过度",
    kind: "negative",
    blurb: "网是撒了，但拖不回。对手被按在原地直到超时。",
    risk: "捕获进度看起来很忙，仓库却是空的",
  },
  {
    id: "ethic-question",
    name: "中途停下来想了想",
    kind: "weird",
    blurb: "训练中途停下来，似乎在思考自己是不是勇者。",
    risk: "对科研伦理提出疑问",
  },
  {
    id: "only-iron",
    name: "只熟铁壳",
    kind: "weird",
    blurb: "铁壳虫面前像那么回事，看见软泥和毒雾会当场愣住。",
    risk: "验证场全是铁壳时分数漂亮，出了靶场未必如此",
  },
];
