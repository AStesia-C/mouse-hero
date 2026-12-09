/**
 * Contextual, skippable guidance. Copy stays short and tied to the current
 * situation; the first-loop stepper and the late-stage training hints are the
 * two things a new player actually needs, everything else is a one-line dock.
 */
import type { Campaign } from "./state";
import type { EnemyKind, Template } from "../sim/types";
import { ENEMY_LABEL } from "../sim/types";
import { el } from "../ui/dom";

export const EARLY_TIPS = [
  "battle-watch",
  "battle-front",
  "battle-retreat",
  "debrief-first",
  "base-furnace",
  "report-save",
  "after-save",
  "battle-rematch",
  "map-branches",
  "workshop-deploy",
  "autosave",
  "settings-speed",
  "lab-intro",
  "bestiary-intro",
  "fusion-intro",
] as const;

export type TipId =
  | (typeof EARLY_TIPS)[number]
  | "dusk-overfit"
  | "stage-spore"
  | "stage-queen"
  | "stage-highland"
  | "stage-capture"
  | "stage-convoy"
  | "cmd-net";

/** Tips that a veteran (rematch already won) should never be pulled back into. */
const VETERAN_SEEN: readonly TipId[] = [
  ...EARLY_TIPS,
  "cmd-net",
  "stage-capture",
  "stage-convoy",
];

export function seedGuideSeen(c: Campaign): string[] {
  const seen = new Set(c.guideSeen ?? []);
  if (c.flags.rematchDone) {
    for (const id of VETERAN_SEEN) seen.add(id);
  } else {
    if (c.flags.firstBattleDone) {
      for (const id of ["battle-watch", "battle-front", "battle-retreat", "debrief-first", "autosave", "settings-speed"] as const) {
        seen.add(id);
      }
    }
    if (c.flags.firstTrainDone) {
      for (const id of ["base-furnace", "report-save", "after-save"] as const) seen.add(id);
    }
  }
  return [...seen];
}

export function hasSeen(c: Campaign, id: TipId): boolean {
  return (c.guideSeen ?? []).includes(id);
}

export function markSeen(c: Campaign, id: TipId): void {
  if (!c.guideSeen) c.guideSeen = [];
  if (!c.guideSeen.includes(id)) c.guideSeen.push(id);
}

export type LoopPhase = 0 | 1 | 2 | 3 | 4;

/** 0 watch, 1 train, 2 save, 3 rematch, 4 done. */
export function loopPhase(c: Campaign, screen: string): LoopPhase {
  if (c.flags.rematchDone) return 4;
  if (c.flags.firstTrainDone) return 3;
  if (screen === "report" || screen === "training" || screen === "preview") return 2;
  if (c.flags.firstBattleDone) return 1;
  return 0;
}

export const LOOP_LABELS = ["看它们撞壳", "用失败开炉", "把首选存档", "再战看走位"] as const;

export function firstLoop(c: Campaign, screen: string): { label: string; now: boolean; done: boolean }[] {
  const p = loopPhase(c, screen);
  return LOOP_LABELS.map((label, i) => ({ label, now: p === i, done: p > i }));
}

export function stillInFirstLoop(c: Campaign): boolean {
  return !c.flags.rematchDone;
}

export interface DockTip {
  id: TipId;
  kicker: string;
  text: string;
  /** CSS selector under the current root to pulse. */
  pulse?: string;
}

