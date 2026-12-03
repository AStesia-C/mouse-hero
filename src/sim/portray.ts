import type { Mutation, MouseRole, Template } from "./types";
import type { CandidateRecord, TrainConfig } from "./training";
import type { ValResult } from "./validate";
import { Rng } from "./rng";
import { fieldPortrait, isNewField } from "./fieldtalk";

export interface Portrayal {
  /** Stored and shown name. Always includes the candidate index. */
  name: string;
  /** One complete sentence compressed from validation facts. */
  comment: string;
  risk?: string;
  distinctive: boolean;
}

interface Facts {
  index: number;
  role: MouseRole;
  rearRatio: number;
  frontRatio: number;
  hasHits: boolean;
  crackTime: number;
  cracked: boolean;
  casualties: number;
  poisonDeaths: number;
  mixedPoison: number;
  killed: number;
  captured: number;
  misKill: number;
  mixedRan: boolean;
  mixedGeneralist: number;
  mixedCasualties: number;
  captureRan: boolean;
  specialist: number;
  mutations: Mutation[];
  notes: string[];
  dFlank: number;
  dWeak: number;
  dIntercept: number;
  dDanger: number;
  dPreSpread: number;
  dCapture: number;
  dCohesion: number;
  dArmor: number;
  dToxic: number;
  dSpeed: number;
}

const BANNED_END = /[型者官班]$/;
const CRACK_FAIL = 14.5;

export function portrayBatch(cfg: TrainConfig, records: CandidateRecord[], seed: number): void {
  const rng = new Rng(seed ^ 0x51ed);
  const used = new Set<string>();
  for (const rec of records) {
    const p = portrayCandidate(rec, cfg.base, used, rng);
    rec.template.name = p.name;
    rec.template.notes = p.comment;
    (rec as CandidateRecord & { portrayal?: Portrayal }).portrayal = p;
  }
}

export function portrayalOf(rec: CandidateRecord): Portrayal | undefined {
  return (rec as CandidateRecord & { portrayal?: Portrayal }).portrayal;
}

export function portrayCandidate(
  rec: CandidateRecord,
  base: Template,
  used: Set<string>,
  rng: Rng,
): Portrayal {
  const f = extractFacts(rec, base);
  const mut0 = f.mutations[0];
  if (isNewField(rec.armor) && !(mut0 && mut0.kind !== "positive")) {
    const w = rec.template.weights;
    const fp = fieldPortrait(rec.armor!, {
      kite: w.kite - base.weights.kite,
      surround: w.surround - base.weights.surround,
      phalanx: w.phalanx - base.weights.phalanx,
      siege: w.siege - base.weights.siege,
    });
    let name: string | undefined;
    if (fp.theme !== "plain") {
      const order = fp.nicks.map((n) => ({ n, s: rng.next() })).sort((x, y) => x.s - y.s);
      for (const { n } of order) {
        if (!used.has(n) && !BANNED_END.test(n)) {
          name = `#${f.index}「${n}」`;
          break;
        }
      }
    }
    name = ensureUnique(name ?? `#${f.index}，损耗 ${pct(f.casualties)}`, used, f.index);
    used.add(name);
    const core = nicknameCore(name);
    if (core) used.add(core);
    return { name, comment: fp.comment, risk: riskFromFacts(f), distinctive: fp.theme !== "plain" };
  }
  const theme = primaryTheme(f);
  const distinctive = theme !== "plain";
  const comment = writeComment(f, theme, rng);
  const risk = riskFromFacts(f);
  let name: string;
  if (distinctive) {
    const nick = pickNickname(f, theme, used, rng);
    name = nick ?? plainName(f);
  } else {
    name = plainName(f);
  }
  name = ensureUnique(name, used, f.index);
  used.add(name);
  const core = nicknameCore(name);
  if (core) used.add(core);
  return { name, comment, risk, distinctive };
}

