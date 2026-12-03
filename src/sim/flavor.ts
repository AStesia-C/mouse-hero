import type { EnemyKind, MouseRole, TrainGoal } from "./types";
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
