import Phaser from "phaser";
import { BattleScene } from "../view/BattleScene";
import { BattleSim, type DeployGroup } from "../sim/battle";
import { STAGES, getStage } from "../sim/stages";

function debugSword(field?: string): Template {
  const t = referenceFlankSword();
  if (!field) return stockTemplate("sword");
  const extra: Record<string, Partial<Template["weights"]>> = {
    armor: {},
    blast: { kite: 1.3 },
    swarm: { phalanx: 1.3, cohesion: 0.9 },
    large: { surround: 1.3, kite: 0.3 },
    structure: { siege: 1.3 },
    mixed: { kite: 0.8, phalanx: 0.8, surround: 0.8, siege: 0.8, danger: 0.9, preSpread: 0.9 },
  };
  return { ...t, name: `参照·${field}`, weights: { ...t.weights, ...(extra[field] ?? {}) } };
}

function nodeExists(id: string): boolean {
  return STAGES.some((s) => s.id === id);
}
import { stockTemplate, allStock, referenceFlankSword } from "../sim/templates";
import { stacksFromBattle } from "../sim/samples";
import { generateCandidates, evaluateCandidates, type TrainConfig } from "../sim/training";
import { buildReport, type ReportCard } from "../sim/report";
import type { BattleEvent, CommandKind, MouseRole, StageDef, Template, TrainGoal } from "../sim/types";
import { ENEMY_LABEL, GOAL_LABEL, MODE_LABEL, ROLE_LABEL, SAMPLE_LABEL } from "../sim/types";
import { el, clear, fmt } from "../ui/dom";
import {
  ARCHIVE_SIZE,
  DEFAULT_MIX,
  MAX_DEPLOY_TEMPLATES,
  MAX_MICE,
  addSamples,
  deployCost,
  findTemplate,
  newCampaign,
  openStages,
  saveToSlot,
  loadCampaign,
  saveCampaign,
  hasSave,
  clearSave,
  recordResult,
  type Campaign,
} from "./state";
import { campaignMap, defaultNode, nodeDetail } from "./mapView";
import type { WorkerDone, WorkerError, WorkerProgress, WorkerTrainRequest } from "../workers/trainWorker";

type Screen =
  | "title"
  | "brief"
  | "battle"
  | "debrief"
  | "base"
  | "training"
  | "preview"
  | "report"
  | "workshop";

export class GameApp {
  private readonly ui: HTMLElement;
  private readonly game: Phaser.Game;
  private scene: BattleScene | null = null;
  private campaign: Campaign = loadCampaign() ?? newCampaign();
  private selectedNode = "";
  private screen: Screen = "title";
  private logLines: string[] = [];
  private awaitingNet = false;
  private lastStage: StageDef | null = null;
  private lastSim: BattleSim | null = null;
  private baseTab: "samples" | "furnace" | "archive" | "workshop" | "reports" = "furnace";
  private trainDraft: {
    role: MouseRole;
    templateId: string;
    sampleIds: string[];
    goal: TrainGoal;
    highRisk: boolean;
    count: number;
  } = {
    role: "sword",
    templateId: "stock-sword",
    sampleIds: [],
    goal: "specialize",
    highRisk: false,
    count: 192,
  };
  private report: ReportCard | null = null;
  private trained: Template[] = [];
  private deployPicks: { templateId: string; count: number }[] = [];
  private worker: Worker | null = null;
  private coach = "";

  constructor() {
    this.ui = document.getElementById("ui-root")!;
    this.game = new Phaser.Game({
      type: Phaser.AUTO,
      parent: "game-root",
      backgroundColor: "#1a1410",
      scale: {
        mode: Phaser.Scale.RESIZE,
        width: window.innerWidth,
        height: window.innerHeight,
        autoCenter: Phaser.Scale.CENTER_BOTH,
      },
      render: { antialias: true, powerPreference: "high-performance" },
      scene: [BattleScene],
      banner: false,
    });
    this.game.events.once("ready", () => {
      this.scene = this.game.scene.getScene("battle") as BattleScene;
    });
  }

  start(): void {
    const tryGo = (): void => {
      this.scene = (this.game.scene.getScene("battle") as BattleScene) ?? this.scene;
      if (this.scene && this.scene.textures.exists("mouse-sword")) {
        this.showTitle();
        return;
      }
      window.setTimeout(tryGo, 50);
    };
    tryGo();
    window.addEventListener("keydown", (e) => this.onKey(e));
    if (new URLSearchParams(window.location.search).has("debug")) this.exposeDebug();
  }

  private showTitle(): void {
    this.screen = "title";
    this.ambientField();
    this.renderOverlay(() => {
      const brand = el("div", { class: "brand" },
        el("div", { class: "kicker", text: "MOUSE HERO PROJECT" }),
        el("h1", { text: "鼠鼠勇者" }),
        el("p", { class: "tag", text: "它们很小。它们很多。它们可以学会。" }),
      );
      const saved = hasSave() && this.campaign.flags.firstBattleDone;
      const start = el("button", { class: "btn hit" }, saved ? "继续计划" : "开始计划");
      start.addEventListener("click", () => {
        if (saved) {
          this.baseTab = this.campaign.flags.firstTrainDone ? "workshop" : "furnace";
          if (!this.campaign.flags.firstTrainDone) this.primeTutorialTrain();
          this.showBase();
        } else this.showBrief(0);
      });
      const row = el("div", { class: "row hit", style: "gap:10px;justify-content:center" }, start);
      if (saved) {
        const fresh = el("button", { class: "btn ghost small hit" }, "重新开始");
        fresh.addEventListener("click", () => {
          if (!window.confirm("清空当前存档，从第一场重新开始？")) return;
          clearSave();
          this.campaign = newCampaign();
          this.deployPicks = [];
          this.showBrief(0);
        });
        row.append(fresh);
      }
      return el("div", { class: "overlay" }, brand, row);
    });
  }

  private showBrief(step: number): void {
    this.screen = "brief";
    const beats = [
      {
        k: "任命 01 / 03",
        lines: [
          "你是「鼠鼠勇者计划」的负责人。",
          "表层看起来，是热血勇者出征：为了王国、奶酪和荣耀，它们前赴后继。",
          "底层的工作，是训练、筛选、量产。",
        ],
        next: "继续",
      },
      {
        k: "任命 02 / 03",
        lines: [
          "单只鼠鼠并不聪明。潮水才是武器。",
          "你要做的不是给某一只加攻击，而是训练一批模板，再把它们复制成几百只，看它们如何流动、包围、失控。",
        ],
        next: "继续",
      },
      {
        k: "任命 03 / 03",
        lines: [
          "第一场不必求胜。铁壳虫的正面几乎咬不动——把失败的原因带回来，比把牙齿留在壳上更有用。",
          "战场上你有三个有限指令：紧急散开、集中网鼠、提前收兵保样本。其余的，交给潮水。",
        ],
        next: "出征 · 铁壳丘陵",
      },
    ];
    const b = beats[step]!;
    this.renderOverlay(() => {
      const body = el("div", { class: "brief-card hit" },
        el("div", { class: "step", text: b.k }),
        ...b.lines.map((t) => el("p", { text: t })),
        el("div", { class: "row" }, this.btn(b.next, () => {
          if (step < 2) this.showBrief(step + 1);
          else this.startStage(getStage("iron-hill"), this.stockDeploy(460), true, true);
        })),
      );
      return el("div", { class: "overlay thin" }, body);
    });
  }