function extractFacts(rec: CandidateRecord, base: Template): Facts {
  const a = rec.armor;
  const mixed = rec.mixed;
  const cap = rec.capture;
  const t = rec.template;
  const rear = a?.rearRatio ?? 0;
  const hits = a ? rear > 0 || (a.killed ?? 0) > 0 || (a.casualties ?? 0) < 0.99 : false;
  const hasHits = !!a && (a.rearRatio > 0 || (a as ValResult).killed > 0 || ((a.casualties ?? 1) < 1 && a.crackTime < CRACK_FAIL));
  // front ratio only meaningful if some combat hits were recorded
  const front = hasHits || rear > 0 ? Math.max(0, 1 - rear) : 0;
  const crack = a?.crackTime ?? 99;
  return {
    index: t.candidateIndex != null ? t.candidateIndex + 1 : rec.rank,
    role: t.role,
    rearRatio: rear,
    frontRatio: front,
    hasHits: hasHits || hits,
    crackTime: crack,
    cracked: crack < CRACK_FAIL,
    casualties: a?.casualties ?? 0,
    poisonDeaths: a?.poisonDeaths ?? 0,
    mixedPoison: mixed?.poisonDeaths ?? 0,
    killed: a?.killed ?? 0,
    captured: cap?.captured ?? 0,
    misKill: cap ? Math.max(0, cap.killed - cap.captured) : 0,
    mixedRan: !!mixed,
    mixedGeneralist: mixed?.generalist ?? 0,
    mixedCasualties: mixed?.casualties ?? 0,
    captureRan: !!cap,
    specialist: a?.specialist ?? 0,
    mutations: t.mutations.slice(),
    notes: (t.scores?.notes ?? a?.notes ?? []).slice(),
    dFlank: t.weights.flank - base.weights.flank,
    dWeak: t.weights.weakspot - base.weights.weakspot,
    dIntercept: t.weights.intercept - base.weights.intercept,
    dDanger: t.weights.danger - base.weights.danger,
    dPreSpread: t.weights.preSpread - base.weights.preSpread,
    dCapture: t.weights.capture - base.weights.capture,
    dCohesion: t.weights.cohesion - base.weights.cohesion,
    dArmor: t.adapt.armor - base.adapt.armor,
    dToxic: t.adapt.toxic - base.adapt.toxic,
    dSpeed: t.adapt.speed - base.adapt.speed,
  };
}

type Theme =
  | "mutation"
  | "overfit"
  | "poison"
  | "poisonSafe"
  | "captureGood"
  | "captureKill"
  | "noCrack"
  | "highLoss"
  | "lowLoss"
  | "fastCrack"
  | "highRear"
  | "netLead"
  | "plain";

function primaryTheme(f: Facts): Theme {
  const mut = f.mutations[0];
  if (mut && (mut.kind === "weird" || mut.kind === "negative")) return "mutation";
  if (f.captureRan && f.misKill >= 4 && f.captured <= 2) return "captureKill";
  if (f.captureRan && f.captured >= 4 && f.misKill <= 1) return "captureGood";
  if (!f.cracked && f.frontRatio >= 0.65 && f.casualties >= 0.35) return "noCrack";
  if (f.hasHits && f.rearRatio <= 0.12 && f.casualties >= 0.4) return "noCrack";
  if (f.casualties >= 0.55) return "highLoss";
  // Typical specialist swords all crack reasonably fast. Only the
  // extremes earn a nickname; the rest stay numbered and specific.
  if (f.cracked && f.crackTime <= 3.6 && f.rearRatio >= 0.82) return "fastCrack";
  if (f.rearRatio >= 0.86) return "highRear";
  if (f.casualties <= 0.07 && f.cracked && f.rearRatio >= 0.7) return "lowLoss";
  if ((f.mixedRan && f.mixedPoison >= 16 && f.mixedCasualties >= 0.4) || f.poisonDeaths >= 12) {
    return "poison";
  }
  if (f.mixedRan && f.specialist >= 0.6 && f.mixedGeneralist + 0.28 < f.specialist) return "overfit";
  if (f.mixedRan && f.mixedPoison <= 1 && f.mixedCasualties <= 0.22 && f.mixedGeneralist >= 0.6) {
    return "poisonSafe";
  }
  if (f.role === "net" && f.dIntercept >= 0.55) return "netLead";
  return "plain";
}

