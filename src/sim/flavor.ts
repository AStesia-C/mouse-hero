import type { EnemyKind, MouseRole, Mutation, TrainGoal } from "./types";
import { Rng } from "./rng";

const BATCH_TITLES: Record<MouseRole, string[]> = {
  sword: ["甲壳专项", "开罐课", "侧后礼仪班", "两翼突击班", "热血补考班"],
  shield: ["前线厚度班", "第一排补强", "顶壳实习"],
  net: ["预判网法班", "拦截选修", "活体拖拽课"],
  record: ["观察书记班", "弱点标注课"],
};

const GOOD_SWORD = [
  "开罐礼仪型",
  "侧后绅士",
  "两翼课代表",
  "壳缝观察员",
  "绕背优等生",
  "腹部集火型",
  "不正面先生",
  "钳形志愿兵",
];
const GOOD_NET = [
  "提前半秒型",
  "落点占位者",
  "前方撒网员",
  "预判实习官",
  "截路使者",
];
const GOOD_SHIELD = [
  "厚度保证型",
  "让开通道的盾",
  "顶一下就好",
];
const GOOD_RECORD = [
  "红笔书记",
  "弱点点名官",
  "只看不咬型",
];

const WEIRD_NAMES = [
  "壳类憎恨者",
  "锅盖通缉犯",
  "伦理课逃兵",
  "见硬就冲型",
  "恐壳症携带者",
  "把石头当虫打",
  "过度热情的网",
  "掉队哲学家",
  "只认识铁的同志",
  "闻到毒就开会",
];

export function batchName(role: MouseRole, goal: TrainGoal, serial: number, rng: Rng): string {
  const title = rng.pick(BATCH_TITLES[role]);
  const n = serial > 0 ? serial : rng.int(7, 48);
  const goalHint =
    goal === "capture" ? "捕获向" : goal === "generalize" ? "泛化向" : title;
  return `${roleLabel(role)}-${goalHint} ${n}号`;
}

export function candidateName(role: MouseRole, quality: "good" | "weird" | "poor", rng: Rng): string {
  if (quality === "weird") return rng.pick(WEIRD_NAMES);
  if (quality === "poor") {
    return rng.pick(["正面热情型", "牙齿预算超支", "撞壳锦标赛亚军", "方向感待培养", "只会欢呼的批次"]);
  }
  const pool =
    role === "sword" ? GOOD_SWORD : role === "net" ? GOOD_NET : role === "shield" ? GOOD_SHIELD : GOOD_RECORD;
  return rng.pick(pool);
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
    name: "锅盖通缉犯",
    kind: "weird",
    blurb: "对任何圆形硬物都过分激动。",
    risk: "可能把锅盖识别为敌人",
  },
  {
    id: "shell-hate",
    name: "壳类憎恨者",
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
    name: "恐壳症",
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
    name: "伦理课逃兵",
    kind: "weird",
    blurb: "训练中途停下来，似乎在思考自己是不是勇者。",
    risk: "对科研伦理提出疑问：1",
  },
  {
    id: "only-iron",
    name: "只认识铁的同志",
    kind: "weird",
    blurb: "铁壳虫面前像优等生，看见软泥和毒雾会当场愣住。",
    risk: "验证场全是铁壳时分数漂亮，出了靶场未必如此",
  },
];

export function cullFlavor(rng: Rng, counts: {
  teeth: number;
  misid: number;
  phobia: number;
  ethic: number;
  cluster: number;
}): string[] {
  const lines: string[] = [];
  if (counts.teeth > 0) lines.push(`牙齿损耗过快：${counts.teeth}`);
  if (counts.misid > 0) lines.push(`识别目标错误：${counts.misid}`);
  if (counts.phobia > 0) lines.push(`训练中产生恐壳症：${counts.phobia}`);
  if (counts.cluster > 0) lines.push(`在毒雾里开会：${counts.cluster}`);
  if (counts.ethic > 0) lines.push(`对科研伦理提出疑问：${counts.ethic}`);
  if (lines.length === 0) lines.push(`无显著浪费。炉子今天心情不错。`);
  // slight flavor variation, keep counts intact
  if (rng.chance(0.15) && counts.ethic === 0) {
    /* no extra ethic unless generated */
  }
  return lines;
}