  private startStage(stage: StageDef, deploy: DeployGroup[], free: boolean, cinema: boolean): void {
    this.lastStage = stage;
    void free;
    this.logLines = [];
    this.awaitingNet = false;
    const seed = stage.seed + (this.campaign.flags.firstBattleDone ? 3 : 0);
    const sim = new BattleSim({ stage, deploy, seed });
    this.lastSim = sim;
    this.screen = "battle";
    this.coach = stage.tutorialLoss
      ? "潮水会自己冲上去。先看它们怎么撞上甲壳。三个指令只是应急，不是胜负手。"
      : stage.id === "iron-hill-rematch"
        ? "还是那些壳。看看这一次，潮水还会不会撞在鼻尖上。"
        : "";
    this.renderHud(sim, stage);
    this.waitScene(() => {
      this.scene!.play(sim, "battle", {
        onEvent: (ev) => this.onBattleEvent(ev),
        onEnd: () => this.showDebrief(sim, stage, deploy),
        onWorldClick: (x, y) => {
          if (!this.awaitingNet) return;
          sim.issue({ kind: "netFocus", x, y });
          this.awaitingNet = false;
          this.scene!.awaitingNet = false;
          this.log("网鼠正在赶往指定位置");
          this.renderHud(sim, stage);
        },
      });
      void cinema;
    });
  }

  private renderHud(sim: BattleSim, stage: StageDef): void {
    this.render(() => {
      const hud = el("div", { class: "hud" });
      const left = el("div", { class: "pill" },
        el("div", { class: "k", text: `${MODE_LABEL[stage.mode]} · ${stage.name}` }),
        el("div", { class: "v", text: stage.objective }),
        el("div", { class: "sub", "data-hud": "objective-sub", text: this.objectiveSub(sim, stage) }),
      );
      const mid = el("div", { class: "pill" },
        el("div", { class: "k", text: "批次存活" }),
        el("div", { class: "v", "data-hud": "mice", text: `${fmt(sim.stats.miceAlive)} / ${fmt(sim.stats.miceStart)}` }),
        taggedBar(sim.stats.miceAlive / Math.max(1, sim.stats.miceStart)),
      );
      const right = el("div", { class: "pill" },
        el("div", { class: "k", text: "样本 / 捕获" }),
        el("div", { class: "v", "data-hud": "samples", text: `${fmt(sim.stats.samplesCombat + sim.stats.samplesFailure)} · 活体 ${fmt(sim.stats.captured)}` }),
        el("div", { class: "sub", "data-hud": "enemies", text: `敌方剩余 ${fmt(sim.stats.enemiesAlive)}` }),
      );
      hud.append(el("div", { class: "hud-top" }, left, mid, right));

      if (this.coach) hud.append(el("div", { class: "coach", text: this.coach }));

      if (this.logLines.length) {
        const log = el("div", { class: "log" });
        for (const [i, line] of this.logLines.slice(-5).entries()) {
          log.append(el("div", { class: i < this.logLines.slice(-5).length - 1 ? "dim" : "", text: line }));
        }
        hud.append(log);
      }

      const cmds = el("div", { class: "cmd-bar hit" });
      cmds.append(this.cmdBtn("1", "紧急散开", "拉开间距，躲毒雾或冲击", "scatter", sim, stage));
      cmds.append(this.cmdBtn("2", "集中网鼠", "再点战场，把网撒过去", "netFocus", sim, stage));
      cmds.append(this.cmdBtn("3", "提前收兵", "撤离并保住已有样本", "retreat", sim, stage));
      hud.append(cmds);

      hud.append(el("div", { class: "hint", text: "拖动平移 · 滚轮缩放 · 1 / 2 / 3 快捷指令" }));

      const dbg = el("details", { class: "debug hit" },
        el("summary", { text: "调试面板（默认收起）" }),
        el("pre", { text: this.debugText(sim) }),
      );
      hud.append(dbg);
      return hud;
    });
    this.queueHudTick(sim, stage);
  }

  private hudTimer = 0;
  private queueHudTick(sim: BattleSim, stage: StageDef): void {
    window.clearInterval(this.hudTimer);
    this.hudTimer = window.setInterval(() => {
      if (this.screen !== "battle" || this.lastSim !== sim) {
        window.clearInterval(this.hudTimer);
        return;
      }
      if (!this.patchHud(sim, stage)) this.renderHud(sim, stage);
    }, 200);
  }

  private patchHud(sim: BattleSim, stage: StageDef): boolean {
    const root = this.ui.querySelector(".hud");
    if (!root) return false;
    const set = (key: string, text: string) => {
      const n = root.querySelector(`[data-hud="${key}"]`);
      if (n) n.textContent = text;
    };
    set("objective-sub", this.objectiveSub(sim, stage));
    set("mice", `${fmt(sim.stats.miceAlive)} / ${fmt(sim.stats.miceStart)}`);
    set("samples", `${fmt(sim.stats.samplesCombat + sim.stats.samplesFailure)} · 活体 ${fmt(sim.stats.captured)}`);
    set("enemies", `敌方剩余 ${fmt(sim.stats.enemiesAlive)}`);
    const bar = root.querySelector<HTMLElement>("[data-hud=bar]");
    if (bar) bar.style.width = `${Math.round((sim.stats.miceAlive / Math.max(1, sim.stats.miceStart)) * 100)}%`;
    const log = root.querySelector(".log");
    if (log) {
      log.replaceChildren();
      for (const [i, line] of this.logLines.slice(-5).entries()) {
        const d = document.createElement("div");
        if (i < this.logLines.slice(-5).length - 1) d.className = "dim";
        d.textContent = line;
        log.append(d);
      }
    }
    const dbg = root.querySelector("pre");
    if (dbg) dbg.textContent = this.debugText(sim);
    const coach = root.querySelector(".coach");
    if (coach && this.coach) coach.textContent = this.coach;
    void stage;
    return true;
  }

  private cmdBtn(hot: string, title: string, desc: string, kind: CommandKind, sim: BattleSim, stage: StageDef): HTMLButtonElement {
    const b = el("button", { class: `cmd hit${this.awaitingNet && kind === "netFocus" ? " active" : ""}` },
      el("div", { class: "n", text: hot }),
      el("div", { class: "t", text: title }),
      el("div", { class: "n", text: desc }),
    ) as unknown as HTMLButtonElement;
    // el returns button if tag is button
    const btn = el("button", { class: `cmd hit${this.awaitingNet && kind === "netFocus" ? " active" : ""}` }) as HTMLButtonElement;
    btn.append(
      el("div", { class: "n", text: `指令 ${hot}` }),
      el("div", { class: "t", text: title }),
      el("div", { class: "n", text: desc }),
    );
    const ok = sim.canCommand(kind);
    btn.disabled = !ok && kind !== "netFocus";
    if (!ok && kind !== "netFocus") btn.disabled = true;
    if (!sim.canCommand(kind)) btn.disabled = true;
    btn.addEventListener("click", () => this.useCommand(kind, sim, stage));
    void b;
    return btn;
  }

