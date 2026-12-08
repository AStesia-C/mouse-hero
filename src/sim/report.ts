import { affixFact, synergiesOf } from "./affixes";
import type { SampleStack, TrainGoal, MouseRole } from "./types";
import { GOAL_LABEL, ROLE_LABEL, TRAIT_LABEL } from "./types";
import { dominantTraits } from "./traits";
import type { CandidateRecord, TrainConfig, TrainOutput } from "./training";
import { compositionText, weightedTraits } from "./samples";
import { batchName, enemyWord, roleLabel } from "./flavor";
import { describeAdapt } from "./templates";
import { portrayBatch, portrayalOf } from "./portray";
import { fieldLine, isNewField } from "./fieldtalk";
import { FIELD_LABEL } from "./validate";
import { checkField, primaryField } from "./training";

export interface ReportCard {
  batchName: string;
  batchId: string;
  role: MouseRole;
  goal: TrainGoal;
  highRisk: boolean;
  candidateCount: number;
  sampleText: string;
  validationText: string;
  best: CandidateView;
  runnerUp?: CandidateView;
  mutants: CandidateView[];
  cull: string[];
  recommendation: string;
  riskNote: string;
  elapsedMs: number;
  /** Hidden comparison seed for later "you may notice" moments, never shown as jargon. */
  overfitHint?: string;
  /** Candidates picked along different directions (v5 reports). */
  shortlist?: ShortlistEntry[];
}

export type Angle = "steady" | "specialist" | "safe" | "odd";
/** Shortlist directions — category names for how a candidate was picked, not names for the mice. */
export const ANGLE_LABEL: Record<Angle, string> = { specialist: "专才", steady: "稳健", safe: "低伤亡", odd: "最怪" };
export const ANGLE_HOW: Record<Angle, string> = {
  specialist: "主课分数最高",
  steady: "抽检里最稳",
  safe: "主课过半数线里损耗最低",
  odd: "新词条最多、分数不垫底",
};

export interface ShortlistEntry {
  angle: Angle;
  view: CandidateView;
  /** Measured differences against the batch's first pick. */
  diff: string;
  /** The first pick itself won this direction (shown as a badge, no extra card). */
  sameAsBest: boolean;
}

export interface CandidateView {
  index: number;
  name: string;
  origin: string;
  score: number;
  lines: string[];
  behavior: string;
  risk?: string;
  templateId: string;
  mutations: string[];
}

export function buildReport(cfg: TrainConfig, out: TrainOutput, serial: number): ReportCard {
  const name = batchName(cfg.base.role, cfg.goal, serial);
  const ranked = out.candidates;
  portrayBatch(cfg, ranked, out.seed);
  const best = ranked[0]!;
  const second = ranked[1];
  const mutants = ranked
    .filter((c) => c.template.mutations.some((m) => (m.kind === "weird" || m.kind === "negative") && (c.template.fresh ?? []).includes(m.id)))
    .slice(0, 2);

  const cull = summarizeCull(ranked);
  const bestView = viewOf(best, cfg);
  const rec = recommend(best, cfg);
  const risk = riskOf(best, cfg, ranked);
  const overfit = overfitHint(best, cfg);

  return {
    batchName: name,
    batchId: out.batchId,
    role: cfg.base.role,
    goal: cfg.goal,
    highRisk: cfg.highRisk,
    candidateCount: ranked.length,
    sampleText: compositionText(cfg.samples),
    validationText: validationBlurb(cfg),
    best: bestView,
    runnerUp: second ? viewOf(second, cfg) : undefined,
    mutants: mutants.filter((m) => m.template.id !== best.template.id && m.template.id !== second?.template.id).map((m) => viewOf(m, cfg)),
    cull,
    recommendation: rec,
    riskNote: risk,
    elapsedMs: out.elapsedMs,
    overfitHint: overfit,
    shortlist: shortlistOf(ranked, cfg),
  };
}

function checkLabel(cfg: TrainConfig): string {
  const c = checkField(cfg);
  return c === "mixed" ? "混编抽检" : `${FIELD_LABEL[c]}抽检`;
}

/**
 * One candidate per direction. Every pick and every number in `diff` comes from
 * the validation runs of this batch.
 */