export function baseDock(c: Campaign, tab: string, screen: string, hintsOn: boolean): DockTip | null {
  if (!hintsOn) return null;
  const phase = loopPhase(c, screen);
  if (phase === 1) {
    return {
      id: "base-furnace",
      kicker: "下一步",
      text: tab === "furnace"
        ? "第一场的失败记录已经勾好。不用改参数，直接开炉。训完会播一段缩影，再出报表。"
        : "下一步在训练炉。失败记录已经勾好，点上面剖面图的「训练炉」，直接开炉就行。",
      pulse: tab === "furnace" ? "[data-guide='train-go']" : "[data-guide='nav-furnace']",
    };
  }
  if (phase === 3) {
    return {
      id: "after-save",
      kicker: "下一步",
      text: tab === "workshop"
        ? "用刚存下的剑鼠再打一场铁壳丘陵。看潮水还会不会撞在鼻尖上——以当场走位为准。"
        : "模板已经在档案里。点剖面图的「出征」，再打一场铁壳丘陵·再战，看走位变了没有。",
      pulse: tab === "workshop" ? "[data-guide='sortie']" : "[data-guide='nav-workshop']",
    };
  }
  if (phase === 4 && !hasSeen(c, "map-branches") && (tab === "workshop" || tab === "samples")) {
    return {
      id: "map-branches",
      kicker: "战役地图",
      text: tab === "workshop"
        ? "三条岔路开了：活捉、拦截、混编。任意通关两处，才会打开下一层。出征前看一眼名单里是不是带着刚训的模板。"
        : "三条岔路已经写在「出征」页的地图上。任意通关两处，下一层才会打开。",
      pulse: tab === "workshop" ? "[data-guide='map']" : "[data-guide='nav-workshop']",
    };
  }
  if (tab === "lab" && !hasSeen(c, "lab-intro")) {
    return {
      id: "lab-intro",
      kicker: "设施",
      text: "奶酪和生物质花在这里。不急着升满。验证场升级后，才能针对爆囊、蚁群、巨钳、哨塔做准确训练——后期关卡会用上。",
    };
  }
  if (tab === "bestiary" && !hasSeen(c, "bestiary-intro")) {
    return {
      id: "bestiary-intro",
      kicker: "图鉴",
      text: "只记真实发生的数字。活捉一只（哨塔要拆掉、母后要击倒）才会写出解剖备忘。",
    };
  }
  if (tab === "archive" && !hasSeen(c, "fusion-intro") && canShowFusion(c)) {
    return {
      id: "fusion-intro",
      kicker: "融合",
      text: "两份同职业的档案模板可以倒进融合槽。不熟可以先不用，普通出征带着一份训好的就行。",
    };
  }
  if (tab === "workshop" && !hasSeen(c, "workshop-deploy") && c.flags.rematchDone && hasSeen(c, "map-branches")) {
    return {
      id: "workshop-deploy",
      kicker: "出征名单",
      text: "一场最多带几份档案模板，不够的职业用库存原模补。奶酪不够就少带一点。先在地图上选关，再配兵出征。",
    };
  }
  if (c.flags.firstBattleDone && !hasSeen(c, "autosave") && phase >= 1 && phase < 4) {
    return {
      id: "autosave",
      kicker: "存档",
      text: "进度会自动保存在这台浏览器里。标题页可以继续，也可以重新开始。",
    };
  }
  return null;
}

function canShowFusion(c: Campaign): boolean {
  const roles = c.archive.filter((t): t is Template => !!t).map((t) => t.role);
  return roles.some((r, i) => roles.indexOf(r) !== i);
}

export function reportDock(c: Campaign, hintsOn: boolean): DockTip | null {
  if (!hintsOn || hasSeen(c, "report-save") && c.flags.firstTrainDone) return null;
  if (!c.flags.firstTrainDone) {
    return {
      id: "report-save",
      kicker: "看完记得存",
      text: "评语里的数字来自刚才的验证场，不是起的名字。把首选存进档案，再战才能带上这一炉。",
      pulse: "[data-guide='save-best']",
    };
  }
  return null;
}

/** Covering a stage means a trained (not stock) template saw those enemies in the furnace. */
export function covers(t: Template | null | undefined, kinds: EnemyKind[]): boolean {
  if (!t || t.origin === "stock" || t.origin === "fodder") return false;
  const on = t.trainedOn ?? [];
  if (!on.length) return false;
  return kinds.every((k) => on.includes(k));
}

export function coversAny(t: Template | null | undefined, kinds: EnemyKind[], n = 1): boolean {
  if (!t || t.origin === "stock" || t.origin === "fodder") return false;
  const on = t.trainedOn ?? [];
  return kinds.filter((k) => on.includes(k)).length >= n;
}

export function trainedOnText(t: Template): string {
  const on = t.trainedOn ?? [];
  if (!on.length) return "";
  return `练过 ${[...new Set(on)].map((k) => ENEMY_LABEL[k]).join("、")}`;
}

export type AdviceKind = "collect" | "train" | "ready" | "note";

export interface StageAdvice {
  kind: AdviceKind;
  text: string;
}

function bestCover(templates: Template[], kinds: EnemyKind[], any = 0): Template | undefined {
  if (any > 0) return templates.find((t) => coversAny(t, kinds, any));
  return templates.find((t) => covers(t, kinds));
}

function hasSamples(c: Campaign, kinds: EnemyKind[]): boolean {
  return c.library.some((s) => kinds.includes(s.enemy) && s.count > 0);
}

/**
 * Standing advice for the campaign map and post-battle debrief.
 * Not a one-shot tip — it stays until the player actually trained for the fight.
 */
