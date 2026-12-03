import type { StageDef } from "./types";
import { getStage } from "./stages";

export interface CampaignNode {
  id: string;
  /** Map position in percent of the map board. */
  x: number;
  y: number;
  kind: "main" | "side" | "boss" | "tutorial";
  /** All of these must be cleared (tutorial counts as played). */
  requires?: string[];
  /** At least `n` of `of` must be cleared. */
  requiresAny?: { n: number; of: string[] };
  reward: { cheese: number; biomass: number; note: string };
  /** What this node teaches, shown on the map. */
  lesson: string;
}

export const CAMPAIGN: CampaignNode[] = [
  { id: "iron-hill", x: 8, y: 52, kind: "tutorial", reward: { cheese: 0, biomass: 0, note: "失败数据" }, lesson: "第一次碰壁" },
  { id: "iron-hill-rematch", x: 20, y: 52, kind: "main", requires: ["iron-hill"], reward: { cheese: 40, biomass: 6, note: "解锁三条岔路" }, lesson: "训练有没有用" },
  { id: "catch-pasture", x: 34, y: 22, kind: "main", requires: ["iron-hill-rematch"], reward: { cheese: 30, biomass: 8, note: "活体样本" }, lesson: "活捉 · 浅水" },
  { id: "west-road", x: 36, y: 52, kind: "main", requires: ["iron-hill-rematch"], reward: { cheese: 45, biomass: 4, note: "辎重奶酪" }, lesson: "拦截 · 窄口" },
  { id: "dusk-mix", x: 34, y: 80, kind: "main", requires: ["iron-hill-rematch"], reward: { cheese: 35, biomass: 6, note: "混编数据" }, lesson: "毒雾 · 荆棘" },
  { id: "gold-hunt", x: 46, y: 8, kind: "side", requires: ["catch-pasture"], reward: { cheese: 25, biomass: 10, note: "稀有变种" }, lesson: "稀有活体" },
  { id: "bomb-greenhouse", x: 52, y: 26, kind: "main", requiresAny: { n: 2, of: ["catch-pasture", "west-road", "dusk-mix"] }, reward: { cheese: 40, biomass: 8, note: "爆炸样本" }, lesson: "爆炸 · 散开" },
  { id: "ant-pass", x: 54, y: 52, kind: "main", requiresAny: { n: 2, of: ["catch-pasture", "west-road", "dusk-mix"] }, reward: { cheese: 40, biomass: 8, note: "群居样本" }, lesson: "群居 · 狭道" },
  { id: "crab-estuary", x: 52, y: 78, kind: "main", requiresAny: { n: 2, of: ["catch-pasture", "west-road", "dusk-mix"] }, reward: { cheese: 40, biomass: 10, note: "大型样本" }, lesson: "大型 · 渡河" },
  { id: "spore-watch", x: 70, y: 52, kind: "main", requiresAny: { n: 2, of: ["bomb-greenhouse", "ant-pass", "crab-estuary"] }, reward: { cheese: 55, biomass: 12, note: "结构样本" }, lesson: "攻城 · 高地" },
  { id: "dusk-highland", x: 81, y: 34, kind: "main", requires: ["spore-watch"], reward: { cheese: 60, biomass: 14, note: "通往巢穴" }, lesson: "全混编" },
  { id: "queen-nest", x: 92, y: 58, kind: "boss", requires: ["dusk-highland"], reward: { cheese: 120, biomass: 30, note: "终章" }, lesson: "首领战" },
];

export function nodeOf(id: string): CampaignNode | undefined {
  return CAMPAIGN.find((n) => n.id === id);
}

export function nodeStage(n: CampaignNode): StageDef {
  return getStage(n.id);
}

/** Edges for drawing the map: [from, to]. */
export function campaignEdges(): [string, string][] {
  const out: [string, string][] = [];
  for (const n of CAMPAIGN) {
    for (const r of n.requires ?? []) out.push([r, n.id]);
    for (const r of n.requiresAny?.of ?? []) out.push([r, n.id]);
  }
  return out;
}

export function isUnlocked(n: CampaignNode, cleared: Set<string>, played: Set<string>): boolean {
  if (n.kind === "tutorial") return true;
  const ok = (id: string) => cleared.has(id) || (id === "iron-hill" && played.has(id));
  if (n.requires && !n.requires.every(ok)) return false;
  if (n.requiresAny) {
    const c = n.requiresAny.of.filter(ok).length;
    if (c < n.requiresAny.n) return false;
  }
  return true;
}

export function unlockedIds(cleared: Set<string>, played: Set<string>): string[] {
  return CAMPAIGN.filter((n) => isUnlocked(n, cleared, played)).map((n) => n.id);
}