export function shortlistOf(ranked: CandidateRecord[], cfg: TrainConfig): ShortlistEntry[] {
  const best = ranked[0];
  if (!best) return [];
  const scored = ranked.filter((r) => r.template.scores);
  if (scored.length < 4) return [];
  const sp = (r: CandidateRecord) => r.template.scores!.specialist;
  const cas = (r: CandidateRecord) => r.template.scores!.casualties;
  const sorted = [...scored].sort((a, b) => sp(a) - sp(b));
  const median = sp(sorted[Math.floor(sorted.length / 2)]!);
  const scoreCut = [...scored].sort((a, b) => a.score - b.score)[Math.floor(scored.length * 0.4)]!.score;
  const taken = new Set<string>();
  const out: ShortlistEntry[] = [];
  const pick = (angle: Angle, pool: CandidateRecord[], key: (r: CandidateRecord) => number) => {
    const order = [...pool].sort((a, b) => key(b) - key(a) || b.score - a.score);
    const top = order[0];
    if (!top) return;
    if (top.template.id === best.template.id) {
      out.push({ angle, view: viewOf(best, cfg), diff: "", sameAsBest: true });
      return;
    }
    const r = order.find((x) => x.template.id !== best.template.id && !taken.has(x.template.id));
    if (!r) return;
    taken.add(r.template.id);
    out.push({ angle, view: viewOf(r, cfg), diff: diffLine(r, best, cfg), sameAsBest: false });
  };
  pick("specialist", scored, sp);
  pick("steady", scored.filter((r) => r.mixed), (r) => r.mixed!.generalist * 0.6 + (1 - r.mixed!.casualties) * 0.4);
  pick("safe", scored.filter((r) => sp(r) >= median), (r) => -cas(r));
  const odd = scored.filter((r) => (r.template.fresh?.length ?? 0) > 0 && r.score >= scoreCut);
  if (odd.length) pick("odd", odd, (r) => (r.template.fresh?.length ?? 0) + r.template.mutations.filter((m) => m.kind === "weird").length * 0.5);
  return out;
}

function diffLine(r: CandidateRecord, best: CandidateRecord, cfg: TrainConfig): string {
  const a = r.template.scores!;
  const b = best.template.scores!;
  const parts: { d: number; text: string }[] = [];
  parts.push({ d: Math.abs(a.specialist - b.specialist), text: `主课 ${Math.round(a.specialist * 100)} 分（首选 ${Math.round(b.specialist * 100)}）` });
  parts.push({ d: Math.abs(a.casualties - b.casualties), text: `损耗 ${Math.round(a.casualties * 100)}%（首选 ${Math.round(b.casualties * 100)}%）` });
  if (r.mixed && best.mixed) {
    const sa = 1 - r.mixed.casualties;
    const sb = 1 - best.mixed.casualties;
    parts.push({ d: Math.abs(sa - sb), text: `${checkLabel(cfg)}存活 ${Math.round(sa * 100)}%（首选 ${Math.round(sb * 100)}%）` });
  }
  if (r.armor && best.armor && r.armor.field === "armor" && Math.min(r.armor.crackTime, best.armor.crackTime) < 15) {
    parts.push({ d: Math.abs(r.armor.crackTime - best.armor.crackTime) / 10, text: `破甲 ${formatCrack(r.armor.crackTime)}（首选 ${formatCrack(best.armor.crackTime)}）` });
  }
  return parts.sort((x, y) => y.d - x.d).slice(0, 2).map((p) => p.text).join(" · ");
}