export function stageAdvice(c: Campaign, stageId: string, deploy: Template[] = []): StageAdvice | null {
  const pool = [...deploy, ...c.archive.filter((t): t is Template => !!t)];
  const beaten = c.cleared.includes(stageId);
  if (stageId === "spore-watch") {
    const ready = bestCover(pool, ["tower"]);
    if (ready) return { kind: "ready", text: `带着练过哨塔的「${ready.name}」再上。孢子弹专挑最密的地方，潮水要分兵拆塔，不要挤成一团。` };
    if (beaten) return null;
    if (hasSamples(c, ["tower"])) {
      return { kind: "train", text: "库里已有哨塔样本。先回训练炉勾上它们开一炉，再出征——只会追活物的潮水，会在塔下一直挨砸。" };
    }
    return { kind: "collect", text: "这一关很难靠铁壳专精硬闯。第一次可以先去碰一碰，把哨塔样本带回来（输了也算），再回炉专训。" };
  }
  if (stageId === "queen-nest") {
    const ready = bestCover(pool, ["queen"]);
    if (ready) return { kind: "ready", text: `「${ready.name}」练过母后。记住：她会转身护背，后背裂开后还会重新封上；别让潮水全被护卫拖住。` };
    if (beaten) return null;
    if (hasSamples(c, ["queen"])) {
      return { kind: "train", text: "库里已有母后样本。先回炉用母后和护卫的记录开一炉，再出征——她不是加大一号的铁壳虫。" };
    }
    return { kind: "collect", text: "母后会转身、召唤、踩地。第一次可以先去见一面、把样本带回来（收兵也行），再针对性训练。" };
  }
  if (stageId === "dusk-highland") {
    const kinds: EnemyKind[] = ["beetle", "bomber", "ant", "crab", "frog"];
    const ready = bestCover(pool, kinds, 3);
    if (ready) return { kind: "ready", text: `「${ready.name}」见过几种混编对手。这里什么都有，挤成一团会被炸、被扫、被孢子找上门。` };
    if (beaten) return null;
    if (hasSamples(c, kinds)) {
      return { kind: "train", text: "只练过一门的批次在这里最容易露馅。用高地带回来的混编样本，开一炉「稳定泛化」再上。" };
    }
    return { kind: "note", text: "全混编。只练过一门的潮水会在这里露馅，输了就把混编样本补进炉里。" };
  }
  if (stageId === "dusk-mix") {
    const ready = bestCover(pool, ["frog"]) || bestCover(pool, ["slime"]);
    if (ready || beaten) return null;
    if (hasSamples(c, ["frog", "slime"])) {
      return { kind: "train", text: "只练过铁壳的批次，到了毒雾里可能会露出马脚。把毒蛙或软泥的样本补进炉里再来。" };
    }
    return { kind: "note", text: "铁壳还在，但毒蛙和软泥混进了队列。输了不是要加攻击，是样本还不够杂。" };
  }
  if (stageId === "catch-pasture") {
    return { kind: "note", text: "目标是拖回活体，不是做成标本。用「集中网鼠」把网撒在岸上，刀要收着点。" };
  }
  if (stageId === "west-road") {
    return { kind: "note", text: "车跑起来就不好追。网要甩到它们前面，而不是跟在屁股后面。" };
  }
  if (stageId === "bomb-greenhouse") {
    const ready = bestCover(pool, ["bomber"]);
    if (ready) return { kind: "ready", text: "引信亮起时要散开。紧急散开（1）就是为这一下准备的。" };
    if (hasSamples(c, ["bomber"])) return { kind: "train", text: "库里已有爆囊样本。开一炉让它们学会咬一口就退，再进温室。" };
    return { kind: "note", text: "爆囊虫受重伤会点燃引信。第一次可以先去收集样本；挤在一起只会给爆炸送人头。" };
  }
  if (stageId === "ant-pass") {
    return { kind: "note", text: "工蚁专挑落单的鼠。潮水要收拢成块往前走，不要分成细线钻狭道。" };
  }
  if (stageId === "crab-estuary") {
    return { kind: "note", text: "钳子只扫正前方。围成一圈，比在钳口排队活得久。" };
  }
  if (stageId === "gold-hunt") {
    return { kind: "note", text: "稀有变种只有活捉才算数。杀光了就只剩普通样本。" };
  }
  return null;
}

export function firstSelectTip(c: Campaign, stageId: string): TipId | null {
  if (stageId === "spore-watch" && !hasSeen(c, "stage-spore")) return "stage-spore";
  if (stageId === "queen-nest" && !hasSeen(c, "stage-queen")) return "stage-queen";
  if (stageId === "dusk-highland" && !hasSeen(c, "stage-highland")) return "stage-highland";
  if (stageId === "dusk-mix" && !hasSeen(c, "dusk-overfit")) return "dusk-overfit";
  if (stageId === "catch-pasture" && !hasSeen(c, "stage-capture")) return "stage-capture";
  if (stageId === "west-road" && !hasSeen(c, "stage-convoy")) return "stage-convoy";
  return null;
}