function pickNickname(f: Facts, theme: Theme, used: Set<string>, rng: Rng): string | undefined {
  const opts = nicknameOptions(f, theme);
  const order = opts.map((n) => ({ n, salt: rng.next() }));
  order.sort((a, b) => a.salt - b.salt);
  for (const { n } of order) {
    const trimmed = n.trim();
    if (!trimmed || BANNED_END.test(trimmed)) continue;
    if (used.has(trimmed) || used.has(`#${f.index} ${trimmed}`) || used.has(`#${f.index}「${trimmed}」`)) continue;
    return `#${f.index}「${trimmed}」`;
  }
  return undefined;
}

function nicknameOptions(f: Facts, theme: Theme): string[] {
  const out: string[] = [];
  const mut = f.mutations[0];
  if (theme === "mutation" && mut) {
    out.push(...mutationNick(mut, f));
    return out.filter((n) => n && !BANNED_END.test(n));
  }
  if (theme === "overfit") {
    out.push("只熟这一门", "换场就生疏");
    return out;
  }
  if (theme === "poison") {
    out.push("雾里扎堆", "毒雾里没散开");
    return out;
  }
  if (theme === "poisonSafe") {
    out.push("雾里没有扎堆", "换场也能站住", "见毒会先散");
    return out;
  }
  if (theme === "captureGood") {
    out.push(`活体带回${f.captured}只`, "下手留得住");
    return out;
  }
  if (theme === "captureKill") {
    out.push("活体不够，下手太死");
    return out;
  }
  if (theme === "noCrack") {
    out.push("壳没裂开", "牙齿仍砸在正面");
    return out;
  }
  if (theme === "highLoss") {
    out.push("折了一半还多", "损耗过半");
    return out;
  }
  if (theme === "lowLoss") {
    out.push("牙齿还在", "折损不到一成");
    return out;
  }
  if (theme === "netLead") {
    out.push("网撒在前方", "落点提前了");
    return out;
  }
  if (theme === "fastCrack") {
    out.push(`壳裂在${wholeSec(f.crackTime)}秒内`, "先绕后开", "开口很快", "侧后先开口");
    return out;
  }
  if (theme === "highRear") {
    out.push("几乎不啃正面", `侧后${pct(f.rearRatio)}`, "命中多在壳后", "正面咬得少");
    return out;
  }
  return out.filter((n) => n && !BANNED_END.test(n));
}

function mutationNick(mut: Mutation, f: Facts): string[] {
  switch (mut.id) {
    case "lid-hunter":
      return ["见圆就咬", "连锅盖也不放过"];
    case "shell-hate":
      return ["见壳不要命"];
    case "shell-phobia":
      return ["绕得太开", "见壳先躲开"];
    case "ethic-question":
      return ["中途停下来想了想"];
    case "only-iron":
      return ["只熟铁壳", "换个对手就愣住"];
    case "over-chase":
      return ["谁跑追谁"];
    case "over-hold":
      return ["按住了拖不回"];
    case "auto-spread":
      return f.mixedPoison <= 2 ? ["还没进雾就散开"] : ["会躲毒，但这次仍折了人"];
    case "lead-shot":
      return ["网撒在它要去的地方"];
    case "sharp-spot":
      return f.rearRatio >= 0.55 ? ["专啃接缝"] : ["想啃接缝，却不太准"];
    case "last-mark":
      return ["倒下前还把接缝传出去"];
    default:
      return [];
  }
}

