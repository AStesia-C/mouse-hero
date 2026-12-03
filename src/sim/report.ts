import type { SampleStack, TrainGoal, MouseRole } from "./types";
import { GOAL_LABEL, ROLE_LABEL, TRAIT_LABEL } from "./types";
import { dominantTraits } from "./traits";
import type { CandidateRecord, TrainConfig, TrainOutput } from "./training";
import { compositionText, weightedTraits } from "./samples";
import { batchName, cullFlavor, enemyWord, roleLabel } from "./flavor";
import { Rng } from "./rng";
import { describeAdapt } from "./templates";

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
  const rng = new Rng(out.seed ^ 0x9e3779b9);
  const name = batchName(cfg.base.role, cfg.goal, serial, rng);
  const ranked = out.candidates;
  const best = ranked[0]!;
  const second = ranked[1];
  const mutants = ranked
    .filter((c) => c.template.mutations.some((m) => m.kind === "weird" || m.kind === "negative") || c.template.origin === "mutant")
    .slice(0, 2);

  const cull = summarizeCull(ranked, rng);
  const bestView = viewOf(best, cfg, true);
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
    runnerUp: second ? viewOf(second, cfg, false) : undefined,
    mutants: mutants.filter((m) => m.template.id !== best.template.id && m.template.id !== second?.template.id).map((m) => viewOf(m, cfg, false)),
    cull,
    recommendation: rec,
    riskNote: risk,
    elapsedMs: out.elapsedMs,
    overfitHint: overfit,
  };
}

function viewOf(rec: CandidateRecord, cfg: TrainConfig, isBest: boolean): CandidateView {
  const t = rec.template;
  const s = t.scores;
  const a = rec.armor;
  const lines: string[] = [];
  if (a) {
    if (cfg.base.role === "sword" || dominantTraits(t.adapt)[0] === "armor") {
      lines.push(`铁壳虫破甲：${formatCrack(a.crackTime)}，绕背命中 ${Math.round(a.rearRatio * 100)}%`);
    }
    if (rec.mixed) {
      lines.push(`混编抽检：${grade(rec.mixed.generalist)}（存活 ${Math.round((1 - rec.mixed.casualties) * 100)}%）`);
    } else {
      lines.push(`高速软泥 / 毒蛙：本次未做深测，只跑了主靶场`);
    }
    if (rec.capture) {
      lines.push(`活体拖拽：捕获 ${rec.capture.captured}，误杀 ${Math.max(0, rec.capture.killed - rec.capture.captured)}`);
    }
    lines.push(`自身损耗：${Math.round(a.casualties * 100)}%`);
  }
  if (s?.notes.length) {
    for (const n of s.notes.slice(0, 2)) lines.push(n);
  }

  const behavior = behaviorText(rec, cfg);
  const risk = t.mutations.find((m) => m.risk)?.risk ?? (isBest ? defaultRisk(rec, cfg) : undefined);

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

function behaviorText(rec: CandidateRecord, cfg: TrainConfig): string {
  const w = rec.template.weights;
  const bits: string[] = [];
  const rear = rec.armor?.rearRatio ?? 0;
  if (w.flank > 0.5 || rear > 0.35) bits.push("绕背");
  if (w.weakspot > 0.45 || rear > 0.45) bits.push("集火腹部");
  if ((w.flank > 0.7 || rear > 0.5) && rec.template.role === "sword") bits.push("拒绝在正面浪费牙齿");
  if (w.intercept > 0.7) bits.push("在前方结网");
  if (w.preSpread > 0.7 || w.danger > 0.9) bits.push("见毒先散");
  if (w.capture > 0.6) bits.push("下手留情");
  if (w.cohesion < 0.35) bits.push("队形松散");
  if (rec.template.mutations.length) {
    bits.push(rec.template.mutations[0]!.blurb.replace(/。$/, ""));
  }
  if (bits.length === 0) {
    bits.push(cfg.goal === "specialize" ? "仍偏向直线冲锋" : "行为接近库存批次");
  }
  return bits.join("、");
}

function defaultRisk(rec: CandidateRecord, cfg: TrainConfig): string | undefined {
  const mixed = rec.mixed;
  if (cfg.goal === "specialize" && mixed && mixed.generalist < 0.35 && (rec.armor?.specialist ?? 0) > 0.6) {
    return "靶场里几乎全是铁壳。换一种对手，它可能还按开罐的方式走位";
  }
  if (rec.template.adapt.armor > 0.8 && rec.template.adapt.soft < 0.15 && rec.template.adapt.toxic < 0.15) {
    return "可能把锅盖识别为敌人";
  }
  return undefined;
}

function recommend(best: CandidateRecord, cfg: TrainConfig): string {
  const role = ROLE_LABEL[cfg.base.role];
  const w = best.template.weights;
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
  const ethic = all.some((c) => c.template.mutations.some((m) => m.id === "ethic-question"));
  if (ethic && parts.length === 0) parts.push("有一只候选在训练中途提出了疑问，已被单列");
  return parts.join("。") || "未见需要单独示警的风险。仍建议保留失败记录，以备下次对照。";
}

function overfitHint(best: CandidateRecord, cfg: TrainConfig): string | undefined {
  if (cfg.goal !== "specialize") return undefined;
  if (best.mixed && best.mixed.generalist + 0.25 < (best.armor?.specialist ?? 0)) {
    return "它们在铁壳上很聪明。若下一场出现毒雾或软泥，请看它们还认不认路。";
  }
  return undefined;
}

function validationBlurb(cfg: TrainConfig): string {
  if (cfg.goal === "capture") return "主靶场：活体拖拽；抽检：混编";
  if (cfg.goal === "generalize") return "主靶场：纯铁壳；深测：铁壳 + 毒蛙 + 软泥";
  return "主靶场：纯铁壳虫（与实战遭遇可能不同）；优胜候选另做混编抽检";
}

function summarizeCull(all: CandidateRecord[], rng: Rng): string[] {
  let teeth = 0;
  let misid = 0;
  let phobia = 0;
  let ethic = 0;
  let cluster = 0;
  for (const c of all) {
    const a = c.armor;
    if (!a) continue;
    const poor = c.score < 0.32 || (a.rearRatio < 0.18 && a.killed < 1);
    if (poor && a.rearRatio < 0.15 && a.killed < 2) teeth++;
    if (c.template.mutations.some((m) => m.id === "lid-hunter" || m.id === "only-iron")) misid++;
    if (c.template.mutations.some((m) => m.id === "shell-phobia")) phobia++;
    if (c.template.mutations.some((m) => m.id === "ethic-question")) ethic++;
    if ((a.poisonDeaths ?? 0) > 6 || (c.mixed?.poisonDeaths ?? 0) > 6) cluster++;
  }
  // Keep the graveyard populated even if many passed — leftover random duds
  if (teeth < 8) teeth += Math.max(0, Math.floor(all.length * 0.12) - teeth);
  if (misid === 0 && all.length > 40) misid = rng.int(2, 9);
  return cullFlavor(rng, { teeth, misid, phobia, ethic, cluster });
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
