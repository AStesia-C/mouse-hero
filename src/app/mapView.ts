import { CAMPAIGN, campaignEdges, isUnlocked, nodeOf, type CampaignNode } from "../sim/campaign";
import { getStage } from "../sim/stages";
import { ENEMY_DEFS } from "../sim/catalog";
import { ENEMY_LABEL, type EnemyKind, type StageDef, type TerrainKind } from "../sim/types";
import { el } from "../ui/dom";
import type { Campaign } from "./state";
import type { Template } from "../sim/types";
import { stageAdvice } from "./guide";

const TERRAIN_WORD: Record<TerrainKind, string> = {
  rock: "石崖（挡路）",
  water: "浅水（鼠变慢，软泥更快）",
  high: "高地（站上去多咬一口、少挨一口）",
  bramble: "荆棘（又慢又扎）",
};

export function defaultNode(c: Campaign): string {
  const order = CAMPAIGN.filter((n) => c.unlocked.includes(n.id) && !c.cleared.includes(n.id) && n.kind !== "tutorial");
  const main = order.find((n) => n.kind !== "side");
  return (main ?? order[0])?.id ?? (c.unlocked.includes("iron-hill-rematch") ? "iron-hill-rematch" : "iron-hill");
}

function reqText(n: CampaignNode): string {
  if (n.requires?.length) return `需要先通关：${n.requires.map((r) => getStage(r).name).join("、")}`;
  if (n.requiresAny) return `通关以下任意 ${n.requiresAny.n} 处：${n.requiresAny.of.map((r) => getStage(r).name).join(" / ")}`;
  return "";
}

export function enemySummary(stage: StageDef): string {
  const counts = new Map<EnemyKind, number>();
  for (const w of stage.enemies) counts.set(w.kind, (counts.get(w.kind) ?? 0) + w.count);
  return [...counts.entries()].map(([k, n]) => `${ENEMY_LABEL[k]} ×${n}`).join("　");
}

export function rareSummary(stage: StageDef): string {
  const names = stage.enemies.filter((w) => w.rare).map((w) => ENEMY_DEFS[w.kind].rareName).filter(Boolean);
  return names.length ? `可能出现稀有变种：${[...new Set(names)].join("、")}` : "";
}

/** Phone map: label side per node, chosen so no label overlaps a dot or another label on the 960px board. */
const PHONE_LBL_SIDE: Record<string, "above" | "left" | "right"> = {
  "catch-pasture": "above",
  "bomb-greenhouse": "above",
  "west-road": "left",
  "ant-pass": "left",
};

export interface MapCallbacks {
  selected: string;
  onSelect: (id: string) => void;
}

export function campaignMap(c: Campaign, cb: MapCallbacks): HTMLElement {
  const cleared = new Set(c.cleared);
  const played = new Set(c.played);
  if (c.flags.firstBattleDone) played.add("iron-hill");
  const board = el("div", { class: "map-board hit" });
  const inner = el("div", { class: "map-inner" });
  board.append(inner);
  // tunnels between nodes
  const svgNS = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(svgNS, "svg");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.classList.add("map-lines");
  for (const [a, b] of campaignEdges()) {
    const na = nodeOf(a);
    const nb = nodeOf(b);
    if (!na || !nb) continue;
    const line = document.createElementNS(svgNS, "path");
    const mx = (na.x + nb.x) / 2;
    line.setAttribute("d", `M ${na.x} ${na.y} C ${mx} ${na.y}, ${mx} ${nb.y}, ${nb.x} ${nb.y}`);
    const lit = cleared.has(a) || (a === "iron-hill" && played.has(a));
    line.setAttribute("class", lit ? "lit" : "");
    line.setAttribute("vector-effect", "non-scaling-stroke");
    svg.append(line);
  }
  inner.append(svg);

  for (const n of CAMPAIGN) {
    const stage = getStage(n.id);
    const open = c.unlocked.includes(n.id) && isUnlocked(n, cleared, played);
    const done = cleared.has(n.id) || (n.kind === "tutorial" && played.has(n.id));
    const cls = ["map-node", n.kind, open ? "open" : "locked", done ? "done" : "", cb.selected === n.id ? "sel" : ""].join(" ");
    const side = PHONE_LBL_SIDE[n.id];
    const node = el("button", { class: `${cls}${side ? ` lbl-${side}` : ""}`, style: `left:${n.x}%;top:${n.y}%` },
      el("span", { class: "dot", text: done ? "✓" : n.kind === "boss" ? "♛" : open ? "" : "?" }),
      el("span", { class: "lbl", text: open || done ? stage.name : "？？？" }),
    );
    node.addEventListener("click", () => cb.onSelect(n.id));
    inner.append(node);
  }
  const sc = el("div", { class: "map-scroll hit" }, board);
  return sc;
}

export function nodeDetail(c: Campaign, id: string, deploy: Template[] = []): { el: HTMLElement; open: boolean; stage: StageDef } {
  const n = nodeOf(id)!;
  const stage = getStage(id);
  const open = c.unlocked.includes(id);
  const done = c.cleared.includes(id);
  const box = el("div", { class: "map-detail" });
  if (!open) {
    box.append(
      el("div", { class: "mode", text: "未解锁" }),
      el("h3", { text: "？？？" }),
      el("p", { class: "meta", text: reqText(n) }),
    );
    return { el: box, open, stage };
  }
  const terrain = [...new Set((stage.terrain ?? []).map((p) => p.kind))].map((k) => TERRAIN_WORD[k]);
  const rewardText = n.reward.cheese || n.reward.biomass
    ? c.rewarded.includes(id)
      ? ""
      : `首通奖励：奶酪 +${n.reward.cheese}　生物质 +${n.reward.biomass}`
    : "";
  const parts: (HTMLElement | null)[] = [
    done ? el("div", { class: "mode", text: "已通关" }) : null,
    el("h3", { text: stage.name }),
    el("p", { class: "meta", text: `目标：${stage.objective}　·　时限 ${stage.timeLimit} 秒` }),
    el("p", { class: "meta", text: `敌情：${enemySummary(stage)}` }),
    terrain.length ? el("p", { class: "meta", text: `地形：${terrain.join("；")}` }) : null,
    rareSummary(stage) ? el("p", { class: "meta rare", text: rareSummary(stage) }) : null,
    rewardText ? el("p", { class: "meta reward", text: rewardText }) : null,
  ];
  const adv = stageAdvice(c, id, deploy);
  if (adv) parts.push(el("p", { class: `advice ${adv.kind}`, text: adv.text }));
  for (const x of parts) if (x) box.append(x);
  return { el: box, open, stage };
}