function plainName(f: Facts): string {
  const bits: string[] = [];
  if (f.role === "sword" || f.rearRatio > 0 || f.cracked) {
    if (f.hasHits || f.rearRatio > 0) bits.push(`侧后命中 ${pct(f.rearRatio)}`);
    if (f.rearRatio >= 0.7) bits.push("正面几乎不咬");
    else if (!f.cracked) bits.push("壳未裂开");
    else bits.push(`破甲 ${f.crackTime.toFixed(1)} 秒`);
  } else if (f.captureRan) {
    bits.push(`捕获 ${f.captured}`);
    bits.push(`误杀 ${f.misKill}`);
  } else if (f.mixedRan) {
    bits.push(`混编存活 ${pct(1 - f.mixedCasualties)}`);
    if (f.mixedPoison > 0) bits.push(`毒雾减员 ${f.mixedPoison}`);
  } else {
    bits.push(`损耗 ${pct(f.casualties)}`);
  }
  if (bits.length === 1 && f.casualties > 0) bits.push(`损耗 ${pct(f.casualties)}`);
  return `#${f.index}，${bits.slice(0, 3).join("，")}`;
}

function ensureUnique(name: string, used: Set<string>, index: number): string {
  if (!used.has(name) && !used.has(nicknameCore(name))) return name;
  const fallback = `#${index}，记录编号重复已改写`;
  if (!used.has(fallback)) return `#${index}，与同批另一份走位相近`;
  return `#${index}`;
}

