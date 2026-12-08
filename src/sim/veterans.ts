// Veterans: individual mice remembered because of what they actually did in a battle.
// Every number here is read off the sim's per-mouse counters; the title is the single
// most outstanding fact compressed to a few characters, so it changes when the record does.
import type { BattleSim, SimMouse } from "./battle";
import type { MouseRole } from "./types";

export interface Veteran {
  id: string;
  title: string;
  role: MouseRole;
  templateId: string;
  templateName: string;
  /** Stage where it first stood out. */
  origin: string;
  battles: number;
  kills: number;
  cracks: number;
  caps: number;
  rear: number;
  dealt: number;
  taken: number;
  /** One real line per battle it was in, newest first (max 6). */
  log: string[];
  alive: boolean;
  /** Filled when it fell: stage, second, cause. */
  fell?: string;
}

export const MAX_VETERANS = 6;
export const MAX_FALLEN = 10;

type Deeds = Pick<SimMouse, "kills" | "cracks" | "caps" | "rear" | "dealt" | "taken">;

const CAUSE: Record<string, string> = {
  bite: "被咬", sweep: "被钳子扫中", blast: "被炸", swarm: "落单被分食", poison: "中毒", bramble: "被荆棘拖住",
};

/** A deed only counts when it clearly beats the battle average (and is not nothing). */
function deedScore(d: Deeds): number {
  return d.kills * 3 + d.cracks * 5 + d.caps * 4 + d.rear * 0.25 + d.dealt / 60;
}

/** The fact this record is most unusual for, compressed: "9杀" / "破壳3" / "擒2" / "侧后41口" / "挨了70没倒". */
export function compressTitle(d: Deeds, battles: number, origin: string): string {
  const facts: [number, string][] = [
    [d.cracks / 2, `破壳${d.cracks}`],
    [d.kills / 6, `${d.kills}杀`],
    [d.caps / 2, `擒${d.caps}`],
    [d.rear / 40, `侧后${d.rear}口`],
    [d.taken >= 40 ? d.taken / 80 : 0, `挨了${Math.round(d.taken)}没倒`],
    [d.dealt / 700, `输出${Math.round(d.dealt)}`],
  ];
  facts.sort((a, b) => b[0] - a[0]);
  const top = facts[0]![1];
  return battles > 1 ? `${top}·${battles}战` : `${origin.slice(0, 2)}·${top}`;
}

function lineFor(m: SimMouse, stageName: string, survived: boolean): string {
  const bits: string[] = [];
  if (m.kills) bits.push(`击杀 ${m.kills}`);
  if (m.cracks) bits.push(`破壳 ${m.cracks}`);
  if (m.caps) bits.push(`捕获 ${m.caps}`);
  if (m.rear) bits.push(`侧后 ${m.rear} 口`);
  bits.push(`输出 ${Math.round(m.dealt)}`);
  const end = survived ? "回营" : `第 ${Math.round(m.diedAt)} 秒${CAUSE[m.cause] ?? "倒下"}`;
  return `${stageName}：${bits.join("，")}，${end}`;
}

/**
 * The one surviving mouse (if any) whose record clearly stands out in this battle.
 * "Clearly" = top score, at least one hard deed (kill / crack / capture), and at least
 * 3x the average score of the mice that took part.
 */
export function pickVeteran(sim: BattleSim, stageName: string, templateName: (id: string) => string, serial: number, taken: string[] = []): Veteran | null {
  let best: SimMouse | null = null;
  let bestS = 0;
  let sum = 0;
  let n = 0;
  for (const m of sim.mice) {
    const sc = deedScore(m);
    sum += sc;
    n++;
    if (!m.alive || m.id === sim.captainId) continue;
    if (m.kills + m.cracks + m.caps === 0) continue;
    if (sc > bestS) { bestS = sc; best = m; }
  }
  if (!best || n === 0 || bestS < 3 * (sum / n) || bestS < 9) return null;
  let title = compressTitle(best, 1, stageName);
  // Same facts, different mouse: tell them apart by its spawn number in that battle.
  if (taken.includes(title)) title += `·${best.id + 1}号`;
  return {
    id: `v${serial}-${best.id}`,
    title,
    role: best.role,
    templateId: best.templateId,
    templateName: templateName(best.templateId),
    origin: stageName,
    battles: 1,
    kills: best.kills, cracks: best.cracks, caps: best.caps, rear: best.rear,
    dealt: Math.round(best.dealt), taken: Math.round(best.taken),
    log: [lineFor(best, stageName, true)],
    alive: true,
  };
}

/** Fold the captain's battle into its record. Returns the updated veteran (alive or fallen). */
export function foldCaptain(v: Veteran, sim: BattleSim, stageName: string): Veteran {
  const m = sim.captainId >= 0 ? sim.mice[sim.captainId] : undefined;
  if (!m) return v;
  const out: Veteran = {
    ...v,
    battles: v.battles + 1,
    kills: v.kills + m.kills,
    cracks: v.cracks + m.cracks,
    caps: v.caps + m.caps,
    rear: v.rear + m.rear,
    dealt: v.dealt + Math.round(m.dealt),
    taken: v.taken + Math.round(m.taken),
    log: [lineFor(m, stageName, m.alive), ...v.log].slice(0, 6),
    alive: m.alive,
  };
  out.title = compressTitle(out, out.battles, out.origin);
  if (!m.alive) out.fell = `${stageName} 第 ${Math.round(m.diedAt)} 秒${CAUSE[m.cause] ?? "倒下"}`;
  return out;
}

export function vetScore(v: Veteran): number {
  return deedScore(v) + v.battles * 4;
}
