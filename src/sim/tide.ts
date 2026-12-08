// Tide tiers for replaying a cleared node, and the elite affixes that ride on them.
// Tide 1 is the node as designed. Tide 2/3 add bodies, elites and (at 3) rockfall.
import type { EnemyKind } from "./types";

export type EliteId = "thick" | "swift" | "venom" | "regen" | "split";

export interface EliteDef {
  id: EliteId;
  name: string;
  /** What it does, in numbers the sim actually uses. */
  how: string;
  /** Hint toward the counter, phrased as an observation. */
  counter: string;
  color: number;
}

export const ELITES: Record<EliteId, EliteDef> = {
  thick: { id: "thick", name: "厚甲", how: "血量 ×1.7，正面更硬（正面承伤 ×0.7）", counter: "正面更啃不动，侧后的口子还在。", color: 0x9aa4b0 },
  swift: { id: "swift", name: "迅捷", how: "移动 ×1.35，加速 ×1.3", counter: "追不上就别追，拦截网先减速。", color: 0x6ad0ff },
  venom: { id: "venom", name: "毒血", how: "死时原地留一团毒雾（半径 70，4 秒）", counter: "围杀它的那一圈最吃亏，分散的鼠更划算。", color: 0x8ad04a },
  regen: { id: "regen", name: "再生", how: "2 秒没挨咬就每秒回 3% 血", counter: "要一口气咬死，断断续续的骚扰白费。", color: 0xff7ab0 },
  split: { id: "split", name: "分裂", how: "死时裂出 2 只工蚁", counter: "打完别急着散，尸体旁还会冒出东西。", color: 0xffb040 },
};
export const ELITE_IDS = Object.keys(ELITES) as EliteId[];

export const MAX_TIDE = 3;
export const TIDE_LABEL = ["", "潮位 1", "潮位 2", "潮位 3"];

export interface TideRule {
  /** Body count multiplier for waves with more than one enemy. */
  countMul: number;
  /** Share of eligible enemies that become elites. */
  eliteShare: number;
  rockfall: boolean;
}

export const TIDES: Record<number, TideRule> = {
  1: { countMul: 1, eliteShare: 0, rockfall: false },
  2: { countMul: 1.25, eliteShare: 0.18, rockfall: false },
  3: { countMul: 1.5, eliteShare: 0.32, rockfall: true },
};

/** Ants come in swarms and structures don't move: elites only on the rest (boss excluded). */
export function eliteEligible(kind: EnemyKind, boss: boolean, structure: boolean): boolean {
  return !boss && !structure && kind !== "ant" && kind !== "wagon";
}

/** First-clear bonus for a tide tier (tier 1 uses the node's own reward). */
export function tideReward(tide: number): { cheese: number; biomass: number } {
  return { cheese: 30 * tide, biomass: 15 * tide };
}