  private useCommand(kind: CommandKind, sim: BattleSim, stage: StageDef): void {
    if (kind === "netFocus") {
      if (!sim.canCommand("netFocus")) return;
      this.awaitingNet = true;
      if (this.scene) this.scene.awaitingNet = true;
      this.log("点击战场，选择撒网位置");
      this.renderHud(sim, stage);
      return;
    }
    if (sim.issue({ kind })) {
      if (kind === "scatter") this.log("紧急散开！");
      if (kind === "retreat") this.log("收兵令已下，保护样本撤离。");
      this.renderHud(sim, stage);
    }
  }

  private onBattleEvent(ev: BattleEvent): void {
    this.log(ev.text);
    if (ev.kind === "shellCrack") this.coach = ev.text.includes("巨钳") ? "被围住的巨钳转不过身。围，比挤更管用。" : "侧后的壳裂了。这就是训练要找的裂缝。";
    else if (ev.kind === "blast" && ev.text.includes("带走")) this.coach = "爆炸只奖励挤在一起的批次。带爆炸样本回炉，它们会学会咬一口就退。";
    else if (ev.kind === "sweep" && ev.text.includes("排队")) this.coach = "钳子只扫正前方。围成一圈的批次，会比排队的活得久。";
    else if (ev.kind === "spore") this.coach = "孢子弹专挑最密的地方。只追活物的潮水不会主动去拆塔。";
    else if (ev.kind === "rare") this.coach = "稀有变种只有活捉才算数。网鼠和留手的批次在这里值钱。";
    else if (ev.kind === "summon") this.coach = "母后在补护卫。别让潮水全被护卫拖住。";
    else if (ev.text.includes("正面几乎咬不动") && this.campaign.flags.firstBattleDone === false) {
      this.coach = "正面没有出路。把这些失败记录带回去——它们比胜利更有用。";
    }
  }

  private log(text: string): void {
    if (this.logLines[this.logLines.length - 1] === text) return;
    this.logLines.push(text);
    if (this.logLines.length > 12) this.logLines.shift();
  }

  private showDebrief(sim: BattleSim, stage: StageDef, deploy: DeployGroup[]): void {
    if (sim.outcome === "running" || sim.ambient) return;
    if (this.screen === "debrief" || this.screen === "base" || this.screen === "report") return;
    window.clearInterval(this.hudTimer);
    this.screen = "debrief";
    const st = sim.stats;
    const kinds = [...new Set(sim.enemies.map((e) => e.kind))];
    const incoming = stacksFromBattle(stage, st, kinds);
    this.campaign = addSamples(this.campaign, incoming);
    this.campaign.cheese += st.cheeseLoot;
    this.campaign.biomass += st.biomassLoot;
    const first = stage.tutorialLoss && !this.campaign.flags.firstBattleDone;
    if (first) this.campaign.flags.firstBattleDone = true;
    if (stage.id === "iron-hill-rematch" && sim.outcome === "victory") this.campaign.flags.rematchDone = true;
    const reward = recordResult(this.campaign, stage.id, sim.outcome === "victory");
    this.persist();
    const extraStats: HTMLElement[] = [];
    if (st.blastDeaths) extraStats.push(stat("被炸飞", fmt(st.blastDeaths)));
    if (st.sweepDeaths) extraStats.push(stat("被扫倒", fmt(st.sweepDeaths)));
    if (st.swarmDeaths) extraStats.push(stat("被分食", fmt(st.swarmDeaths)));
    if (st.poisonDeaths) extraStats.push(stat("毒雾倒下", fmt(st.poisonDeaths)));
    if (st.structuresTotal) extraStats.push(stat("拆塔", `${st.structuresDestroyed} / ${st.structuresTotal}`));
    if (st.rareSeen) extraStats.push(stat("稀有活捉", `${st.rareCaptured} / ${st.rareSeen}`));

    const title =
      sim.outcome === "victory" ? "战报 · 胜利" :
      sim.outcome === "retreated" ? "战报 · 收兵" :
      sim.outcome === "timeout" ? "战报 · 时间耗尽" : "战报 · 潮水散尽";

    const lead = first
      ? (sim.outcome === "victory"
        ? "它们硬是把壳磨穿了，但牙齿的损耗不成比例。正面不是办法——把这些记录送进训练炉，教它们走后面。"
        : "正面撞击甲壳的损耗，超出预计。但失败本身就是样本。壳还在，数据也在。")
      : stage.id === "iron-hill-rematch"
        ? (sim.outcome === "victory"
          ? "还是那些壳。这一次潮水没有撞在鼻尖上——它们绕过去了。"
          : "壳仍然难啃，但走位已经和第一场不一样。把新的记录补进炉里。")
        : this.debriefLead(sim, stage);

    this.render(() => {
      const modal = el("div", { class: "modal hit" },
        el("h2", { text: title }),
        el("p", { class: "lead", text: lead }),
        el("div", { class: "stat-grid" },
          stat("存活", `${fmt(st.miceAlive)} / ${fmt(st.miceStart)}`),
          stat("击杀", fmt(st.enemiesKilled)),
          stat("活体捕获", fmt(st.captured)),
          stat("正面啃击", fmt(st.frontHits)),
          stat("侧后破口", fmt(st.rearHits)),
          stat("用时", `${st.time.toFixed(0)} 秒`),
          ...extraStats,
        ),
        reward ? el("p", { class: "note reward", text: `首次通关：奶酪 +${reward.cheese}，生物质 +${reward.biomass}（${reward.note}）。` }) : null,
        el("p", { class: "note", text: `入库：${incoming.map((s) => `${s.label} ×${s.count}`).join("，") || "无"}。奶酪 +${st.cheeseLoot}，生物质 +${st.biomassLoot}。` }),
        this.compareLine(sim, stage, deploy),
        el("div", { class: "row" }, this.btn(first ? "回炉，用失败训练它们" : "返回基地", () => {
          if (first) {
            this.baseTab = "furnace";
            this.primeTutorialTrain();
            this.showBase();
          } else {
            openStages(this.campaign);
            this.baseTab = "samples";
            this.selectedNode = "";
            this.showBase();
          }
        })),
      );
      return el("div", { class: "shade" }, modal);
    });
    void deploy;
  }

  private compareLine(sim: BattleSim, stage: StageDef, deploy: DeployGroup[]): HTMLElement {
    const usedTrained = deploy.some((d) => d.template.origin === "trained" || d.template.origin === "mutant");
    const rear = sim.stats.rearHits;
    const front = sim.stats.frontHits;
    let text = "";
    if (stage.id === "iron-hill" && !usedTrained) {
      text = `这一场几乎都在正面耗牙齿（正面 ${fmt(front)} / 侧后 ${fmt(rear)}）。训练炉会用这些记录，教它们绕到壳后面去。`;
    } else if (stage.id === "iron-hill-rematch" && usedTrained) {
      text = `破甲方式已经变了：侧后 ${fmt(rear)}，正面 ${fmt(front)}。不是伤害数字偷偷加了，是潮水的形状变了。`;
    } else if (stage.id === "dusk-mix" && usedTrained && sim.stats.poisonDeaths > 40) {
      text = `铁壳被打开了，但毒雾里倒下了 ${fmt(sim.stats.poisonDeaths)} 只。它们可能只熟一种对手——样本库里如果还没有毒性记录，可以再补一炉。`;
    }
    return text ? el("p", { text }) : el("p");
  }