export function stepsEl(c: Campaign, screen: string, cls = "guide-steps"): HTMLElement {
  const row = el("ol", { class: cls });
  for (const s of firstLoop(c, screen)) {
    row.append(el("li", { class: `st${s.done ? " done" : ""}${s.now ? " now" : ""}`, text: s.label }));
  }
  return row;
}

export function dockEl(tip: DockTip): HTMLElement {
  return el("div", { class: "guide-dock hit", "data-tip": tip.id },
    el("div", { class: "g-body" },
      el("div", { class: "g-k", text: tip.kicker }),
      el("div", { text: tip.text }),
    ),
    el("button", { class: "btn ghost small g-ok", text: "知道了" }),
  );
}

/** Bind the dismiss button after insertion (el() has no onClick helper for this shape). */
export function bindDock(node: HTMLElement, onDismiss: () => void): HTMLElement {
  const b = node.querySelector(".g-ok");
  if (b) b.addEventListener("click", (ev) => { ev.preventDefault(); ev.stopPropagation(); onDismiss(); });
  return node;
}

export function pulse(root: ParentNode, selector: string | undefined): void {
  root.querySelectorAll(".guide-pulse").forEach((n) => n.classList.remove("guide-pulse"));
  if (!selector) return;
  const t = root.querySelector(selector);
  if (t) t.classList.add("guide-pulse");
}

export const BRIEF: { k: string; lines: string[]; next: string }[] = [
  {
    k: "任命 01 / 03",
    lines: [
      "你是「鼠鼠勇者计划」的负责人。不用操纵某一只鼠鼠——潮水自己会冲。",
      "你要做的是训练一批模板，再把它们复制成几百只，看它们如何流动、包围、失控。",
    ],
    next: "继续",
  },
  {
    k: "任命 02 / 03",
    lines: [
      "第一场几乎注定会输。铁壳虫的正面几乎咬不动，那不是故障。",
      "把失败的原因带回来，送进训练炉，比把牙齿留在壳上更有用。",
    ],
    next: "继续",
  },
  {
    k: "任命 03 / 03",
    lines: [
      "战场上只有三个指令：紧急散开（1）、集中网鼠（2，再点战场）、提前收兵保样本（3）。第一场它们救不了正面硬撞。",
      "回来之后：开炉 → 看报表里的数字 → 把首选存进档案 → 再战同一座丘陵，看走位变了没有。",
    ],
    next: "出征 · 铁壳丘陵",
  },
];

export const RECAP_SECTIONS: { k: string; lines: string[] }[] = [
  {
    k: "开场怎么走",
    lines: [
      "第一场铁壳丘陵几乎必输。看它们把牙齿砸在壳正面，把失败记录带回来。",
      "三个指令：1 紧急散开，2 集中网鼠（再点战场上的位置），3 提前收兵保样本。救不了正面硬撞。",
      "回训练炉，失败记录会勾好。开一炉，看报表里的数字，把首选存进档案，再战看走位。",
    ],
  },
  {
    k: "再往后",
    lines: [
      "「出征」页顶部就是战役地图。再战胜利后分出三条岔路，任意通关两处打开下一层。",
      "孢子哨塔和母后巢穴需要针对性训练：先打一场收集样本（输了也算），再回炉专训，验证场不够就先升级设施。",
      "进度会自动保存。这些提示可以随时关掉，也可以再打开看一遍。",
    ],
  },
];

export const BATTLE_COPY = {
  firstWatch: "先看着。未训练的剑鼠会把牙齿砸在壳正面。三个指令只是应急，不是胜负手。",
  firstFront: "看见了吗？它们在甲壳正面排队咬。这就是待会训练要改掉的走位。",
  firstRetreat: "正面没有出路。样本够了可以按 3 提前收兵，也可以把这场失败看完——记录都会入库。",
  firstScatter: "散开救不了正面硬撞。失败记录才是这关的收获。",
  rematch: "还是那些壳。看潮水会不会绕到侧面——你刚训的就是这个。壳裂之后如果挤成一团，可以按 1 散开。",
  rematchNet: "漏网的壳可以按 2，再点它，让网鼠把网甩过去。",
  netAim: "再点战场上的位置，网鼠会把网撒过去。",
  speed: "看得慢的话，左下角设置里可以把战斗调成 2×。",
};