function viewOf(rec: CandidateRecord, cfg: TrainConfig): CandidateView {
  const t = rec.template;
  const s = t.scores;
  const a = rec.armor;
  const lines: string[] = [];
  if (a) {
    const fl = fieldLine(a);
    if (fl) lines.push(fl);
    else if (cfg.base.role === "sword" || dominantTraits(t.adapt)[0] === "armor") {
      lines.push(`铁壳虫破甲：${formatCrack(a.crackTime)}，绕背命中 ${Math.round(a.rearRatio * 100)}%`);
    }
    if (rec.mixed) {
      lines.push(`${checkLabel(cfg)}：${grade(rec.mixed.generalist)}（存活 ${Math.round((1 - rec.mixed.casualties) * 100)}%）`);
    } else {
      lines.push(`高速软泥 / 毒蛙：本次未做深测，只跑了主靶场`);
    }
    if (rec.capture) {
      lines.push(`活体拖拽：捕获 ${rec.capture.captured}，误杀 ${Math.max(0, rec.capture.killed - rec.capture.captured)}`);
    }
    lines.push(`自身损耗：${Math.round(a.casualties * 100)}%`);
  }
  if (t.mutations.length) {
    const fresh = t.fresh ?? [];
    const names = t.mutations.map((m) => (fresh.includes(m.id) ? `${m.name}（新）` : m.name));
    const syn = synergiesOf(t.mutations.map((m) => m.id)).map((x) => `「${x.name}」`);
    lines.push(`词条：${names.join("、")}${syn.length ? `　组合 ${syn.join("")}` : ""}`);
    const facts: string[] = [];
    for (const m of t.mutations) {
      const merged: Record<string, number> = {};
      for (const r of [rec.armor, rec.mixed, rec.capture]) for (const [k, v] of Object.entries(r?.aff ?? {})) merged[k] = (merged[k] ?? 0) + v;
      const f = affixFact(m.id, merged);
      if (f) facts.push(f);
    }
    if (facts.length) lines.push(`词条实测：${facts.join("，")}`);
  }
  if (s?.notes.length) {
    for (const n of s.notes.slice(0, 2)) lines.push(n);
  }

  const portrayed = portrayalOf(rec);
  const behavior = portrayed?.comment ?? t.notes ?? "";
  const risk = portrayed?.risk ?? t.mutations.find((m) => m.risk)?.risk;

  return {
    index: t.candidateIndex ?? rec.rank,
    name: t.name,
    origin: t.origin,
    score: rec.score,
    lines,
    behavior,
    risk,
    templateId: t.id,
    mutations: t.mutations.map((m) => m.name),
  };
}

function formatCrack(t: number): string {
  if (t >= 15) return "未破开";
  return `${t.toFixed(1)} 秒`;
}

function grade(v: number): string {
  if (v >= 0.72) return "可靠";
  if (v >= 0.5) return "尚可";
  if (v >= 0.3) return "不稳定";
  return "糟糕";
}


function defaultRisk(rec: CandidateRecord, cfg: TrainConfig): string | undefined {
  const mixed = rec.mixed;
  if (cfg.goal === "specialize" && mixed && mixed.generalist < 0.35 && (rec.armor?.specialist ?? 0) > 0.6) {
    return "铁壳靶场上分数好看，换一种对手时未必还认得路。";
  }
  return undefined;
}

function recommend(best: CandidateRecord, cfg: TrainConfig): string {
  const role = ROLE_LABEL[cfg.base.role];
  const w = best.template.weights;
  const a = best.armor;
  if (a && isNewField(a) && cfg.goal !== "capture") {
    if (a.field === "blast" && w.kite > 0.35) return `推荐带去有爆囊虫的关卡。它们咬一口就退，引信亮起时会先散开。`;
    if (a.field === "swarm" && w.phalanx > 0.35) return `推荐带去蚁群出没的狭道。遇到蚁潮会收拢成块，落单的少。`;
    if (a.field === "large" && w.surround > 0.35) return `推荐用于巨钳蟹或母后这类大块头。它们会各占一格围上去，不全堆在正面。`;
    if (a.field === "structure" && w.siege > 0.35) return `推荐用于攻城战。会分出一股直奔塔基，其余照常清场。`;
    return `${FIELD_LABEL[a.field]}的成绩记在报告里。建议先在对应关卡打一场再决定要不要扩量。`;
  }
  if (cfg.goal === "capture") {
    return `推荐用于捕获战。把${role}放到网线前方，少带纯输出批次，以免把活体打成记录。`;
  }
  if ((w.flank > 0.6 || (best.armor?.rearRatio ?? 0) > 0.4) && cfg.base.role === "sword") {
    return `推荐用于铁壳虫遭遇战。让剑鼠走两翼，盾鼠仍顶在正面吸引转壳。`;
  }
  if (w.intercept > 0.8) {
    return `推荐用于拦截高速目标或收车。提前把网鼠放到道路前方，而不是跟在车尾。`;
  }
  if (w.preSpread > 0.7) {
    return `推荐带到有毒雾的混编场。它不一定打得更快，但比较不容易在雾里开集会。`;
  }
  if (cfg.goal === "generalize") {
    return `推荐作为常备批次。单项不一定拔尖，但换对手时不至于当场傻住。`;
  }
  return `可作为当前目标下的主力候选。建议先在原关卡再战一次，再决定要不要扩量。`;
}

function riskOf(best: CandidateRecord, cfg: TrainConfig, all: CandidateRecord[]): string {
  const parts: string[] = [];
  if (best.template.mutations[0]?.risk) parts.push(best.template.mutations[0]!.risk);
  const extra = defaultRisk(best, cfg);
  if (extra && !parts.includes(extra)) parts.push(extra);
  if (cfg.highRisk) parts.push("本炉开启了高风险变异，异常行为比例偏高，保存前请看清备注");
  const ethic = all.some((c) => (c.template.fresh ?? []).includes("ethic-question"));
  if (ethic && parts.length === 0) parts.push("有一只候选在训练中途提出了疑问，已被单列");
  return parts.join("。") || "未见需要单独示警的风险。仍建议保留失败记录，以备下次对照。";
}