  private debriefLead(sim: BattleSim, stage: StageDef): string {
    if (stage.mode === "capture") {
      return sim.outcome === "victory"
        ? "活体拖回来了。杀光它们会让训练炉嫌样本太死——这次分寸还不错。"
        : "活体配额没凑齐。网要更早，刀要更慢。";
    }
    if (stage.mode === "convoy") {
      return sim.outcome === "victory"
        ? "车队在路口被截停。预判比追尾更管用。"
        : "车已经跑出道路。下一炉可以把网放到它们前面。";
    }
    const s = sim.stats;
    const win = sim.outcome === "victory";
    if (stage.mode === "siege") {
      return win
        ? `${s.structuresTotal} 座哨塔全倒，孢子雨里倒下 ${s.poisonDeaths} 只。`
        : `拆掉 ${s.structuresDestroyed} / ${s.structuresTotal} 座塔。孢子雨里倒下 ${s.poisonDeaths} 只——潮水多半在追着活物跑。`;
    }
    if (stage.mode === "boss") {
      return win
        ? `母后倒下了。用时 ${s.time.toFixed(0)} 秒，被踩飞、扫倒 ${s.sweepDeaths} 只。巢穴第一次安静下来。`
        : `母后还站着。被踩飞、扫倒 ${s.sweepDeaths} 只。看看它们是不是总在她转身时被逮住。`;
    }
    if (s.blastDeaths > s.miceStart * 0.3) {
      return `${win ? "赢了，但" : ""}爆炸带走了 ${s.blastDeaths} 只。引信亮起时，潮水还挤在一起。`;
    }
    if (s.sweepDeaths > s.miceStart * 0.3) {
      return `${win ? "赢了，但" : ""}钳子扫倒了 ${s.sweepDeaths} 只。它们在钳子前排队。`;
    }
    if (s.swarmDeaths > s.miceStart * 0.15) {
      return `${win ? "清掉了蚁群，但" : ""}落单被分食的有 ${s.swarmDeaths} 只。`;
    }
    return win ? "前哨清空。把新的样本分拣入库。" : "潮水散尽。至少数据还在。";
  }

  private primeTutorialTrain(): void {
    this.trainDraft = {
      role: "sword",
      templateId: "stock-sword",
      sampleIds: this.campaign.library.filter((s) => s.enemy === "beetle").map((s) => s.id),
      goal: "specialize",
      highRisk: false,
      count: 192,
    };
  }

