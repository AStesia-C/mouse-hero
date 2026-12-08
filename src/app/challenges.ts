// Challenge wall: long goals for after the queen. Progress is read only from what the save
// already records from real battles (cleared tides, per-stage bests, books, veterans).
import type { Campaign } from "./state";
import { CAMPAIGN } from "../sim/campaign";
import { ELITE_IDS, MAX_TIDE } from "../sim/tide";
import { SYNERGIES } from "../sim/affixes";
import { getStage } from "../sim/stages";

export interface Challenge {
  id: string;
  title: string;
  goal: string;
  /** Current / target, from the save. */
  progress: (c: Campaign) => [number, number];
  reward: number;
}

const FIGHT_NODES = CAMPAIGN.filter((n) => n.kind !== "tutorial").map((n) => n.id);

function best(c: Campaign, pred: (key: string) => boolean, pick: (r: StageRecord) => number, dir: 1 | -1): number | null {
  let out: number | null = null;
  for (const [k, r] of Object.entries(c.records)) {
    if (!pred(k)) continue;
    const v = pick(r);
    if (out === null || v * dir > out * dir) out = v;
  }
  return out;
}

export interface StageRecord {
  wins: number;
  /** Best survivor share in a win, ‰. */
  bestAlive: number;
  /** Fastest win, seconds (0 = none). */
  fastest: number;
  /** Wins with zero mice lost. */
  flawless: number;
}

export const CHALLENGES: Challenge[] = [
  { id: "tide-all", title: "潮位全开", goal: `把全部 ${FIGHT_NODES.length} 个战斗节点打到潮位 ${MAX_TIDE}`, reward: 120,
    progress: (c) => [FIGHT_NODES.filter((id) => (c.tides[id] ?? 0) >= MAX_TIDE).length, FIGHT_NODES.length] },
  { id: "queen-3", title: "巢穴大潮", goal: `母后巢穴潮位 ${MAX_TIDE} 获胜`, reward: 100,
    progress: (c) => [(c.tides["queen-nest"] ?? 0) >= MAX_TIDE ? 1 : 0, 1] },
  { id: "flawless", title: "一只不少", goal: "任意一场胜利，零阵亡", reward: 40,
    progress: (c) => [Math.min(1, Object.values(c.records).reduce((s, r) => s + r.flawless, 0)), 1] },
  { id: "flawless-5", title: "完璧五处", goal: "在 5 个不同节点各打出一次零阵亡胜利", reward: 80,
    progress: (c) => [Math.min(5, new Set(Object.entries(c.records).filter(([, r]) => r.flawless > 0).map(([k]) => k.split("@")[0])).size), 5] },
  { id: "highland-fast", title: "高地速攻", goal: `${getStage("dusk-highland").name} 40 秒内获胜（任意潮位）`, reward: 50,
    progress: (c) => { const f = best(c, (k) => k.startsWith("dusk-highland"), (r) => (r.fastest > 0 ? r.fastest : 9999), -1); return [f !== null && f <= 40 ? 1 : 0, 1]; } },
  { id: "elite-book", title: "精英全录", goal: `精英词条图鉴 ${ELITE_IDS.length}/${ELITE_IDS.length}`, reward: 40,
    progress: (c) => [ELITE_IDS.filter((id) => c.eliteBook[id]).length, ELITE_IDS.length] },
  { id: "combo-book", title: "组合全录", goal: `词条组合 ${SYNERGIES.length}/${SYNERGIES.length} 都在实战里触发过`, reward: 60,
    progress: (c) => [SYNERGIES.filter((s) => c.combos[s.id]).length, SYNERGIES.length] },
  { id: "old-guard", title: "老兵不死", goal: "一名老兵活着打满 5 场", reward: 50,
    progress: (c) => [Math.min(5, Math.max(0, ...c.veterans.map((v) => v.battles))), 5] },
];

/** Newly completed challenges since last check: records them with a real note and pays the reward. */
export function settleChallenges(c: Campaign, note: string): Challenge[] {
  const done: Challenge[] = [];
  for (const ch of CHALLENGES) {
    if (c.challenges[ch.id]) continue;
    const [a, b] = ch.progress(c);
    if (a >= b) {
      c.challenges[ch.id] = note;
      c.cheese += ch.reward;
      done.push(ch);
    }
  }
  return done;
}

export function recordWin(c: Campaign, key: string, alive: number, start: number, time: number): void {
  const r = c.records[key] ?? (c.records[key] = { wins: 0, bestAlive: 0, fastest: 0, flawless: 0 });
  r.wins++;
  r.bestAlive = Math.max(r.bestAlive, Math.round((alive / Math.max(1, start)) * 1000));
  const t = Math.round(time);
  r.fastest = r.fastest > 0 ? Math.min(r.fastest, t) : t;
  if (alive >= start && start > 0) r.flawless++;
}