function overfitHint(best: CandidateRecord, cfg: TrainConfig): string | undefined {
  if (cfg.goal !== "specialize") return undefined;
  if (best.mixed && best.mixed.generalist + 0.25 < (best.armor?.specialist ?? 0)) {
    if (isNewField(best.armor)) return `它们在${FIELD_LABEL[best.armor!.field]}里很熟练。换成混编时，请看它们还认不认路。`;
    return "它们在铁壳上很聪明。若下一场出现毒雾或软泥，请看它们还认不认路。";
  }
  return undefined;
}

function validationBlurb(cfg: TrainConfig): string {
  const field = primaryField(cfg);
  if (cfg.course?.primary || cfg.course?.check) {
    return `选课：主课 ${FIELD_LABEL[field]}；前列另做${checkLabel(cfg)}`;
  }
  if (cfg.goal !== "capture" && field !== "armor") {
    return `主靶场：${FIELD_LABEL[field]}（由样本构成决定）；本炉前列另做混编抽检`;
  }
  if (cfg.goal === "capture") return "主靶场：活体拖拽；抽检：混编";
  if (cfg.goal === "generalize") return "主靶场：纯铁壳；深测：铁壳 + 毒蛙 + 软泥";
  return "主靶场：纯铁壳虫（与实战遭遇可能不同）；本炉首选另做混编抽检";
}

const FIELD_FAIL = new Set(["爆炸前没有散开", "落单的被蚁群分食", "在钳子前排队", "哨塔没拆完", "追着影子跑"]);

function summarizeCull(all: CandidateRecord[]): string[] {
  const fieldFails: Record<string, number> = {};
  let teeth = 0;
  let misid = 0;
  let phobia = 0;
  let ethic = 0;
  let cluster = 0;
  for (const c of all) {
    const a = c.armor;
    if (!a) continue;
    if (a.field === "armor") {
      const poor = c.score < 0.32 || (a.rearRatio < 0.18 && a.killed < 1);
      if (poor && a.rearRatio < 0.15 && a.killed < 2) teeth++;
    } else {
      for (const n of a.notes) if (FIELD_FAIL.has(n)) fieldFails[n] = (fieldFails[n] ?? 0) + 1;
    }
    const fresh = c.template.fresh ?? [];
    if (fresh.includes("lid-hunter") || fresh.includes("only-iron")) misid++;
    if (fresh.includes("shell-phobia")) phobia++;
    if (fresh.includes("ethic-question")) ethic++;
    if ((a.poisonDeaths ?? 0) > 6 || (c.mixed?.poisonDeaths ?? 0) > 6) cluster++;
  }
  const lines = formatCull({ teeth, misid, phobia, ethic, cluster });
  const extra = Object.entries(fieldFails).map(([k, n]) => `${k}：${n}`);
  if (extra.length && lines[0] === "本炉没有记入废弃项。") return extra;
  return [...extra, ...lines];
}

function formatCull(counts: {
  teeth: number;
  misid: number;
  phobia: number;
  ethic: number;
  cluster: number;
}): string[] {
  const lines: string[] = [];
  if (counts.teeth > 0) lines.push(`牙齿损耗过快：${counts.teeth}`);
  if (counts.misid > 0) lines.push(`识别目标错误：${counts.misid}`);
  if (counts.phobia > 0) lines.push(`绕得太开：${counts.phobia}`);
  if (counts.cluster > 0) lines.push(`在毒雾里开会：${counts.cluster}`);
  if (counts.ethic > 0) lines.push(`训练中途停下来想了想：${counts.ethic}`);
  if (lines.length === 0) lines.push("本炉没有记入废弃项。");
  return lines;
}

export function sampleHeadline(samples: SampleStack[]): string {
  return compositionText(samples);
}

export function adaptLine(traits: ReturnType<typeof weightedTraits>): string {
  const keys = dominantTraits(traits, 0.2);
  if (keys.length === 0) return "样本特征不明显";
  return keys.map((k) => TRAIT_LABEL[k]).join("、");
}

export { ROLE_LABEL, GOAL_LABEL, describeAdapt, enemyWord, roleLabel };