  /** Preview / QA hooks, only with ?debug in the URL. */
  private exposeDebug(): void {
    const w = window as Window & { __mhDebug?: Record<string, unknown> };
    w.__mhDebug = {
      unlockAll: () => {
        this.campaign.flags.firstBattleDone = true;
        this.campaign.flags.firstTrainDone = true;
        this.campaign.flags.rematchDone = true;
        this.campaign.cleared = ["iron-hill-rematch", "catch-pasture", "west-road", "dusk-mix", "bomb-greenhouse", "ant-pass"];
        this.campaign.played = ["iron-hill", ...this.campaign.cleared];
        this.campaign.cheese = 400;
        openStages(this.campaign);
      },
      base: (tab: typeof this.baseTab, node?: string) => {
        this.baseTab = tab;
        if (node) this.selectedNode = node;
        this.showBase();
      },
      stage: (id: string, field?: string) => {
        const sw = debugSword(field);
        const total = getStage(id).suggestedTotal;
        const deploy: DeployGroup[] = [
          { template: sw, count: Math.round(total * 0.65) },
          { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
          { template: stockTemplate("net"), count: Math.round(total * 0.1) },
          { template: stockTemplate("record"), count: Math.round(total * 0.07) },
        ];
        this.startStage(getStage(id), deploy, true, false);
      },
      speed: (k: number) => {
        if (this.scene) (this.scene as unknown as { stepDt: number }).stepDt = (1 / 30) * k;
      },
    };
  }

  private persist(): void {
    saveCampaign(this.campaign);
  }

  private showBase(): void {
    this.screen = "base";
    this.ambientField();
    openStages(this.campaign);
    this.persist();
    this.render(() => {
      const nav = el("nav", { class: "nav" },
        this.navBtn("samples", "样本库"),
        this.navBtn("furnace", "训练炉"),
        this.navBtn("archive", "模板档案"),
        this.navBtn("workshop", "复制车间"),
        this.navBtn("reports", "训练报表"),
      );
      const work = el("div", { class: "work" }, this.basePanel());
      return el("div", { class: "base" },
        el("div", { class: "base-top" },
          el("div", {},
            el("div", { class: "kicker", text: "MOUSE HERO PROJECT" }),
            el("h1", { text: "地下工坊" }),
          ),
          el("div", { class: "res" },
            el("span", { text: "奶酪 " }, el("b", { text: fmt(this.campaign.cheese) })),
            el("span", { text: "生物质 " }, el("b", { text: fmt(this.campaign.biomass) })),
            el("span", { text: `档案 ${this.campaign.archive.filter(Boolean).length}/${ARCHIVE_SIZE}` }),
          ),
        ),
        el("div", { class: "base-body" }, nav, work),
      );
    });
  }

  private navBtn(id: typeof this.baseTab, label: string): HTMLButtonElement {
    const b = el("button", { class: this.baseTab === id ? "active" : "" }, label) as HTMLButtonElement;
    b.addEventListener("click", () => {
      this.baseTab = id;
      this.showBase();
    });
    return b;
  }

  private basePanel(): HTMLElement {
    switch (this.baseTab) {
      case "samples":
        return this.samplesPanel();
      case "furnace":
        return this.furnacePanel();
      case "archive":
        return this.archivePanel();
      case "workshop":
        return this.workshopPanel();
      case "reports":
        return this.reportsPanel();
    }
  }

  private samplesPanel(): HTMLElement {
    const items = this.campaign.library.length
      ? this.campaign.library.map((s) =>
          el("div", { class: "list-item" },
            el("div", {},
              el("div", { text: s.label }),
              el("div", { class: "meta", text: `质量 ${Math.round(s.quality * 100)}% · ${s.sourceStage ?? "未知来源"}` }),
            ),
            el("div", { text: `×${s.count}` }),
          ),
        )
      : [el("p", { class: "note", text: "库里还没有样本。先出征，把咬过的、失败的、活捉的带回来。" })];
    return el("div", { class: "panel" },
      el("h3", { text: "怪物样本库" }),
      el("p", { class: "note", text: "见过、打过、被击败、活体捕获，是四种不同的数据。活体最金贵，失败记录则专门教它们不要再把牙齿送上正面。" }),
      el("div", { class: "list" }, ...items),
    );
  }

  private furnacePanel(): HTMLElement {
    const c = this.campaign;
    const tutorial = c.flags.firstBattleDone && !c.flags.firstTrainDone;
    const bases = [...allStock(), ...c.archive.filter((t): t is Template => !!t)];
    const unique: Template[] = [];
    for (const t of bases) if (!unique.some((u) => u.id === t.id)) unique.push(t);

    const box = el("div", { class: "panel" },
      el("h3", { text: "鼠鼠训练炉" }),
      el("p", { class: "note", text: tutorial
        ? "用第一场的失败记录开一炉。你只需确认样本和目标——不要手调参数。训完会播一小段验证缩影，再出记录。走位好不好，以这份记录里的数字为准。"
        : "选择基础模板、训练样本和目标。一次生成一批候选，验证场会自动跑完，你只负责看记录、做保存。" }),
    );

    box.append(el("h3", { style: "font-size:18px;margin-top:8px", text: "基础模板" }));
    const row = el("div", { class: "choices" });
    for (const t of unique) {
      const ch = choice(`${ROLE_LABEL[t.role]} · ${t.name}`, t.origin === "stock" ? "库存原模" : `第 ${t.generation} 代`, this.trainDraft.templateId === t.id, () => {
        this.trainDraft.templateId = t.id;
        this.trainDraft.role = t.role;
        this.showBase();
      });
      row.append(ch);
    }
    box.append(row);

    box.append(el("h3", { style: "font-size:18px;margin-top:14px", text: "训练样本" }));
    if (!c.library.length) box.append(el("p", { class: "note", text: "没有样本可训。先去打一场。" }));
    const slist = el("div", { class: "list" });
    for (const s of c.library) {
      const on = this.trainDraft.sampleIds.includes(s.id);
      const item = el("div", { class: `list-item${on ? " selected" : ""}` },
        el("div", {},
          el("div", { text: s.label }),
          el("div", { class: "meta", text: `${SAMPLE_LABEL[s.kind]} · ${ENEMY_LABEL[s.enemy]} ×${s.count}` }),
        ),
      );
      item.addEventListener("click", () => {
        if (on) this.trainDraft.sampleIds = this.trainDraft.sampleIds.filter((id) => id !== s.id);
        else this.trainDraft.sampleIds = [...this.trainDraft.sampleIds, s.id];
        this.showBase();
      });
      slist.append(item);
    }
    box.append(slist);

    box.append(el("h3", { style: "font-size:18px;margin-top:14px", text: "训练目标" }));
    const goals = el("div", { class: "choices" });
    const gd: { id: TrainGoal; t: string; d: string }[] = [
      { id: "specialize", t: "专精击杀", d: "把对这批样本的破甲效率拉到最高。" },
      { id: "generalize", t: "稳定泛化", d: "换一种对手也不至于当场傻住。" },
      { id: "capture", t: "捕获辅助", d: "少误杀，把活体拖回来。" },
    ];
    for (const g of gd) {
      goals.append(choice(g.t, g.d, this.trainDraft.goal === g.id, () => {
        this.trainDraft.goal = g.id;
        this.showBase();
      }));
    }
    box.append(goals);

    const risk = el("label", { class: "toggle" },
      el("input", { type: "checkbox" }),
      el("span", { text: "高风险变异（异常行为会更多，可能出怪才，也可能出事故）" }),
    ) as HTMLLabelElement;
    const input = risk.querySelector("input")!;
    input.checked = this.trainDraft.highRisk;
    input.addEventListener("change", () => { this.trainDraft.highRisk = input.checked; });
    box.append(el("div", { style: "margin:12px 0" }, risk));

    box.append(el("h3", { style: "font-size:18px;margin-top:8px", text: "候选规模" }));
    const counts = el("div", { class: "choices" });
    for (const n of [128, 192, 256, 512]) {
      counts.append(choice(String(n), n >= 256 ? "更慢，更可能出极端个体" : "几秒内出报表", this.trainDraft.count === n, () => {
        this.trainDraft.count = n;
        this.showBase();
      }));
    }
    box.append(counts);

    const go = this.btn("开始批量训练", () => this.beginTraining());
    if (!this.trainDraft.sampleIds.length) go.disabled = true;
    box.append(el("div", { class: "row", style: "margin-top:16px" }, go));
    return box;
  }

  private beginTraining(): void {
    const samples = this.campaign.library.filter((s) => this.trainDraft.sampleIds.includes(s.id));
    if (!samples.length) return;
    const base = findTemplate(this.campaign, this.trainDraft.templateId) ?? stockTemplate(this.trainDraft.role);
    const cfg: TrainConfig = {
      base,
      samples,
      goal: this.trainDraft.goal,
      highRisk: this.trainDraft.highRisk,
      count: this.trainDraft.count,
      seed: (Date.now() ^ (this.campaign.serial * 997)) >>> 0,
      serial: this.campaign.serial,
    };
    this.screen = "training";
    let done = 0;
    this.render(() =>
      el("div", { class: "overlay" },
        el("div", { class: "train-progress" },
          el("h2", { text: "炉火已经升起" }),
          el("p", { text: `正在生成 ${cfg.count} 个候选模板，并送进验证场……` }),
          bar(0),
          el("p", { class: "sub", id: "train-eta", text: "跑完后会抽出本炉首选，在验证场走一小段给你看。" }),
        ),
      ),
    );
    const setProg = (d: number, total: number): void => {
      done = d;
      const b = this.ui.querySelector(".bar > i") as HTMLElement | null;
      if (b) b.style.width = `${Math.round((d / total) * 100)}%`;
      const eta = this.ui.querySelector("#train-eta");
      if (eta) eta.textContent = `验证 ${d} / ${total}`;
    };

    const finish = (report: ReportCard, templates: Template[]): void => {
      this.report = report;
      this.trained = templates;
      this.campaign.lastReport = report;
      this.campaign.reports.unshift(report);
      this.campaign.lastTemplates = templates;
      this.campaign.serial += 1;
      this.playPreview(report, templates, cfg);
    };

    try {
      this.worker?.terminate();
      this.worker = new Worker(new URL("../workers/trainWorker.ts", import.meta.url), { type: "module" });
      this.worker.onmessage = (ev: MessageEvent<WorkerProgress | WorkerDone | WorkerError>) => {
        const msg = ev.data;
        if (msg.type === "progress") setProg(msg.done, msg.total);
        else if (msg.type === "done") finish(msg.report, msg.templates);
        else if (msg.type === "error") this.trainOnMain(cfg, setProg, finish, msg.message);
      };
      this.worker.onerror = () => this.trainOnMain(cfg, setProg, finish);
      const req: WorkerTrainRequest = { type: "train", requestId: 1, config: cfg, serial: this.campaign.serial };
      this.worker.postMessage(req);
    } catch {
      this.trainOnMain(cfg, setProg, finish);
    }
    void done;
  }

  private trainOnMain(
    cfg: TrainConfig,
    setProg: (d: number, t: number) => void,
    finish: (r: ReportCard, t: Template[]) => void,
    _reason?: string,
  ): void {
    const candidates = generateCandidates(cfg);
    window.setTimeout(() => {
      const out = evaluateCandidates(cfg, candidates, setProg);
      finish(buildReport(cfg, out, this.campaign.serial), out.candidates.map((c) => c.template));
    }, 30);
  }

  private playPreview(report: ReportCard, templates: Template[], cfg: TrainConfig): void {
    this.screen = "preview";
    const best = templates.find((t) => t.id === report.best.templateId) ?? templates[0]!;
    const stage: StageDef = {
      id: "preview-armor",
      name: "验证缩影",
      mode: "encounter",
      blurb: "",
      objective: "",
      width: 1100,
      height: 720,
      seed: 71,
      enemies: [{ kind: "beetle", count: 3, spread: 80 }],
      suggestedTotal: 96,
      timeLimit: 10,
    };
    const sim = new BattleSim({
      stage,
      seed: 5,
      deploy: [
        { template: best, count: 70 },
        { template: stockTemplate("shield"), count: 16 },
        { template: stockTemplate("record"), count: 8 },
      ],
    });
    this.render(() =>
      el("div", { class: "hud" },
        el("div", { class: "preview-banner", text: `验证缩影 · ${best.name}　正在演示本炉首选` }),
      ),
    );
    this.waitScene(() => {
      this.scene!.play(sim, "preview", {
        onEnd: () => this.showReport(report, templates, cfg),
      });
      window.setTimeout(() => {
        if (this.screen === "preview") this.showReport(report, templates, cfg);
      }, 8200);
    });
  }

  private showReport(report: ReportCard, templates: Template[], _cfg: TrainConfig): void {
    this.screen = "report";
    if (this.scene) this.scene.paused = true;
    const best = report.best;
    const recButtons = el("div", { class: "row" });
    recButtons.append(this.btn("把首选存进档案", () => this.askSave(templates.find((t) => t.id === best.templateId)!, "best")));
    if (report.mutants[0]) {
      recButtons.append(this.btn(`也看看变异：${report.mutants[0].name}`, () => {
        const t = templates.find((x) => x.id === report.mutants[0]!.templateId);
        if (t) this.askSave(t, "mutant");
      }, "ghost"));
    }
    recButtons.append(this.btn("处理其余候选", () => this.disposeRest(), "ghost"));

    this.render(() => {
      const body = el("div", { class: "report-body" },
        el("div", { class: "report-kicker", text: "工坊训练记录" }),
        el("header", {},
          el("h2", { text: `批次训练报告：${report.batchName}` }),
        ),
        el("p", { class: "muted", text: `候选数量：${report.candidateCount}　样本：${report.sampleText}` }),
        el("p", { class: "muted", text: `验证：${report.validationText}　用时 ${(report.elapsedMs / 1000).toFixed(1)} 秒` }),
        el("div", { class: "report-grid" },
          el("div", { class: "cand" },
            el("div", { class: "report-kicker", text: "本炉首选" }),
            el("h3", { text: best.name }),
            el("ul", {}, ...best.lines.map((l) => el("li", { text: l }))),
            el("p", { text: `评语：${best.behavior}` }),
            best.risk ? el("p", { class: "risk", text: `风险备注：${best.risk}` }) : el("span"),
          ),
          el("div", {},
            report.runnerUp
              ? el("div", { class: "cand compact", style: "margin-bottom:8px" },
                  el("div", { class: "report-kicker", text: "备选" }),
                  el("h3", { text: report.runnerUp.name }),
                  el("p", { text: report.runnerUp.behavior }),
                )
              : el("span"),
            ...report.mutants.slice(0, 2).map((m) =>
              el("div", { class: "cand compact", style: "margin-bottom:8px" },
                el("div", { class: "report-kicker", text: "异常变异" }),
                el("h3", { text: m.name }),
                el("p", { text: m.risk ? `${m.behavior}　${m.risk}` : m.behavior }),
              ),
            ),
          ),
        ),
        report.overfitHint ? el("p", { text: report.overfitHint }) : el("span"),
      );
      const foot = el("div", { class: "report-actions" },
        el("p", { style: "margin:0 0 6px;font-size:13.5px", text: `推荐用途：${report.recommendation}` }),
        el("p", { class: "risk", style: "margin:0 0 6px", text: `风险备注：${report.riskNote}` }),
        el("div", { class: "cull", style: "margin:0 0 10px" }, el("b", { text: "废弃统计  " }), el("span", { text: report.cull.join("  ·  ") })),
        recButtons,
      );
      const sheet = el("div", { class: "report-sheet hit" },
        body,
        foot,
      );
      return el("div", { class: "shade" }, sheet);
    });
  }

  private askSave(template: Template, why: "best" | "mutant"): void {
    this.render(() => {
      const slots = el("div", { class: "slots" });
      for (let i = 0; i < ARCHIVE_SIZE; i++) {
        const cur = this.campaign.archive[i];
        const s = el("div", { class: `slot hit${cur ? " filled" : ""}` },
          cur
            ? el("div", {},
                el("div", { class: "name", text: cur.name }),
                el("div", { class: "meta", text: `${ROLE_LABEL[cur.role]} · 第 ${cur.generation} 代` }),
              )
            : el("div", { class: "empty", text: `空位 ${i + 1} · 点此放入` }),
        );
        s.addEventListener("click", () => {
          this.campaign = saveToSlot(this.campaign, i, template);
          this.campaign.flags.firstTrainDone = true;
          openStages(this.campaign);
          this.afterSave(template, why);
        });
        slots.append(s);
      }
      return el("div", { class: "shade" },
        el("div", { class: "modal hit" },
          el("h2", { text: `保存「${template.name}」` }),
          el("p", { class: "lead", text: "档案室只有 6 个槽位。选一个空位，或覆盖旧模板。" }),
          slots,
          el("div", { class: "row", style: "margin-top:12px" }, this.btn("返回报表", () => this.showReport(this.report!, this.trained, this.asCfg()), "ghost")),
        ),
      );
    });
  }

  private afterSave(template: Template, why: "best" | "mutant"): void {
    const tutorial = !this.campaign.flags.rematchDone;
    this.render(() =>
      el("div", { class: "shade" },
        el("div", { class: "modal hit" },
          el("h2", { text: `「${template.name}」已入库` }),
          el("p", { class: "lead", text: tutorial
            ? "用你刚存下的这份再打一场铁壳丘陵。看潮水的走位有没有变化——以当场为准，不保证每炉都一样。"
            : why === "mutant"
              ? "变异已经归档。带不带上场，随你。"
              : "模板已在档案室。去复制车间配比出征，或再训一炉。" }),
          el("div", { class: "row" },
            tutorial
              ? this.btn("量产，再战铁壳丘陵", () => {
                  this.prepareRematch(template);
                  this.startStage(getStage("iron-hill-rematch"), this.deployFromPicks(true), true, true);
                })
              : this.btn("前往复制车间", () => { this.baseTab = "workshop"; this.showBase(); }),
            this.btn("返回工坊", () => { this.baseTab = "archive"; this.showBase(); }, "ghost"),
          ),
        ),
      ),
    );
  }

  private disposeRest(): void {
    this.render(() =>
      el("div", { class: "shade" },
        el("div", { class: "modal hit" },
          el("h2", { text: "处理其余候选" }),
          el("p", { class: "lead", text: "最佳和你想留的变异请先保存。其余的可以一次处理掉。" }),
          el("div", { class: "choices" },
            choice("销毁", "回收少量奶酪与生物质。干净，但没有记忆。", false, () => this.doDispose("destroy")),
            choice("压缩", "打成失败经验，下次训练会稍稳一点（本炉样本质量微增）。", false, () => this.doDispose("compress")),
            choice("归档异常", "不占正式槽位，只留一句备忘。", false, () => this.doDispose("archive")),
            choice("投放炮灰", "压成廉价批次，可在车间少量携带。战力无保证。", false, () => this.doDispose("fodder")),
          ),
          el("div", { class: "row", style: "margin-top:12px" }, this.btn("返回", () => this.showReport(this.report!, this.trained, this.asCfg()), "ghost")),
        ),
      ),
    );
  }

  private doDispose(kind: "destroy" | "compress" | "archive" | "fodder"): void {
    if (kind === "destroy") {
      this.campaign.cheese += 6;
      this.campaign.biomass += 14;
    } else if (kind === "compress") {
      this.campaign.library = this.campaign.library.map((s) => ({ ...s, quality: Math.min(1, s.quality + 0.04) }));
      this.campaign.biomass += 6;
    } else if (kind === "fodder") {
      const src = this.trained[Math.min(12, this.trained.length - 1)];
      if (src) {
        const fodder = { ...src, name: `${src.name}·炮灰`, origin: "fodder" as const, id: `${src.id}-fodder` };
        const empty = this.campaign.archive.findIndex((s) => !s);
        if (empty >= 0) this.campaign = saveToSlot(this.campaign, empty, fodder);
        else this.campaign.cheese += 4;
      }
    }
    const msg =
      kind === "destroy" ? "其余候选已销毁。炉渣换成了少量奶酪和生物质。" :
      kind === "compress" ? "其余候选被压缩进样本库。下次开炉会稳一点点。" :
      kind === "archive" ? "异常备忘已记下。它们不会出现在正式出征名单上。" :
      "一部分被编成炮灰批次。需要填线的时候再用。";
    this.render(() =>
      el("div", { class: "shade" },
        el("div", { class: "modal hit" },
          el("h2", { text: "已处理" }),
          el("p", { class: "lead", text: msg }),
          el("div", { class: "row" }, this.btn("回到报表", () => this.showReport(this.report!, this.trained, this.asCfg()))),
        ),
      ),
    );
  }

  private archivePanel(): HTMLElement {
    const box = el("div", { class: "panel" },
      el("h3", { text: "模板档案室" }),
      el("p", { class: "note", text: "只有 6 个正式槽位。库存原模始终可以调用，但不占用档案。一场最多携带 3 个已存模板。" }),
    );
    const slots = el("div", { class: "slots" });
    for (let i = 0; i < ARCHIVE_SIZE; i++) {
      const cur = this.campaign.archive[i];
      slots.append(el("div", { class: `slot${cur ? " filled" : ""}` },
        cur
          ? el("div", {},
              el("div", { class: "name", text: cur.name }),
              el("div", { class: "meta", text: `${ROLE_LABEL[cur.role]} · 第 ${cur.generation} 代` }),
              el("div", { class: "meta", text: cur.notes ?? cur.mutations[0]?.blurb ?? "已训练模板" }),
            )
          : el("div", { class: "empty", text: `空位 ${i + 1}` }),
      ));
    }
    box.append(slots);
    return box;
  }

  private workshopPanel(): HTMLElement {
    const c = this.campaign;
    const options: Template[] = [...allStock(), ...c.archive.filter((t): t is Template => !!t)];
    const box = el("div", { class: "panel" },
      el("h3", { text: "复制车间" }),
      el("p", { class: "note", text: `一场最多带 ${MAX_DEPLOY_TEMPLATES} 个已存模板，总量不超过 ${MAX_MICE} 只。库存原模可补足盾、网、记录。出征消耗奶酪。` }),
    );
    if (!this.deployPicks.length) {
      this.deployPicks = this.defaultPicks();
    }
    const list = el("div", { class: "list" });
    this.deployPicks.forEach((p, idx) => {
      const t = findTemplate(c, p.templateId);
      if (!t) return;
      const row = el("div", { class: "list-item" },
        el("div", {},
          el("div", { text: `${ROLE_LABEL[t.role]} · ${t.name}` }),
          el("div", { class: "meta", text: t.origin === "stock" ? "库存" : "档案模板" }),
        ),
        el("div", { class: "row" },
          qtyBtn("-", () => { p.count = Math.max(0, p.count - 10); this.showBase(); }),
          el("span", { text: String(p.count) }),
          qtyBtn("+", () => { p.count = Math.min(MAX_MICE, p.count + 10); this.showBase(); }),
          this.btn("移除", () => { this.deployPicks.splice(idx, 1); this.showBase(); }, "ghost small"),
        ),
      );
      list.append(row);
    });
    box.append(list);

    const addRow = el("div", { class: "choices", style: "margin-top:10px" });
    for (const t of options) {
      if (this.deployPicks.some((p) => p.templateId === t.id)) continue;
      const archived = t.origin !== "stock";
      const usedArchived = this.deployPicks.filter((p) => {
        const x = findTemplate(c, p.templateId);
        return x && x.origin !== "stock";
      }).length;
      if (archived && usedArchived >= MAX_DEPLOY_TEMPLATES) continue;
      addRow.append(choice(`加入 ${t.name}`, ROLE_LABEL[t.role], false, () => {
        this.deployPicks.push({ templateId: t.id, count: t.role === "sword" ? 200 : 60 });
        this.showBase();
      }));
    }
    box.append(addRow);

    const total = this.deployPicks.reduce((s, p) => s + p.count, 0);
    const cost = deployCost(total);
    const over = total > MAX_MICE;
    box.append(el("p", { text: `合计 ${total} 只 · 消耗奶酪 ${cost}（现有 ${c.cheese}）${over ? "　超出上限，请减员。" : ""}` }));

    box.append(el("h3", { style: "font-size:18px;margin-top:12px", text: "战役地图" }));
    if (!this.selectedNode || !nodeExists(this.selectedNode)) this.selectedNode = defaultNode(c);
    box.append(campaignMap(c, { selected: this.selectedNode, onSelect: (id) => { this.selectedNode = id; this.showBase(); } }));
    const det = nodeDetail(c, this.selectedNode);
    box.append(det.el);
    const go = this.btn(det.open ? `出征 · ${det.stage.name}（奶酪 ${cost}）` : "尚未解锁", () => {
      if (!det.open || over || total <= 0 || c.cheese < cost) return;
      this.campaign.cheese -= cost;
      this.startStage(det.stage, this.deployFromPicks(false), false, true);
    });
    (go as HTMLButtonElement).disabled = !det.open || over || total <= 0 || c.cheese < cost;
    box.append(el("div", { class: "row" }, go));
    return box;
  }

  private reportsPanel(): HTMLElement {
    const box = el("div", { class: "panel" },
      el("h3", { text: "训练报表" }),
      el("p", { class: "note", text: "每一炉的记录都留在这里。报表是给负责人看的，不是给调试器看的。" }),
    );
    if (!this.campaign.reports.length) {
      box.append(el("p", { text: "还没有出过炉。去训练炉开第一炉。" }));
      return box;
    }
    const list = el("div", { class: "list" });
    for (const r of this.campaign.reports) {
      const item = el("div", { class: "list-item" },
        el("div", {},
          el("div", { text: r.batchName }),
          el("div", { class: "meta", text: `首选：${r.best.name} · ${GOAL_LABEL[r.goal]} · ${r.candidateCount} 候选` }),
        ),
      );
      item.addEventListener("click", () => {
        this.report = r;
        this.trained = this.campaign.lastTemplates;
        this.showReport(r, this.trained, this.asCfg());
      });
      list.append(item);
    }
    box.append(list);
    return box;
  }

  private defaultPicks(): { templateId: string; count: number }[] {
    const trained = this.campaign.archive.find((t) => t && t.role === "sword");
    if (trained) return this.mixWith(trained, 460);
    return [
      { templateId: "stock-sword", count: 300 },
      { templateId: "stock-shield", count: 80 },
      { templateId: "stock-net", count: 50 },
      { templateId: "stock-record", count: 30 },
    ];
  }

  private mixWith(sword: Template, total: number): { templateId: string; count: number }[] {
    return [
      { templateId: sword.id, count: Math.round(total * 0.65) },
      { templateId: "stock-shield", count: Math.round(total * 0.18) },
      { templateId: "stock-net", count: Math.round(total * 0.1) },
      { templateId: "stock-record", count: Math.round(total * 0.07) },
    ];
  }

  private prepareRematch(sword: Template): void {
    this.deployPicks = this.mixWith(sword, 460);
  }

  private deployFromPicks(ignoreCost: boolean): DeployGroup[] {
    void ignoreCost;
    const groups: DeployGroup[] = [];
    for (const p of this.deployPicks) {
      if (p.count <= 0) continue;
      const t = findTemplate(this.campaign, p.templateId);
      if (!t) continue;
      groups.push({ template: t, count: p.count });
    }
    return groups;
  }

  private stockDeploy(total: number): DeployGroup[] {
    return DEFAULT_MIX.map((m) => ({
      template: stockTemplate(m.role),
      count: Math.round(total * m.ratio),
    }));
  }

  private asCfg(): TrainConfig {
    return {
      base: stockTemplate(this.trainDraft.role),
      samples: this.campaign.library.filter((s) => this.trainDraft.sampleIds.includes(s.id)),
      goal: this.trainDraft.goal,
      highRisk: this.trainDraft.highRisk,
      count: this.trainDraft.count,
    };
  }

  private ambientField(): void {
    this.waitScene(() => {
      const stage = getStage("iron-hill");
      const sim = new BattleSim({
        stage: { ...stage, timeLimit: 999, enemies: [], tutorialLoss: false },
        deploy: [
          { template: stockTemplate("sword"), count: 90 },
          { template: stockTemplate("shield"), count: 30 },
          { template: stockTemplate("net"), count: 20 },
          { template: stockTemplate("record"), count: 16 },
        ],
        seed: 9,
        ambient: true,
      });
      const cx = stage.width * 0.45;
      const cy = stage.height * 0.52;
      for (const m of sim.mice) {
        const a = (m.id / Math.max(1, sim.mice.length)) * Math.PI * 2;
        const r = 200 + (m.id * 37) % 160;
        m.x = cx + Math.cos(a) * r;
        m.y = cy + Math.sin(a) * r * 0.62;
        m.vx = -Math.sin(a) * 40;
        m.vy = Math.cos(a) * 40;
      }
      this.scene!.play(sim, "title", {});
      this.scene!.paused = false;
    });
  }

  private objectiveSub(sim: BattleSim, stage: StageDef): string {
    if (stage.mode === "capture") return `活体 ${sim.stats.captured} / ${stage.captureGoal ?? 5}`;
    if (stage.mode === "convoy") return `逃逸 ${sim.stats.escaped}`;
    if (stage.mode === "siege") return `哨塔 ${sim.stats.structuresDestroyed} / ${sim.stats.structuresTotal} · ${sim.stats.time.toFixed(0)} / ${stage.timeLimit} 秒`;
    if (stage.mode === "boss") {
      const q = sim.enemies.find((e) => e.boss);
      const hp = q ? Math.max(0, Math.round((q.hp / q.maxHp) * 100)) : 0;
      return `母后 ${hp}%${q?.cracked ? " · 后背裂开" : ""} · ${sim.stats.time.toFixed(0)} / ${stage.timeLimit} 秒`;
    }
    return `用时 ${sim.stats.time.toFixed(0)} / ${stage.timeLimit} 秒`;
  }

  private debugText(sim: BattleSim): string {
    const s = sim.stats;
    return `t=${s.time.toFixed(1)}  outcome=${sim.outcome}\nmice=${s.miceAlive}/${s.miceStart}  enemies=${s.enemiesAlive}\nfront=${s.frontHits}  rear=${s.rearHits}\nnets=${s.netsLanded}  poisonDeaths=${s.poisonDeaths}\nscatterCd=${sim.scatterCd.toFixed(1)} netCd=${sim.netCd.toFixed(1)}`;
  }

  private onKey(e: KeyboardEvent): void {
    if (this.screen !== "battle" || !this.lastSim || !this.lastStage) return;
    if (e.key === "1") this.useCommand("scatter", this.lastSim, this.lastStage);
    if (e.key === "2") this.useCommand("netFocus", this.lastSim, this.lastStage);
    if (e.key === "3") this.useCommand("retreat", this.lastSim, this.lastStage);
  }

  private btn(label: string, fn: () => void, kind = ""): HTMLButtonElement {
    const cls = `btn hit${kind ? " " + kind : ""}`;
    const b = el("button", { class: cls }, label) as HTMLButtonElement;
    b.addEventListener("click", fn);
    return b;
  }

  private render(fn: () => HTMLElement): void {
    clear(this.ui);
    this.ui.append(fn());
  }

  private renderOverlay(fn: () => HTMLElement): void {
    this.render(fn);
  }

  private waitScene(fn: () => void): void {
    const go = (): void => {
      this.scene = (this.game.scene.getScene("battle") as BattleScene) ?? this.scene;
      if (this.scene && this.scene.sys && this.scene.textures.exists("mouse-sword")) fn();
      else window.setTimeout(go, 40);
    };
    go();
  }
}

function bar(t: number): HTMLElement {
  const i = el("i");
  i.style.width = `${Math.round(Math.max(0, Math.min(1, t)) * 100)}%`;
  return el("div", { class: "bar" }, i);
}

function taggedBar(t: number): HTMLElement {
  const i = el("i");
  i.setAttribute("data-hud", "bar");
  i.style.width = `${Math.round(Math.max(0, Math.min(1, t)) * 100)}%`;
  return el("div", { class: "bar" }, i);
}

function stat(k: string, v: string): HTMLElement {
  return el("div", { class: "stat" }, el("div", { class: "k", text: k }), el("div", { class: "v", text: v }));
}

function choice(t: string, d: string, selected: boolean, fn: () => void): HTMLElement {
  const n = el("button", { class: `choice hit${selected ? " selected" : ""}` },
    el("div", { class: "t", text: t }),
    el("div", { class: "d", text: d }),
  );
  n.addEventListener("click", fn);
  return n;
}

function qtyBtn(label: string, fn: () => void): HTMLButtonElement {
  const b = el("button", { class: "btn small ghost hit" }, label) as HTMLButtonElement;
  b.addEventListener("click", fn);
  return b;
}

export function boot(): void {
  const app = new GameApp();
  app.start();
}