function nicknameCore(name: string): string {
  const m = name.match(/^#\d+「(.+)」$/);
  return m?.[1] ?? "";
}

function writeComment(f: Facts, theme: Theme, rng: Rng): string {
  const variants = commentVariants(f);
  if (variants.length === 0) return flatFallback(f);
  const themed = variants.filter((s) => matchesTheme(s, f, theme));
  const pickFrom = themed.length ? themed : variants;
  return pickFrom[rng.int(0, pickFrom.length - 1)]!;
}

function matchesTheme(s: string, f: Facts, theme: Theme): boolean {
  switch (theme) {
    case "mutation":
      return !!f.mutations[0] && s.includes(mutationMarker(f.mutations[0]!));
    case "overfit":
      return s.includes("混编") || s.includes("换到") || s.includes("靶场");
    case "poison":
      return s.includes("毒雾") || s.includes("毒里");
    case "poisonSafe":
      return s.includes("没有扎堆") || s.includes("躲开毒雾") || s.includes("站得住");
    case "captureGood":
    case "captureKill":
      return s.includes("捕获") || s.includes("活体") || s.includes("误杀");
    case "noCrack":
      return s.includes("没有裂开") || s.includes("砸在正面") || s.includes("没有完成");
    case "highLoss":
      return s.includes("损耗");
    case "lowLoss":
      return s.includes("不到一成") || s.includes("牙齿");
    case "netLead":
      return s.includes("前方") || s.includes("网");
    case "fastCrack":
    case "highRear":
      return s.includes("裂开") || s.includes("侧后") || s.includes("正面");
    default:
      return true;
  }
}

function commentVariants(f: Facts): string[] {
  const out: string[] = [];
  const mut = f.mutations[0];
  const mutLead = mut ? mutationClause(mut, f) : undefined;

  const crackBit = f.cracked ? `铁壳在 ${f.crackTime.toFixed(1)} 秒裂开` : "铁壳一直没有裂开";
  const rearBit = f.hasHits || f.rearRatio > 0 ? `侧后命中占 ${pct(f.rearRatio)}` : "";
  const frontBit =
    f.rearRatio >= 0.7
      ? "正面几乎没怎么咬"
      : f.rearRatio <= 0.2 && (f.hasHits || !f.cracked)
        ? "牙齿大多砸在正面"
        : f.frontRatio > 0
          ? `正面仍占 ${pct(f.frontRatio)}`
          : "";
  const lossBit =
    f.casualties <= 0.08
      ? "自身只折了不到一成"
      : f.casualties >= 0.5
        ? `自身损耗到了 ${pct(f.casualties)}`
        : `自身损耗 ${pct(f.casualties)}`;
  const ratioCmp = rearCompare(f);

  if (f.role === "sword" || f.cracked || f.rearRatio > 0.15 || !f.cracked) {
    if (f.cracked && f.rearRatio >= 0.55) {
      out.push(`${crackBit}，${rearBit}，${lossBit}。`);
      if (ratioCmp) out.push(`${frontBit}。${crackBit}，${ratioCmp}，${lossBit}。`);
      out.push(`从侧面和背后送上去的击打占了 ${pct(f.rearRatio)}，${crackBit.replace("铁壳", "壳")}，${lossBit}。`);
      if (f.dFlank >= 0.45) {
        out.push(`比库存原模更愿意从侧面靠近。${crackBit}，${rearBit}。`);
      }
    } else if (!f.cracked) {
      out.push(`${crackBit}。${frontBit || "走位里看不到明显的绕侧"}，${lossBit}。`);
      out.push(`${frontBit || "正面仍是主要啃咬方向"}，破甲没有完成，${lossBit}。`);
    } else {
      out.push(`${crackBit}，但${rearBit}，${frontBit || "正侧面都有咬到"}。${lossBit}。`);
      out.push(`壳是裂了（${f.crackTime.toFixed(1)} 秒），${rearBit}，还称不上把牙齿都省在侧后。`);
    }
  }

  if (f.mixedRan) {
    const mixSurvive = pct(1 - f.mixedCasualties);
    if (f.specialist >= 0.58 && f.mixedGeneralist + 0.25 < f.specialist) {
      out.push(
        `${f.cracked ? `在纯铁壳上 ${f.crackTime.toFixed(1)} 秒能破甲` : "在纯铁壳上还算能打"}，混编抽检却只活了 ${mixSurvive}${f.mixedPoison >= 6 ? `，毒雾里折了 ${f.mixedPoison} 只` : ""}。`,
      );
      out.push(`铁壳靶场分数好看，换到混编就不稳，存活 ${mixSurvive}。`);
    } else if (f.mixedPoison >= 8) {
      out.push(`混编时毒雾里减员 ${f.mixedPoison} 只，没有及时散开，存活 ${mixSurvive}。`);
    } else if (f.mixedGeneralist >= 0.6 && f.mixedPoison <= 2) {
      out.push(`混编抽检还站得住，存活 ${mixSurvive}，毒雾里没有扎堆。`);
      if (f.dPreSpread >= 0.35 || f.dDanger >= 0.35) {
        out.push(`比起原模，它更早躲开毒雾。混编存活 ${mixSurvive}。`);
      }
    } else if (out.length < 3) {
      out.push(`混编抽检存活 ${mixSurvive}${f.mixedPoison > 0 ? `，毒雾减员 ${f.mixedPoison}` : ""}。${crackBit}，${rearBit || lossBit}。`);
    }
  }

  if (f.captureRan) {
    out.push(
      `活体拖回 ${f.captured} 只，误杀 ${f.misKill} 只${f.cracked ? `；主靶场破甲 ${f.crackTime.toFixed(1)} 秒` : ""}。`,
    );
    if (f.misKill >= 3) out.push(`捕获场上下手偏死：捕获 ${f.captured}，误杀却有 ${f.misKill}。`);
    if (f.captured >= 4 && f.misKill <= 1) out.push(`捕获 ${f.captured} 只，几乎没有把活体打成记录。`);
  }

  if (f.poisonDeaths >= 8 && !f.mixedRan) {
    out.push(`主靶场就有 ${f.poisonDeaths} 只死在毒里，队形收得太紧。`);
  }

  if (mutLead) {
    // Lead with the mutation only when it actually fired; keep the numbers after it.
    const tail = f.cracked
      ? `${crackBit}，${rearBit || lossBit}。`
      : f.captureRan
        ? `捕获 ${f.captured}，误杀 ${f.misKill}。`
        : `${lossBit}。`;
    out.unshift(`${mutLead}。${tail}`);
    out.push(`${tail.replace(/。$/, "")}；${mutLead}。`);
  }

  if (f.role === "net" && f.dIntercept >= 0.4) {
    out.push(`网和脚步更愿意放到对手前方，而不是它现在的位置${f.captureRan ? `。捕获 ${f.captured}，误杀 ${f.misKill}` : ""}。`);
  }
  if (f.role === "shield") {
    out.push(`盾鼠这一份${f.casualties <= 0.25 ? "还顶得住第一排" : `自身损耗 ${pct(f.casualties)}`}。`);
  }

  // Dedup nearly identical punctuation variants
  const seen = new Set<string>();
  return out
    .map((s) => tidy(s))
    .filter((s) => {
      if (!s || seen.has(s)) return false;
      seen.add(s);
      return true;
    });
}

function mutationMarker(mut: Mutation): string {
  switch (mut.id) {
    case "lid-hunter":
      return "锅盖";
    case "shell-hate":
      return "不要命";
    case "shell-phobia":
      return "绕得太开";
    case "ethic-question":
      return "是不是勇者";
    case "only-iron":
      return "软泥和毒雾";
    case "over-chase":
      return "谁跑";
    case "over-hold":
      return "拖不回";
    case "auto-spread":
      return "毒雾";
    case "lead-shot":
      return "将要走到";
    case "sharp-spot":
      return "接缝";
    case "last-mark":
      return "传给附近同伴";
    default:
      return mut.name;
  }
}

function mutationClause(mut: Mutation, f: Facts): string | undefined {
  switch (mut.id) {
    case "lid-hunter":
      return "这一只对圆形硬物过分激动，连锅盖都可能被当成敌人";
    case "shell-hate":
      return "看见甲壳就不要命，队形会先于破甲崩溃";
    case "shell-phobia":
      return "它见了铁壳会绕得太开，攻坚因此变慢";
    case "ethic-question":
      return "训练中途停下来，似乎在想自己是不是勇者";
    case "only-iron":
      return "铁壳面前还像那么回事，看见软泥和毒雾就会愣住";
    case "over-chase":
      return "谁跑它追谁，潮水容易被一只逃兵撕开";
    case "over-hold":
      return "网是撒了，但常常拖不回仓库";
    case "auto-spread":
      return f.mixedPoison <= 2
        ? "还没走进毒雾就会自己拉开"
        : "它会躲毒，但这一次混编里仍有人没散开";
    case "lead-shot":
      return "它更愿意把网撒在对手将要走到的地方";
    case "sharp-spot":
      return f.rearRatio >= 0.5
        ? "攻击几乎都在往甲壳接缝上送"
        : "它想专啃接缝，验证场里却没有咬得很准";
    case "last-mark":
      return "倒下前会把弱点位置传给附近同伴";
    default:
      return mut.blurb.replace(/。+$/, "") || undefined;
  }
}

function riskFromFacts(f: Facts): string | undefined {
  const mutRisk = f.mutations.find((m) => m.risk)?.risk;
  if (mutRisk) return mutRisk;
  if (f.mixedRan && f.specialist >= 0.6 && f.mixedGeneralist < 0.35) {
    return "铁壳靶场上分数好看，换一种对手时未必还认得路。";
  }
  return undefined;
}

function rearCompare(f: Facts): string | undefined {
  if (f.rearRatio < 0.55 || f.frontRatio <= 0.04) return undefined;
  const times = f.rearRatio / Math.max(0.04, f.frontRatio);
  if (times >= 3.2) return `侧后大约是正面的${times >= 5 ? "五倍多" : times >= 4 ? "四倍" : "三倍多"}`;
  if (times >= 2) return "侧后明显多于正面";
  return undefined;
}

function flatFallback(f: Facts): string {
  const parts: string[] = [];
  if (f.cracked) parts.push(`破甲用了 ${f.crackTime.toFixed(1)} 秒`);
  else parts.push("破甲没有完成");
  if (f.rearRatio > 0 || f.hasHits) parts.push(`侧后命中 ${pct(f.rearRatio)}`);
  parts.push(`损耗 ${pct(f.casualties)}`);
  return `验证场里没有特别跳的地方：${parts.join("，")}。`;
}

function tidy(s: string): string {
  return s
    .replace(/，{2,}/g, "，")
    .replace(/。{2,}/g, "。")
    .replace(/，。/g, "。")
    .replace(/。。/g, "。")
    .replace(/，；/g, "；")
    .replace(/^\s*，/g, "")
    .replace(/。+/g, "。")
    .trim();
}

function pct(v: number): string {
  return `${Math.round(Math.max(0, v) * 100)}%`;
}

function wholeSec(t: number): string {
  return String(Math.max(1, Math.round(t)));
}
