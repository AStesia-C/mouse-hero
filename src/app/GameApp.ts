import Phaser from "phaser";
import { CHALLENGES, recordWin, settleChallenges } from "./challenges";
import { music, type Mood } from "../audio/music";
import { BattleScene } from "../view/BattleScene";
import { ELITES, ELITE_IDS, MAX_TIDE, TIDES, TIDE_LABEL, tideReward, type EliteId } from "../sim/tide";
import { MAX_FALLEN, MAX_VETERANS, foldCaptain, pickVeteran, vetScore, type Veteran } from "../sim/veterans";
import { BattleSim, POST_CODE, POST_HOW, POST_LABEL, RESERVE_HOLD, type DeployGroup, type Post } from "../sim/battle";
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

type DeployPick = { templateId: string; count: number; post?: Post };
type BaseTab = "samples" | "furnace" | "archive" | "workshop" | "reports" | "lab" | "bestiary" | "wall";
const POSTS: Post[] = ["auto", "van", "wings", "reserve", "siege"];

function nodeExists(id: string): boolean {
  return STAGES.some((s) => s.id === id);
}
import { stockTemplate, allStock, referenceFlankSword } from "../sim/templates";
import { stacksFromBattle, makeRareStack } from "../sim/samples";
import { generateCandidates, evaluateCandidates, primaryField, type TrainConfig } from "../sim/training";
import { ANGLE_HOW, ANGLE_LABEL, buildReport, type ReportCard } from "../sim/report";
import type { BattleEvent, CommandKind, MouseRole, SampleStack, StageDef, Template, TrainGoal } from "../sim/types";
import { ENEMY_LABEL, GOAL_LABEL, MODE_LABEL, ROLE_LABEL, SAMPLE_LABEL } from "../sim/types";
import { el, clear, fmt } from "../ui/dom";
import {
  DEFAULT_MIX,
  addSamples,
  addSamplesCapped,
  bankLoot,
  findTemplate,
  newCampaign,
  openStages,
  saveToSlot,
  loadSave,
  parseSave,
  rawSave,
  readBackup,
  serializeCampaign,
  saveLocked,
  unlockSave,
  SAVE_VERSION,
  type LoadResult,
  saveCampaign,
  hasSave,
  clearSave,
  recordResult,
  refreshUnlocks as refreshUnlocksPublic,
  type Campaign,
} from "./state";
import { campaignMap, defaultNode, nodeDetail } from "./mapView";
import {
  BATTLE_COPY,
  BRIEF,
  RECAP_SECTIONS,
  baseDock,
  bindDock,
  dockEl,
  hasSeen,
  markSeen,
  pulse,
  reportDock,
  seedGuideSeen,
  stageAdvice,
  stepsEl,
  stillInFirstLoop,
  trainedOnText,
} from "./guide";
import {
  FACILITIES,
  FUSION_COST,
  allowedFields,
  archiveSize,
  canFuse,
  canUpgrade,
  candidateOptions,
  consumeSamples,
  consumeShare,
  consumptionPlan,
  deployCostFor,
  levelText,
  nextLevelText,
  trainFuel,
  stackCap,
  COST_STEP,
  type Branch,
  decayLibrary,
  decayRate,
  dissected,
  fuse,
  level,
  maxMice,
  maxTemplates,
  missingFieldFor,
  recordBestiary,
  upgrade,
  upgradeCost,
  type FacilityId,
} from "./lab";
import { AFFIX_BY_ID, SYNERGIES, affixFact, catalystAffix, synergiesOf } from "../sim/affixes";
import { ENEMY_DEFS } from "../sim/catalog";
import { runValidation, FIELD_LABEL, type ValField } from "../sim/validate";
import { sfx, loadSettings, saveSettings, type Settings } from "../audio/sfx";
import type { EnemyKind } from "../sim/types";
import type { WorkerDone, WorkerError, WorkerProgress, WorkerTrainRequest } from "../workers/trainWorker";

/** QA panels and hooks only with ?debug in the URL. */
const DEBUG = new URLSearchParams(window.location.search).has("debug");

const TRAIT_WORD: Record<string, string> = {
  armor: "甲壳", speed: "高速", soft: "柔体", toxic: "毒性", mobile: "移动", weakspot: "弱点",
  blast: "爆炸", large: "大型", swarm: "群居", structure: "结构",
};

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
  private loadInfo: LoadResult = loadSave();
  private campaign: Campaign = this.loadInfo.kind === "ok" ? this.loadInfo.campaign : newCampaign();
  private saveWarnAt = 0;
  private selectedNode = "";
  private screen: Screen = "title";
  private logLines: string[] = [];
  private awaitingNet = false;
  private lastStage: StageDef | null = null;
  private lastSim: BattleSim | null = null;
  private baseTab: BaseTab = "furnace";
  private fusePick: string[] = [];
  private fuseResult: { child: Template; lines: string[] } | null = null;
  private spoilNote = "";
  private baseNote = "";
  private seenMinor = new Set<string>();
  private settings: Settings = loadSettings();
  private iconCache: Record<string, string> = {};
  private trainDraft: {
    role: MouseRole;
    templateId: string;
    sampleIds: string[];
    goal: TrainGoal;
    highRisk: boolean;
    count: number;
    course?: { primary?: ValField; check?: ValField };
  } = {
    role: "sword",
    templateId: "stock-sword",
    sampleIds: [],
    goal: "specialize",
    highRisk: false,
    count: 192,
  };
  private report: ReportCard | null = null;
  private lastFuel = 0;
  private trained: Template[] = [];
  private deployPicks: DeployPick[] = [];
  /** Veteran chosen to lead the next sortie (id), if any. */
  private captainPick = "";
  /** Tide picked per stage for the next sortie, and the tide of the battle in progress. */
  private tidePick: Record<string, number> = {};
  private battleTide = 1;
  private worker: Worker | null = null;
  private coach = "";
  private battleBeat = 0;
  private recapFrom: Screen | "title" | "base" | "battle" | "brief" = "title";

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
        this.applySettings();
        this.showTitle();
        return;
      }
      window.setTimeout(tryGo, 50);
    };
    tryGo();
    window.addEventListener("keydown", (e) => this.onKey(e));
    sfx.configure(this.settings.volume, this.settings.muted);
    const unlock = () => {
      sfx.unlock();
      music.ensure();
      music.setLevel(this.settings.music);
      music.setMood(this.moodFor());
    };
    window.addEventListener("pointerdown", unlock);
    window.addEventListener("keydown", unlock);
    this.mountSettings();
    this.applySettings();
    if (DEBUG) this.exposeDebug();
    document.addEventListener("visibilitychange", () => this.onVisibility(document.hidden));
  }

  /** Background tab: freeze the battle and silence audio; pick up where it was on return. */
  private onVisibility(hidden: boolean): void {
    if (this.scene) this.scene.hiddenPause = hidden;
    sfx.setHidden(hidden);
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
      const soft = saved ? null : el("p", { class: "title-soft", text: "第一场几乎会输。那不是故障。" });
      // A protected (unreadable) save must be dealt with before anything can autosave.
      return el("div", { class: "overlay" }, brand, this.saveAlert(), saveLocked() ? null : row, saveLocked() ? null : soft);
    });
  }

  /** Title-screen notice for a damaged, newer, or repaired save. Null when all is well. */
  private saveAlert(): HTMLElement | null {
    const info = this.loadInfo;
    if (info.kind === "ok" && info.repaired > 0) {
      return el("div", { class: "save-alert soft hit" },
        el("p", { text: `存档里有 ${info.repaired} 处数据不合法，已按默认值修复后读入。` }),
      );
    }
    if (info.kind !== "corrupt" && info.kind !== "future") return null;
    const head = info.kind === "future"
      ? `这份存档来自更新的版本（v${info.v}），当前页面是 v${SAVE_VERSION}，读不了。`
      : `存档读不出来（${info.reason}）。`;
    const kept = info.backedUp ? "原始内容已原样备份在这台浏览器里，自动存档已暂停，不会覆盖它。" : "备份没写成功（浏览器存储不可用），原存档仍在，自动存档已暂停。";
    const exp = this.btn("导出原始存档", () => this.downloadText(rawSave() ?? readBackup() ?? "", "mouse-hero-save-raw"), "ghost small");
    const imp = this.btn("导入存档文件", () => this.importSave(), "ghost small");
    const fresh = this.btn("新开计划（备份保留）", () => {
      if (!window.confirm("从新档开始？原存档的备份会留在这台浏览器里，也可以先导出。")) return;
      unlockSave();
      clearSave();
      this.loadInfo = { kind: "empty" };
      this.campaign = newCampaign();
      this.deployPicks = [];
      this.showTitle();
    }, "small");
    return el("div", { class: "save-alert hit" },
      el("b", { text: head }),
      el("p", { text: kept }),
      el("div", { class: "row", style: "gap:8px;justify-content:center;flex-wrap:wrap" }, exp, imp, fresh),
    );
  }

  private downloadText(text: string, stem: string): void {
    const d = new Date();
    const pad = (n: number) => String(n).padStart(2, "0");
    const name = `${stem}-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}.json`;
    const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    const a = el("a", { href: url, download: name }) as HTMLAnchorElement;
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  }

  private exportSave(): void {
    this.downloadText(saveLocked() ? rawSave() ?? "" : serializeCampaign(this.campaign), "mouse-hero-save");
  }

  private importSave(): void {
    const input = el("input", { type: "file", accept: ".json,application/json,text/plain" }) as HTMLInputElement;
    input.addEventListener("change", () => {
      const f = input.files?.[0];
      if (!f) return;
      void f.text().then((text) => {
        const r = parseSave(text);
        if (r.kind !== "ok") {
          window.alert(r.kind === "future" ? `这份存档来自更新的版本（v${r.v}），当前页面读不了。` : `导入失败：${r.kind === "corrupt" ? r.reason : "文件是空的"}`);
          return;
        }
        const c = r.campaign;
        const msg = `导入这份存档？奶酪 ${fmt(c.cheese)}，已通关 ${c.cleared.length} 个节点。当前进度会被替换（可先导出）。`;
        if (!window.confirm(msg)) return;
        unlockSave();
        this.campaign = c;
        this.loadInfo = r;
        this.deployPicks = [];
        this.persist();
        document.getElementById("settings-panel")?.classList.add("hidden");
        this.showTitle();
      });
    });
    input.click();
  }

  private toast(text: string): void {
    let t = document.getElementById("toast");
    if (!t) {
      t = el("div", { id: "toast", class: "toast", role: "status", "aria-live": "polite" });
      document.body.append(t);
    }
    t.textContent = text;
    t.classList.add("on");
    window.clearTimeout(Number(t.dataset.timer ?? 0));
    t.dataset.timer = String(window.setTimeout(() => t?.classList.remove("on"), 4200));
  }

  private showBrief(step: number): void {
    this.screen = "brief";
    const b = BRIEF[step]!;
    const go = () => this.startStage(getStage("iron-hill"), this.stockDeploy(460), true, true);
    this.renderOverlay(() => {
      const body = el("div", { class: "brief-card hit" },
        el("div", { class: "step", text: b.k }),
        stepsEl(this.campaign, "brief", "guide-steps brief-steps"),
        ...b.lines.map((line) => el("p", { text: line })),
        el("div", { class: "row" },
          this.btn(b.next, () => { if (step < 2) this.showBrief(step + 1); else go(); }),
          step === 0 ? this.btn("跳过说明，直接出征", go, "ghost") : el("span"),
        ),
      );
      return el("div", { class: "overlay thin" }, body);
    });
  }

  private startStage(stage: StageDef, deploy: DeployGroup[], free: boolean, cinema: boolean): void {
    this.lastStage = stage;
    void free;
    this.logLines = [];
    this.seenMinor.clear();
    this.awaitingNet = false;
    const seed = stage.seed + (this.campaign.flags.firstBattleDone ? 3 : 0);
    const tide = this.tideFor(stage);
    this.battleTide = tide;
    const sim = new BattleSim({ stage, deploy, seed, tide, maxMice: Math.max(512, maxMice(this.campaign)) });
    this.lastSim = sim;
    this.spoilNote = "";
    if (!stage.tutorialLoss && !stage.id.startsWith("preview")) {
      this.campaign.sorties += 1;
      const before = this.campaign.library.filter((s) => !s.rare).length;
      const lost = decayLibrary(this.campaign);
      if (before > 0) {
        this.spoilNote = `出征期间样本库质量 -${Math.round(decayRate(this.campaign) * 100)}%${lost ? `，${lost} 叠样本彻底变质被清掉` : ""}（冷库 ${level(this.campaign, "cold")} 级）。`;
      }
    }
    this.screen = "battle";
    this.battleBeat = 0;
    this.coach = !this.hintsOn() ? ""
      : stage.tutorialLoss ? BATTLE_COPY.firstWatch
      : stage.id === "iron-hill-rematch" ? BATTLE_COPY.rematch
      : "";
    this.renderHud(sim, stage);
    this.waitScene(() => {
      this.scene!.play(sim, "battle", {
        onEvent: (ev) => this.onBattleEvent(ev),
        onEnd: () => this.showDebrief(sim, stage, deploy),
        onOutcome: () => this.showFinale(sim, stage),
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

  /**
   * The outcome banner: one big word for what happened and one line of real numbers.
   * Tapping anywhere (or Space / Enter) skips straight to the debrief.
   */
  private showFinale(sim: BattleSim, stage: StageDef): void {
    window.clearInterval(this.hudTimer);
    this.patchHud(sim, stage);
    const hud = this.ui.querySelector(".hud");
    if (!hud) return;
    hud.classList.add("ended");
    const st = sim.stats;
    const o = sim.outcome;
    let big = "";
    let line = "";
    if (o === "victory") {
      big = "胜利";
      line = `存活 ${fmt(st.miceAlive)} / ${fmt(st.miceStart)} · 用时 ${st.time.toFixed(0)} 秒`;
      if (st.bossKilled) line = `母后倒下 · ${line}`;
    } else if (o === "timeout") {
      big = "时间到";
      const left = sim.enemies.filter((e) => e.alive);
      const biggest = left.reduce<(typeof left)[number] | null>((b, e) => (!b || e.maxHp > b.maxHp ? e : b), null);
      line = `敌方还剩 ${fmt(left.length)}`;
      if (biggest && biggest.maxHp >= 500) line += ` · ${ENEMY_LABEL[biggest.kind]}还有 ${Math.max(1, Math.round((biggest.hp / biggest.maxHp) * 100))}% 血`;
    } else if (o === "retreated") {
      big = "收兵";
      line = `带回 ${fmt(st.miceAlive)} 只 · 样本 ${fmt(st.samplesCombat + st.samplesFailure)} · 活体 ${fmt(st.captured)}`;
    } else {
      big = "全灭";
      line = `撑了 ${st.time.toFixed(0)} 秒 · 击杀 ${fmt(st.enemiesKilled)}`;
    }
    const banner = el("div", { class: `finale ${o}`, role: "status", "aria-live": "assertive" },
      el("div", { class: "finale-big", text: big }),
      el("div", { class: "finale-line", text: line }),
      el("div", { class: "finale-skip", text: "点任意处看战报" }),
    );
    banner.addEventListener("click", () => this.scene?.finishFinale());
    hud.append(banner);
  }

  private renderHud(sim: BattleSim, stage: StageDef): void {
    this.render(() => {
      const hud = el("div", { class: "hud" });
      const left = el("div", { class: "pill" },
        el("div", { class: "k", text: `${MODE_LABEL[stage.mode]} · ${stage.name}${this.battleTide > 1 ? ` · ${TIDE_LABEL[this.battleTide]}` : ""}` }),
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
      const boss = sim.enemies.find((e) => e.boss);
      if (boss) {
        hud.append(el("div", { class: "boss-bar", "data-hud": "boss" },
          el("div", { class: "boss-name" },
            el("b", { text: ENEMY_LABEL[boss.kind] }),
            el("span", { "data-hud": "boss-phase", text: this.bossPhase(boss) }),
          ),
          el("div", { class: "boss-track" }, el("i", { "data-hud": "boss-fill", style: `width:${Math.round((boss.hp / boss.maxHp) * 100)}%` })),
        ));
      }

      const teaching = this.hintsOn() && stillInFirstLoop(this.campaign);
      // One guide surface at a time: coach wins when it has something to say.
      if (this.coach) hud.append(el("div", { class: "coach", text: this.coach }));
      else if (teaching) hud.append(stepsEl(this.campaign, "battle", "guide-steps hud-steps"));

      if (this.logLines.length) {
        const log = el("div", { class: "log" });
        for (const [i, line] of this.logLines.slice(-5).entries()) {
          log.append(el("div", { class: i < this.logLines.slice(-5).length - 1 ? "dim" : "", text: line }));
        }
        hud.append(log);
        // Phones: the full log is hidden, keep only the newest line above the commands.
        hud.append(el("div", { class: "log-mini", text: this.logLines[this.logLines.length - 1]! }));
      }
      if (window.matchMedia("(orientation: portrait) and (max-width: 600px)").matches) {
        hud.append(el("div", { class: "rotate-tip", text: "横过来看得更清楚" }));
      }

      const cmds = el("div", { class: "cmd-bar hit" });
      cmds.append(this.cmdBtn("1", "紧急散开", "拉开间距，躲毒雾或冲击", "scatter", sim, stage));
      cmds.append(this.cmdBtn("2", "集中网鼠", "再点战场，把网撒过去", "netFocus", sim, stage));
      cmds.append(this.cmdBtn("3", "提前收兵", "撤离并保住已有样本", "retreat", sim, stage));
      hud.append(cmds);

      const touch = window.matchMedia("(pointer: coarse)").matches;
      const nav = touch ? "拖动平移 · 双指缩放 · 双击复位" : "拖动平移 · 滚轮缩放 · 双击复位 · 1 / 2 / 3 快捷指令";
      const hint = stage.tutorialLoss && this.hintsOn() && this.settings.speed === 1 ? `左下角可调 2× 速度 · ${nav}` : nav;
      hud.append(el("div", { class: "hint", text: hint }));

      if (DEBUG) {
        hud.append(el("details", { class: "debug hit" },
          el("summary", { text: "调试面板" }),
          el("pre", { text: this.debugText(sim) }),
        ));
      }
      if (this.battleBeat >= 2) pulse(hud, "[data-guide='cmd-retreat']");
      else if (this.awaitingNet) pulse(hud, "[data-guide='cmd-netFocus']");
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
      const beat = this.battleBeat;
      this.tickBattleGuide(sim, stage);
      if (this.battleBeat !== beat || !this.patchHud(sim, stage)) this.renderHud(sim, stage);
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
    const dbg = DEBUG ? root.querySelector(".debug[open] pre") : null;
    if (dbg) dbg.textContent = this.debugText(sim);
    const coach = root.querySelector(".coach");
    if (coach && this.coach) coach.textContent = this.coach;
    const bossEl = root.querySelector<HTMLElement>("[data-hud=boss]");
    const boss = bossEl ? sim.enemies.find((e) => e.boss) : undefined;
    if (bossEl && boss) {
      const f = Math.max(0, boss.hp / boss.maxHp);
      const fill = bossEl.querySelector<HTMLElement>("[data-hud=boss-fill]");
      const prev = Number(bossEl.dataset.f ?? "1");
      if (fill) fill.style.width = `${(f * 100).toFixed(1)}%`;
      if (prev - f > 0.002) {
        bossEl.classList.remove("hit");
        void bossEl.offsetWidth;
        bossEl.classList.add("hit");
      }
      bossEl.dataset.f = String(f);
      bossEl.classList.toggle("cracked", boss.cracked && boss.alive);
      bossEl.classList.toggle("wounded", f < 0.5 && boss.alive);
      bossEl.classList.toggle("down", !boss.alive);
      set("boss-phase", this.bossPhase(boss));
    }
    void stage;
    return true;
  }

  /** What the boss is doing right now, straight from sim state. */
  private bossPhase(b: { alive: boolean; captured: boolean; cracked: boolean; sealT: number; hp: number; maxHp: number }): string {
    if (!b.alive) return b.captured ? "被网住拖走" : "倒下";
    if (b.cracked) return `后背裂开 · ${Math.max(0, b.sealT).toFixed(0)} 秒后封上`;
    if (b.hp < b.maxHp * 0.5) return "负伤 · 召唤和踩踏更频繁";
    return "护壳完整";
  }

  private cmdBtn(hot: string, title: string, desc: string, kind: CommandKind, sim: BattleSim, stage: StageDef): HTMLButtonElement {
    const b = el("button", { class: `cmd hit${this.awaitingNet && kind === "netFocus" ? " active" : ""}` },
      el("div", { class: "n", text: hot }),
      el("div", { class: "t", text: title }),
      el("div", { class: "n", text: desc }),
    ) as unknown as HTMLButtonElement;
    // el returns button if tag is button
    const btn = el("button", { class: `cmd hit${this.awaitingNet && kind === "netFocus" ? " active" : ""}`, "data-guide": `cmd-${kind}` }) as HTMLButtonElement;
    btn.append(
      el("div", { class: "n", text: `指令 ${hot}` }),
      el("div", { class: "t", text: title }),
      el("div", { class: "n d", text: desc }),
    );
    btn.title = desc;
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
      if (this.hintsOn()) this.coach = BATTLE_COPY.netAim;
      markSeen(this.campaign, "cmd-net");
      this.renderHud(sim, stage);
      return;
    }
    if (sim.issue({ kind })) {
      if (kind === "scatter") {
        this.log("紧急散开！");
        if (this.hintsOn() && stage.tutorialLoss && !this.campaign.flags.firstBattleDone) {
          this.coach = BATTLE_COPY.firstScatter;
        }
      }
      if (kind === "retreat") this.log("收兵令已下，保护样本撤离。");
      this.renderHud(sim, stage);
    }
  }

  private onBattleEvent(ev: BattleEvent): void {
    const minor = ev.kind === "think" || ev.kind === "nibble" || ev.kind === "dodge" || ev.kind === "scream" || ev.kind === "pop";
    if (minor) {
      if (this.seenMinor.has(ev.kind)) return;
      this.seenMinor.add(ev.kind);
    }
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


  private hintsOn(): boolean {
    return this.settings.hints !== false;
  }

  private tickBattleGuide(sim: BattleSim, stage: StageDef): void {
    if (!this.hintsOn() || sim.outcome !== "running") return;
    const s = sim.stats;
    if (stage.tutorialLoss && !this.campaign.flags.firstBattleDone) {
      if (this.battleBeat < 1 && (s.time >= 8 || s.frontHits >= 80)) {
        this.coach = BATTLE_COPY.firstFront;
        this.battleBeat = 1;
        markSeen(this.campaign, "battle-front");
      }
      if (this.battleBeat < 2 && (s.miceAlive < s.miceStart * 0.55 || s.time >= 32)) {
        this.coach = BATTLE_COPY.firstRetreat;
        this.battleBeat = 2;
        markSeen(this.campaign, "battle-retreat");
      }
      return;
    }
    if (stage.id === "iron-hill-rematch" && this.battleBeat < 1 && s.time >= 14 && (s.rearHits > 30 || !!this.coach)) {
      if (hasSeen(this.campaign, "battle-rematch")) return;
      this.coach = BATTLE_COPY.rematchNet;
      this.battleBeat = 1;
      markSeen(this.campaign, "battle-rematch");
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
    const merged = addSamplesCapped(this.campaign, incoming);
    this.campaign = merged.campaign;
    const tide = sim.tide;
    const paid = bankLoot(this.campaign, tide > 1 ? `${stage.id}@${tide}` : stage.id, st.cheeseLoot, st.biomassLoot);
    const first = stage.tutorialLoss && !this.campaign.flags.firstBattleDone;
    if (first) this.campaign.flags.firstBattleDone = true;
    if (stage.id === "iron-hill-rematch" && sim.outcome === "victory") this.campaign.flags.rematchDone = true;
    const reward = recordResult(this.campaign, stage.id, sim.outcome === "victory");
    const firsts = recordBestiary(
      this.campaign,
      stage.name,
      sim.enemies.map((e) => ({ kind: e.kind, rare: e.rare })),
      st.byKind,
      st.rareKinds,
      st.bossKilled,
    );
    const affLines = this.affixDebrief(deploy, st.aff);
    const vetLines = this.updateVeterans(sim, stage);
    const tideLines = this.tideDebrief(sim, stage);
    const comboLines = this.comboDebrief(sim, stage);
    if (sim.outcome === "victory" && !first) recordWin(this.campaign, `${stage.id}@${tide}`, st.miceAlive, st.miceStart, st.time);
    const wallDone = settleChallenges(this.campaign, `${stage.name}${tide > 1 ? ` · ${TIDE_LABEL[tide]}` : ""} · 第 ${this.campaign.sorties} 次出征`);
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

    const highlights: HTMLElement[] = [];
    if (reward) highlights.push(el("p", { class: "note reward", text: `首次通关：奶酪 +${reward.cheese}，生物质 +${reward.biomass}` }));
    if (wallDone.length) highlights.push(el("p", { class: "note reward", text: `挑战墙：${wallDone.map((ch) => `「${ch.title}」+${ch.reward}`).join("；")}` }));
    if (comboLines.length) highlights.push(el("p", { class: "note reward", text: comboLines.join("；") }));
    if (firsts.length) highlights.push(el("p", { class: "note reward", text: `图鉴新页：${firsts.map((k) => ENEMY_LABEL[k]).join("、")}` }));
    if (vetLines.length) highlights.push(el("p", { class: "note reward", text: vetLines[0]! }));

    const detailsKids: (HTMLElement | null)[] = [
      el("div", { class: "stat-grid" },
        stat("正面啃击", fmt(st.frontHits)),
        stat("侧后破口", fmt(st.rearHits)),
        ...extraStats,
      ),
      this.postLine(sim, deploy),
      tideLines.length ? el("div", { class: "tide-debrief" }, el("b", { text: `${TIDE_LABEL[tide]}　` }), el("span", { text: tideLines.join("；") })) : null,
      paid.share < 1 ? el("p", { class: "note", text: `这里${tide > 1 ? `（${TIDE_LABEL[tide]}）` : ""}已打过 ${(this.campaign.runs[tide > 1 ? `${stage.id}@${tide}` : stage.id] ?? 1) - 1} 次，战利品按 ${Math.round(paid.share * 100)}%（原值 奶酪 ${st.cheeseLoot} · 生物质 ${st.biomassLoot}）。` }) : null,
      merged.dropped > 0 ? el("p", { class: "note", text: `样本柜每叠上限 ${stackCap(this.campaign)}：溢出 ${fmt(merged.dropped)} 份丢弃。` }) : null,
      vetLines.length > 1 ? el("div", { class: "vet-debrief" }, el("b", { text: "老兵　" }), el("span", { text: vetLines.join("；") })) : null,
      affLines.length ? el("div", { class: "aff-debrief" }, el("b", { text: "词条　" }), el("span", { text: affLines.join("；") })) : null,
      this.spoilNote ? el("p", { class: "note", text: this.spoilNote }) : null,
      this.compareLine(sim, stage, deploy),
      this.adviceBlock(stage, deploy),
    ];
    const details = el("details", { class: "debrief-more" }, el("summary", { text: "本场细节" }));
    for (const n of detailsKids) if (n) details.append(n);

    this.render(() => {
      const goLabel = first ? "回炉训练" : (stage.id === "iron-hill-rematch" && sim.outcome === "victory" ? "去出征选下一关" : "返回基地");
      const modal = el("div", { class: "modal hit" },
        el("h2", { text: title }),
        el("p", { class: "lead", text: lead }),
        el("div", { class: "stat-grid" },
          stat("存活", `${fmt(st.miceAlive)} / ${fmt(st.miceStart)}`),
          stat("击杀", fmt(st.enemiesKilled)),
          stat("活体捕获", fmt(st.captured)),
          stat("用时", `${st.time.toFixed(0)} 秒`),
        ),
        el("p", { class: "note", text: `入库 ${incoming.map((s) => `${s.label}×${s.count}`).join("，") || "无"} · 奶酪 +${paid.cheese} · 生物质 +${paid.biomass}` }),
        ...highlights,
        details,
        el("div", { class: "row modal-actions" }, this.btn(goLabel, () => {
          if (first) {
            this.baseTab = "furnace";
            this.primeTutorialTrain();
            this.showBase();
          } else {
            openStages(this.campaign);
            const rematchWin = stage.id === "iron-hill-rematch" && sim.outcome === "victory";
            this.baseTab = rematchWin ? "workshop" : "samples";
            this.selectedNode = rematchWin ? defaultNode(this.campaign) : "";
            this.showBase();
          }
        })),
      );
      return el("div", { class: "shade after-battle" }, modal);
    });
    void deploy;
  }

  private adviceBlock(stage: StageDef, deploy: DeployGroup[]): HTMLElement | null {
    if (stage.tutorialLoss || stage.id === "iron-hill-rematch") return null;
    const adv = stageAdvice(this.campaign, stage.id, deploy.map((d) => d.template));
    if (!adv) return null;
    return el("p", { class: `advice ${adv.kind}`, text: adv.text });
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
        this.campaign.guideSeen = seedGuideSeen(this.campaign);
      },
      base: (tab: BaseTab, node?: string) => {
        this.baseTab = tab;
        if (node) this.selectedNode = node;
        this.showBase();
      },
      stage: (id: string, field?: string, mul = 1) => {
        const sw = debugSword(field);
        const total = Math.min(512, Math.round(getStage(id).suggestedTotal * mul));
        const deploy: DeployGroup[] = [
          { template: sw, count: Math.round(total * 0.65) },
          { template: stockTemplate("shield"), count: Math.round(total * 0.18) },
          { template: stockTemplate("net"), count: Math.round(total * 0.1) },
          { template: stockTemplate("record"), count: Math.round(total * 0.07) },
        ];
        this.startStage(getStage(id), deploy, true, false);
      },
      populate: () => {
        // Build a believable mid-campaign save from real headless runs.

        const runs: [string, string | undefined][] = [["iron-hill", undefined], ["catch-pasture", undefined], ["gold-hunt", undefined], ["dusk-mix", "mixed"], ["bomb-greenhouse", "blast"], ["crab-estuary", "large"], ["ant-pass", "swarm"]];
        for (const [id, field] of runs) {
          const st = getStage(id);
          const total = st.suggestedTotal;
          const sim = new BattleSim({
            stage: st, seed: st.seed + 5, headless: true,
            deploy: [
              { template: debugSword(field), count: Math.round(total * 0.6) },
              { template: stockTemplate("shield"), count: Math.round(total * 0.15) },
              { template: stockTemplate("net"), count: Math.round(total * 0.2) },
              { template: stockTemplate("record"), count: Math.round(total * 0.05) },
            ],
          });
          while (sim.outcome === "running") sim.step(1 / 20);
          const kinds = [...new Set(sim.enemies.map((e) => e.kind))];
          this.campaign = addSamples(this.campaign, stacksFromBattle(st, sim.stats, kinds));
          recordBestiary(this.campaign, st.name, sim.enemies.map((e) => ({ kind: e.kind, rare: e.rare })), sim.stats.byKind, sim.stats.rareKinds, sim.stats.bossKilled);
          recordResult(this.campaign, id, sim.outcome === "victory");
        }
        if (!this.campaign.library.some((s) => s.rare)) this.campaign = addSamples(this.campaign, [makeRareStack("beetle", 1, "gold-hunt")]);
        const cc = this.campaign;
        cc.lab.field = 2;
        cc.lab.cold = 2;
        cc.biomass = 160;
        cc.cheese = 260;
        const samples = cc.library.filter((s) => s.enemy === "beetle" || s.rare);
        const cfg: TrainConfig = { base: stockTemplate("sword"), samples, goal: "specialize", highRisk: true, count: 64, seed: 99, serial: 14, fields: allowedFields(cc) };
        const out = evaluateCandidates(cfg, generateCandidates(cfg));
        const rep = buildReport(cfg, out, 14);
        const picks = out.candidates.filter((x) => x.template.mutations.length).slice(0, 3).map((x) => x.template);
        picks.forEach((tp, i) => { cc.archive[i] = tp; });
        const cfg2: TrainConfig = { ...cfg, base: picks[0] ?? stockTemplate("sword"), seed: 100, serial: 15 };
        const out2 = evaluateCandidates(cfg2, generateCandidates(cfg2));
        const rep2 = buildReport(cfg2, out2, 15);
        cc.archive[3] = out2.candidates[0]!.template;
        cc.reports = [rep2, rep];
        cc.lastReport = rep2;
        cc.lastTemplates = out2.candidates.slice(0, 24).map((x) => x.template);
        cc.flags.firstBattleDone = cc.flags.firstTrainDone = cc.flags.rematchDone = true;
        cc.guideSeen = seedGuideSeen(cc);
        refreshUnlocksPublic(cc);
        this.campaign = cc;
        this.persist();
      },
      fusePick: (a: number, b: number) => {
        const x = this.campaign.archive[a];
        const y = this.campaign.archive[b];
        if (x && y) this.fusePick = [x.id, y.id];
        this.baseTab = "archive";
        this.showBase();
      },
      doFuse: () => this.doFuse(),
      music: () => music.state(),
      /** Real battle with a sword template carrying both affixes of a combo. */
      comboStage: (synId: string, id: string) => {
        const syn = SYNERGIES.find((x) => x.id === synId);
        if (!syn) return;
        const base = stockTemplate("sword");
        const t: Template = { ...base, id: "combo-" + synId, name: `组合·${syn.name}`, mutations: syn.pair.map((a) => ({ ...AFFIX_BY_ID[a]! })) as Template["mutations"] };
        this.startStage(getStage(id), [{ template: t, count: 300 }, { template: stockTemplate("shield"), count: 80 }, { template: stockTemplate("net"), count: 50 }, { template: stockTemplate("record"), count: 30 }], true, false);
      },
      /** Open tides up to t on a stage and pick t for the next sortie. */
      tide: (id: string, t: number) => {
        if (!this.campaign.cleared.includes(id)) this.campaign.cleared.push(id);
        this.campaign.tides[id] = Math.max(1, t - 1);
        this.tidePick[id] = t;
      },
      report: () => {
        const r = this.campaign.lastReport;
        if (r) this.showReport(r, this.campaign.lastTemplates, this.asCfg());
      },
      /** Serialized save text, for round-trip checks. */
      saveText: () => serializeCampaign(this.campaign),
      forgetTip: (id: string) => {
        this.campaign.guideSeen = (this.campaign.guideSeen ?? []).filter((x) => x !== id);
      },
      speed: (k: number) => {
        if (this.scene) (this.scene as unknown as { stepDt: number }).stepDt = (1 / 30) * k;
      },
    };
  }

  private persist(): void {
    if (saveCampaign(this.campaign)) return;
    const now = Date.now();
    if (now - this.saveWarnAt < 30000) return;
    this.saveWarnAt = now;
    this.toast(saveLocked()
      ? "原存档受保护，自动存档暂停中。回标题处理，或在设置里导出。"
      : "没能存档（浏览器存储不可用或已满）。可以在设置里导出存档。");
  }

  private showBase(): void {
    this.screen = "base";
    if (this.campaign.flags.firstBattleDone && this.campaign.cheese < 30) {
      // The canteen never lets the project starve outright.
      this.campaign.cheese += 30;
      this.baseNote = "食堂把剩下的奶酪边角送了过来：奶酪 +30。";
    }
    this.ambientField();
    openStages(this.campaign);
    this.persist();
    const tip = baseDock(this.campaign, this.baseTab, this.screen, this.hintsOn());
    this.render(() => {
      const work = el("div", { class: "work" }, this.basePanel());
      // Dock and stepper say the same "下一步"; keep only the dock when it has a tip.
      const guide = tip
        ? bindDock(dockEl(tip), () => {
            markSeen(this.campaign, tip.id);
            this.persist();
            this.showBase();
          })
        : (this.hintsOn() && stillInFirstLoop(this.campaign) ? stepsEl(this.campaign, "base") : null);
      return el("div", { class: "base" },
        el("div", { class: "base-top" },
          el("div", {},
            el("div", { class: "kicker", text: "MOUSE HERO PROJECT" }),
            el("h1", { text: "地下工坊" }),
          ),
          el("div", { class: "res" },
            el("span", { text: "奶酪 " }, el("b", { text: fmt(this.campaign.cheese) })),
            el("span", { text: "生物质 " }, el("b", { text: fmt(this.campaign.biomass) })),
            el("span", { text: `档案 ${this.campaign.archive.filter(Boolean).length}/${archiveSize(this.campaign)}` }),
          ),
        ),
        this.burrow(),
        guide,
        this.baseNote ? el("div", { class: "base-note", text: this.baseNote }) : null,
        el("div", { class: "base-body" }, work),
      );
    });
    if (tip) pulse(this.ui, tip.pulse);
  }

  private pageTabs(items: { id: BaseTab; label: string }[]): HTMLElement {
    const row = el("div", { class: "page-tabs" });
    for (const it of items) {
      const b = el("button", {
        class: this.baseTab === it.id ? "active" : "",
        "data-guide": `nav-${it.id}`,
        text: it.label,
      }) as HTMLButtonElement;
      b.addEventListener("click", () => {
        this.baseNote = "";
        this.baseTab = it.id;
        this.showBase();
      });
      row.append(b);
    }
    return row;
  }

  private basePanel(): HTMLElement {
    const wrap = (tabs: { id: BaseTab; label: string }[], panel: HTMLElement) =>
      el("div", { class: "panel-wrap" }, this.pageTabs(tabs), panel);
    switch (this.baseTab) {
      case "samples":
        return this.samplesPanel();
      case "furnace":
        return wrap([{ id: "furnace", label: "开炉" }, { id: "reports", label: "训练报表" }], this.furnacePanel());
      case "reports":
        return wrap([{ id: "furnace", label: "开炉" }, { id: "reports", label: "训练报表" }], this.reportsPanel());
      case "archive":
        return this.archivePanel();
      case "workshop":
        return this.workshopPanel();
      case "lab":
        return this.labPanel();
      case "bestiary":
        return wrap([{ id: "bestiary", label: "图鉴" }, { id: "wall", label: "挑战墙" }], this.bestiaryPanel());
      case "wall":
        return wrap([{ id: "bestiary", label: "图鉴" }, { id: "wall", label: "挑战墙" }], this.wallPanel());
    }
  }

  private noteFold(oneLiner: string, detail: string): HTMLElement {
    return el("details", { class: "note-fold" },
      el("summary", { text: oneLiner }),
      el("p", { class: "note", text: detail }),
    );
  }

  private samplesPanel(): HTMLElement {
    const items = this.campaign.library.length
      ? this.campaign.library.map((s) =>
          el("div", { class: `list-item${s.rare ? " rare" : ""}` },
            el("div", {},
              el("div", { text: s.label }),
              el("div", { class: "meta", text: s.rare
                ? `催化样本 · 不会变质 · 训练时让「${catalystAffix(s.enemy)?.name ?? "?"}」更容易出现`
                : `质量 ${Math.round(s.quality * 100)}% · ${s.sourceStage ?? "未知来源"}` }),
            ),
            el("div", { text: `×${s.count}` }),
          ),
        )
      : [el("p", { class: "note", text: "库里还没有样本。先出征，把咬过的、失败的、活捉的带回来。" })];
    return el("div", { class: "panel" },
      el("h3", { text: "样本库" }),
      this.noteFold(
        `出征会变质 ${Math.round(decayRate(this.campaign) * 100)}% · 训练消耗四分之一 · 稀有活体作催化`,
        "见过、打过、被击败、活体捕获是四种不同的数据。活体最金贵；失败记录专门教它们别再正面送牙。稀有活体是催化样本，不变质，每炉用掉一只。",
      ),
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
      el("h3", { text: "训练炉" }),
      this.noteFold(
        tutorial ? "失败记录已勾好 · 确认后开炉，以报表数字为准" : "选模板、样本和目标 · 批量验证后挑一只存档",
        tutorial
          ? "用第一场的失败记录开一炉。你只需确认样本和目标——不要手调参数。训完会播一小段验证缩影，再出记录。走位好不好，以这份记录里的数字为准。"
          : "选择基础模板、训练样本和目标。一次生成一批候选，验证场会自动跑完，你只负责看记录、做保存。",
      ),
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
      const item = el("div", { class: `list-item${on ? " selected" : ""}${s.rare ? " rare" : ""}` },
        el("div", {},
          el("div", { text: s.label }),
          el("div", { class: "meta", text: s.rare
            ? `催化 · 「${catalystAffix(s.enemy)?.name ?? "?"}」更容易出现 · ×${s.count}`
            : `${SAMPLE_LABEL[s.kind]} · ${ENEMY_LABEL[s.enemy]} ×${s.count} · 质量 ${Math.round(s.quality * 100)}%` }),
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
    if (!candidateOptions(c).includes(this.trainDraft.count)) this.trainDraft.count = 192;
    for (const n of candidateOptions(c)) {
      const fuel = trainFuel(c, n);
      counts.append(choice(String(n), `${n >= 256 ? "更慢，更可能出极端个体" : "几秒内出报表"}${fuel ? ` · 炉温 生物质 ${fuel}` : " · 不耗生物质"}`, this.trainDraft.count === n, () => {
        this.trainDraft.count = n;
        this.showBase();
      }));
    }
    box.append(counts);

    if (level(c, "furnace") < 3) box.append(el("p", { class: "note", text: `训练炉 ${level(c, "furnace")} 级：更大的炉膛在「设施」里升级。` }));
    const picked = c.library.filter((s) => this.trainDraft.sampleIds.includes(s.id));
    const miss = missingFieldFor(c, picked.map((s) => s.enemy));
    if (miss) box.append(el("p", { class: "risk", text: `验证场还没有「${miss}」，这批样本只能拿混编场去验，新敌人的走位会训得不准。可以在「设施」里加建验证场。` }));
    box.append(this.coursePicker(picked));
    const fuelNow = trainFuel(c, this.trainDraft.count);
    if (fuelNow > c.biomass) box.append(el("p", { class: "risk", text: `这一炉要生物质 ${fuelNow}，现在只有 ${c.biomass}。换小一点的炉，或先去打一场。` }));
    if (picked.length) {
      const plan = consumptionPlan(picked, consumeShare(c));
      box.append(el("p", { class: "note", text: `这一炉会吃掉：${picked.map((s) => `${s.label} ${plan.find((x) => x.id === s.id)!.take}`).join("，")}。` }));
    }
    const go = this.btn("开始批量训练", () => this.beginTraining());
    go.setAttribute("data-guide", "train-go");
    if (!this.trainDraft.sampleIds.length || fuelNow > c.biomass) go.disabled = true;
    box.append(el("div", { class: "row sticky-go" }, go));
    return box;
  }

  /** 选课: main course and spot-check field, limited to fields the lab has built. */
  private coursePicker(picked: SampleStack[]): HTMLElement {
    const c = this.campaign;
    const fields = allowedFields(c);
    const auto = primaryField({ base: stockTemplate("sword"), samples: picked, goal: this.trainDraft.goal, highRisk: false, count: 0, fields });
    const wrap = el("div", { class: "course" },
      el("h3", { style: "font-size:18px;margin-top:14px", text: "选课" }),
      el("p", { class: "note", text: "主课决定每个候选在哪个靶场被打分；抽检是前列候选再跑的第二个场地，决定「稳健」那一档谁入围。默认跟着样本走。" }),
    );
    const prim = el("div", { class: "seg-row" }, el("span", { class: "k", text: "主课" }));
    const cur = this.trainDraft.course?.primary;
    const mk = (label: string, on: boolean, fn: () => void) => {
      const b = el("button", { class: `chip-btn hit${on ? " on" : ""}` }, label);
      b.addEventListener("click", () => { fn(); this.showBase(); });
      return b;
    };
    prim.append(mk(`跟样本（${FIELD_LABEL[auto]}）`, !cur, () => { this.trainDraft.course = { ...this.trainDraft.course, primary: undefined }; }));
    for (const f of fields.filter((x) => x !== "mixed" && x !== "capture")) {
      prim.append(mk(FIELD_LABEL[f], cur === f, () => { this.trainDraft.course = { ...this.trainDraft.course, primary: f }; }));
    }
    const chk = el("div", { class: "seg-row" }, el("span", { class: "k", text: "抽检" }));
    const curC = this.trainDraft.course?.check ?? "mixed";
    for (const f of ["mixed", ...fields.filter((x) => x !== "mixed" && x !== "capture")] as ValField[]) {
      chk.append(mk(f === "mixed" ? "混编" : FIELD_LABEL[f], curC === f, () => { this.trainDraft.course = { ...this.trainDraft.course, check: f === "mixed" ? undefined : f }; }));
    }
    wrap.append(prim, chk);
    return wrap;
  }

  private beginTraining(): void {
    const samples = this.campaign.library.filter((s) => this.trainDraft.sampleIds.includes(s.id));
    if (!samples.length) return;
    const base = findTemplate(this.campaign, this.trainDraft.templateId) ?? stockTemplate(this.trainDraft.role);
    const fuel = trainFuel(this.campaign, this.trainDraft.count);
    if (fuel > this.campaign.biomass) return;
    const cfg: TrainConfig = {
      base,
      samples,
      goal: this.trainDraft.goal,
      highRisk: this.trainDraft.highRisk,
      count: this.trainDraft.count,
      seed: (Date.now() ^ (this.campaign.serial * 997)) >>> 0,
      serial: this.campaign.serial,
      fields: allowedFields(this.campaign),
      course: this.trainDraft.course?.primary || this.trainDraft.course?.check ? { ...this.trainDraft.course } : undefined,
    };
    this.campaign.biomass -= fuel;
    this.lastFuel = fuel;
    consumeSamples(this.campaign, samples);
    this.trainDraft.sampleIds = this.trainDraft.sampleIds.filter((id) => this.campaign.library.some((s) => s.id === id));
    this.persist();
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
      // Shortlisted candidates go first so they survive the 24-template save trim.
      const keep = new Set([report.best.templateId, ...(report.shortlist ?? []).map((e) => e.view.templateId)]);
      this.campaign.lastTemplates = [...templates.filter((t) => keep.has(t.id)), ...templates.filter((t) => !keep.has(t.id))];
      this.campaign.serial += 1;
      sfx.play("train");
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
    const saveBest = this.btn("把首选存进档案", () => this.askSave(templates.find((t) => t.id === best.templateId)!, "best"));
    saveBest.setAttribute("data-guide", "save-best");
    recButtons.append(saveBest);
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
            ...(report.shortlist ?? []).filter((e) => e.sameAsBest).map((e) => el("span", { class: "angle-badge", title: ANGLE_HOW[e.angle], text: `同时是「${ANGLE_LABEL[e.angle]}」` })),
            el("ul", {}, ...best.lines.map((l) => el("li", { text: l }))),
            el("p", { text: `评语：${best.behavior}` }),
            best.risk ? el("p", { class: "risk", text: `风险备注：${best.risk}` }) : el("span"),
          ),
          report.shortlist?.length ? this.shortlistCol(report, templates) : el("div", {},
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
        el("details", { class: "note-fold report-notes" },
          el("summary", { text: `推荐：${report.recommendation.slice(0, 36)}${report.recommendation.length > 36 ? "…" : ""}` }),
          el("p", { style: "margin:8px 0 6px;font-size:13.5px", text: `推荐用途：${report.recommendation}` }),
          el("p", { class: "risk", style: "margin:0 0 6px", text: `风险备注：${report.riskNote}` }),
          el("div", { class: "cull" }, el("b", { text: "废弃统计  " }), el("span", { text: report.cull.join("  ·  ") })),
        ),
      );
      // Only the decision buttons stay pinned; everything else scrolls on short screens.
      const foot = el("div", { class: "report-actions" }, recButtons);
      const tip = reportDock(this.campaign, this.hintsOn());
      const dock = tip ? bindDock(dockEl(tip), () => {
        markSeen(this.campaign, tip.id);
        this.persist();
        this.showReport(report, templates, _cfg);
      }) : null;
      const sheet = el("div", { class: "report-sheet hit" },
        dock,
        body,
        foot,
      );
      return el("div", { class: "shade" }, sheet);
    });
    const tip = reportDock(this.campaign, this.hintsOn());
    if (tip) pulse(this.ui, tip.pulse);
  }

  /** Shortlist column: one card per direction, each with its own save button and measured differences. */
  private shortlistCol(report: ReportCard, templates: Template[]): HTMLElement {
    const col = el("div", { class: "shortlist" },
      el("div", { class: "report-kicker", text: "入围 · 按不同取向各挑一只" }),
    );
    for (const e of (report.shortlist ?? []).filter((x) => !x.sameAsBest)) {
      const t = templates.find((x) => x.id === e.view.templateId);
      const save = this.btn("存这只", () => { if (t) this.askSave(t, "mutant"); }, "small ghost");
      if (!t) save.disabled = true;
      col.append(el("div", { class: "cand compact short" },
        el("div", { class: "short-head" },
          el("span", { class: `angle a-${e.angle}`, title: ANGLE_HOW[e.angle], text: ANGLE_LABEL[e.angle] }),
          el("h3", { text: e.view.name }),
        ),
        el("p", { class: "diff", text: e.diff }),
        e.view.mutations.length ? el("p", { class: "meta", text: `词条：${e.view.mutations.join("、")}` }) : null,
        el("p", { text: e.view.risk ? `${e.view.behavior}　${e.view.risk}` : e.view.behavior }),
        save,
      ));
    }
    return col;
  }

  private askSave(template: Template, why: "best" | "mutant"): void {
    this.render(() => {
      const slots = el("div", { class: "slots" });
      for (let i = 0; i < archiveSize(this.campaign); i++) {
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
          el("p", { class: "lead", text: `档案室只有 ${archiveSize(this.campaign)} 个槽位。选一个空位，或覆盖旧模板。` }),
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
              : "模板已在档案。去「出征」配兵，或再训一炉。" }),
          el("div", { class: "row" },
            tutorial
              ? this.btn("量产，再战铁壳丘陵", () => {
                  this.prepareRematch(template);
                  this.startStage(getStage("iron-hill-rematch"), this.deployFromPicks(true), true, true);
                })
              : this.btn("前往出征", () => { this.baseTab = "workshop"; this.showBase(); }),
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
            choice("销毁", "回收一点奶酪，和这一炉炉温的一半生物质。干净，但没有记忆。", false, () => this.doDispose("destroy")),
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
      // Slag gives back a little of the furnace heat; never more than went in plus a crumb.
      this.campaign.cheese += 2;
      this.campaign.biomass += 2 + Math.ceil(this.lastFuel * 0.5);
      this.lastFuel = 0;
    } else if (kind === "compress") {
      this.campaign.library = this.campaign.library.map((s) => ({ ...s, quality: Math.min(1, s.quality + 0.04) }));
      this.campaign.biomass += 1;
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
    const c = this.campaign;
    const size = archiveSize(c);
    const box = el("div", { class: "panel" },
      el("h3", { text: "模板档案" }),
      this.noteFold(
        `${size} 个正式槽位 · 库存原模不占位 · 词条会遗传也可能丢掉`,
        `正式槽位随档案室等级变化（现在 ${level(c, "archive")} 级）。库存原模始终可以调用。每份模板记着谱系和词条。`,
      ),
    );
    const slots = el("div", { class: "slots arch" });
    for (let i = 0; i < size; i++) {
      const cur = c.archive[i];
      const picked = !!cur && this.fusePick.includes(cur.id);
      const card = el("div", { class: `slot${cur ? " filled" : ""}${picked ? " picked" : ""}` });
      if (!cur) {
        card.append(el("div", { class: "empty", text: `空位 ${i + 1}` }));
      } else {
        card.append(
          el("div", { class: "name", text: cur.name }),
          el("div", { class: "meta", text: `${ROLE_LABEL[cur.role]} · 第 ${cur.generation} 代${cur.fusedFrom ? " · 融合体" : ""}` }),
        );
        const lin = cur.fusedFrom ? `${cur.fusedFrom[0]} ＋ ${cur.fusedFrom[1]}` : (cur.lineage ?? []).length ? `← ${(cur.lineage ?? []).slice(0, 3).join(" ← ")}` : "← 库存原模";
        card.append(el("div", { class: "meta lineage", text: `谱系 ${lin}` }));
        const trained = trainedOnText(cur);
        if (trained) card.append(el("div", { class: "meta", text: trained }));
        if (cur.mutations.length) {
          const chips = el("div", { class: "chips" });
          for (const m of cur.mutations) chips.append(el("span", { class: `chip ${m.kind}`, title: AFFIX_BY_ID[m.id]?.blurb ?? m.blurb, text: m.name }));
          for (const syn of synergiesOf(cur.mutations.map((m) => m.id))) chips.append(el("span", { class: `chip syn ${syn.kind}`, title: syn.blurb, text: `组合·${syn.name}` }));
          card.append(chips);
        }
        card.append(el("div", { class: "meta", text: cur.notes ?? "已训练模板" }));
        const pick = this.btn(picked ? "取消融合选择" : "选作融合", () => {
          this.fusePick = picked ? this.fusePick.filter((x) => x !== cur.id) : [...this.fusePick, cur.id].slice(-2);
          this.showBase();
        }, "ghost small");
        card.append(el("div", { class: "row", style: "margin-top:6px" }, pick));
      }
      slots.append(card);
    }
    box.append(slots);

    // Fusion vat
    const [ia, ib] = this.fusePick;
    const a = ia ? findTemplate(c, ia) : undefined;
    const b = ib ? findTemplate(c, ib) : undefined;
    const why = canFuse(a, b);
    const vat = el("div", { class: "vat" },
      el("h3", { style: "font-size:18px", text: "融合槽" }),
      this.noteFold(
        `同职业两份合并 · 奶酪 ${FUSION_COST.cheese} · 生物质 ${FUSION_COST.biomass}`,
        `特征取两者之长，走位取平均，词条合并（冲突只留一个，最多 3 条）。融合后会在验证场和父本各跑一场，数字摆在一起给你看。`,
      ),
      el("p", { text: a || b ? `已选：${[a?.name, b?.name].filter(Boolean).join(" ＋ ")}` : "在上面选两份模板。" }),
    );
    const poor = c.cheese < FUSION_COST.cheese || c.biomass < FUSION_COST.biomass;
    const go = this.btn("开始融合", () => this.doFuse());
    go.disabled = !!why || poor;
    vat.append(el("div", { class: "row" }, go, el("span", { class: "note", text: why ?? (poor ? "奶酪或生物质不够" : "") })));
    box.append(vat);
    box.append(this.rosterBlock());
    return box;
  }

  private rosterBlock(): HTMLElement {
    const c = this.campaign;
    const wrap = el("div", { class: "roster" }, el("h3", { style: "font-size:18px", text: `老兵名册 ${c.veterans.length}/${MAX_VETERANS}` }));
    if (!c.veterans.length) wrap.append(el("p", { class: "note", text: "还没有。一场里击杀、破壳或捕获远超同伴、并且活着回来的那一只，会被记下来。" }));
    const card = (v: Veteran) => el("div", { class: `vet${v.alive ? "" : " fallen"}` },
      el("b", { text: `「${v.title}」` }),
      el("span", { class: "meta", text: ` ${ROLE_LABEL[v.role]} · ${v.templateName || "未知模板"} · 起于${v.origin} · ${v.battles} 场 · 击杀 ${v.kills} · 破壳 ${v.cracks} · 捕获 ${v.caps} · 侧后 ${v.rear} 口` }),
      v.fell ? el("div", { class: "meta", text: `阵亡：${v.fell}` }) : null,
      el("ul", {}, ...v.log.map((l) => el("li", { text: l }))),
    );
    for (const v of c.veterans) wrap.append(card(v));
    if (c.fallen.length) {
      wrap.append(el("h3", { style: "font-size:16px;margin-top:10px", text: "纪念墙" }));
      for (const v of c.fallen) wrap.append(card(v));
    }
    return wrap;
  }

  private doFuse(): void {
    const c = this.campaign;
    const a = findTemplate(c, this.fusePick[0] ?? "");
    const b = findTemplate(c, this.fusePick[1] ?? "");
    if (!a || !b || canFuse(a, b)) return;
    c.cheese -= FUSION_COST.cheese;
    c.biomass -= FUSION_COST.biomass;
    const child = fuse(a, b, c.serial);
    const fields: ("armor" | "mixed")[] = a.role === "sword" ? ["armor", "mixed"] : ["mixed"];
    const lines: string[] = [];
    for (const f of fields) {
      const row = [a, b, child].map((t) => runValidation(t, f, 4242));
      const label = f === "armor" ? "纯铁壳" : "混编抽检";
      const fmtRow = (r: ReturnType<typeof runValidation>) =>
        f === "armor" ? `击杀 ${r.killed}，侧后 ${Math.round(r.rearRatio * 100)}%，损耗 ${Math.round(r.casualties * 100)}%` : `存活 ${Math.round((1 - r.casualties) * 100)}%，击杀 ${r.killed}，毒雾倒下 ${r.poisonDeaths}`;
      lines.push(`${label}：${a.name} ${fmtRow(row[0]!)}；${b.name} ${fmtRow(row[1]!)}；融合体 ${fmtRow(row[2]!)}`);
      const facts = child.mutations.map((m) => affixFact(m.id, row[2]!.aff)).filter(Boolean);
      if (facts.length) lines.push(`融合体词条实测（${label}）：${facts.join("，")}`);
    }
    const lost = [...a.mutations, ...b.mutations].filter((m) => !child.mutations.some((x) => x.id === m.id)).map((m) => m.name);
    if (lost.length) lines.push(`融合时丢掉的词条：${[...new Set(lost)].join("、")}`);
    this.fuseResult = { child, lines };
    sfx.play("upgrade");
    this.persist();
    this.showFuseResult();
  }

  private showFuseResult(): void {
    const r = this.fuseResult;
    if (!r) return;
    const c = this.campaign;
    const child = r.child;
    const empty = c.archive.findIndex((s, i) => !s && i < archiveSize(c));
    const place = (slot: number) => {
      this.campaign = saveToSlot(this.campaign, slot, child);
      this.fusePick = [];
      this.fuseResult = null;
      this.persist();
      this.baseTab = "archive";
      this.showBase();
    };
    const opts = el("div", { class: "row" });
    if (empty >= 0) opts.append(this.btn(`存入空位 ${empty + 1}`, () => place(empty)));
    for (const id of this.fusePick) {
      const idx = c.archive.findIndex((s) => s?.id === id);
      if (idx >= 0) opts.append(this.btn(`替换 ${c.archive[idx]!.name}`, () => place(idx), "ghost"));
    }
    opts.append(this.btn("倒掉", () => { this.fuseResult = null; this.fusePick = []; this.showBase(); }, "ghost"));
    this.render(() =>
      el("div", { class: "shade" },
        el("div", { class: "modal hit" },
          el("h2", { text: `融合体「${child.name}」` }),
          el("p", { class: "lead", text: `第 ${child.generation} 代 · 词条：${child.mutations.map((m) => m.name).join("、") || "无"}` }),
          el("ul", {}, ...r.lines.map((l) => el("li", { text: l }))),
          opts,
        ),
      ),
    );
  }

  private labPanel(): HTMLElement {
    const c = this.campaign;
    const box = el("div", { class: "panel" },
      el("h3", { text: "设施" }),
      this.noteFold(
        `升级越买越贵（+${Math.round(COST_STEP * 100)}%）· 2 级要选方向`,
        "奶酪来自战利品和首通奖励，同一关打得越多掉得越少；生物质来自活着回营的鼠和首通奖励。训练炉、冷库、复制车间到 2 级时二选一，选了不能改。",
      ),
    );
    const grid = el("div", { class: "fac-grid" });
    for (const f of FACILITIES) {
      const lv = level(c, f.id);
      const cost = upgradeCost(c, f.id);
      const card = el("div", { class: `fac fac-${f.id}` },
        el("div", { class: "fac-head" },
          el("b", { text: f.name }),
          el("span", { class: "pips" }, ...[1, 2, 3].map((i) => el("i", { class: i <= lv ? "on" : "" }))),
        ),
        el("p", { class: "meta", text: f.blurb }),
        el("p", { text: `现在：${levelText(c, f.id)}` }),
        cost && !(lv === 1 && f.branches) ? el("p", { class: "meta", text: `下一级：${nextLevelText(c, f.id)}` }) : null,
        !cost ? el("p", { class: "meta", text: "已到顶级" }) : null,
      );
      if (cost && lv === 1 && f.branches) {
        // Fork: two directions, each its own button.
        const fork = el("div", { class: "fork" });
        for (const br of ["a", "b"] as Branch[]) {
          const def = f.branches[br];
          const b = this.btn(`${def.name}`, () => {
            if (upgrade(this.campaign, f.id as FacilityId, br)) {
              sfx.play("upgrade");
              this.baseNote = `${f.name}选了「${def.name}」，升到 2 级。`;
              this.persist();
            }
            this.showBase();
          }, "small ghost");
          b.disabled = !canUpgrade(c, f.id);
          fork.append(el("div", { class: "fork-opt" }, b, el("p", { class: "meta", text: `2 级：${def.levels[0]}；3 级：${def.levels[1]}` })));
        }
        card.append(el("p", { class: "meta", text: `升到 2 级（奶酪 ${cost.cheese} · 生物质 ${cost.biomass}），二选一：` }), fork);
      } else if (cost) {
        const b = this.btn(`升级（奶酪 ${cost.cheese} · 生物质 ${cost.biomass}）`, () => {
          if (upgrade(this.campaign, f.id as FacilityId)) {
            sfx.play("upgrade");
            this.baseNote = `${f.name}升到 ${level(this.campaign, f.id)} 级。`;
            this.persist();
          }
          this.showBase();
        }, "small");
        b.disabled = !canUpgrade(c, f.id);
        card.append(b);
      }
      grid.append(card);
    }
    box.append(grid);
    return box;
  }

  private bestiaryPanel(): HTMLElement {
    const c = this.campaign;
    const kinds: EnemyKind[] = ["beetle", "slime", "frog", "wagon", "bomber", "ant", "crab", "tower", "queen"];
    const seenN = kinds.filter((k) => (c.bestiary[k]?.seen ?? 0) > 0).length;
    const pages = kinds.filter((k) => dissected(c.bestiary[k], k)).length;
    const box = el("div", { class: "panel" },
      el("h3", { text: "图鉴" }),
      this.noteFold(
        `已遭遇 ${seenN}/${kinds.length} · 解剖备忘 ${pages}/${kinds.length}`,
        "数字只记真实发生的事：见过几只、打倒几只、活捉几只。活捉（或拆塔、击倒母后）才会写出解剖备忘。",
      ),
    );
    const grid = el("div", { class: "beast-grid" });
    for (const k of kinds) {
      const e = c.bestiary[k];
      const def = ENEMY_DEFS[k];
      if (!e || e.seen === 0) {
        grid.append(el("div", { class: "beast unknown" }, el("b", { text: "？？？" }), el("p", { class: "meta", text: "尚未遭遇" })));
        continue;
      }
      const traits = Object.entries(def.traits).filter(([, v]) => v >= 0.3).map(([key]) => TRAIT_WORD[key] ?? key);
      const card = el("div", { class: "beast" },
        el("div", { class: "beast-head" },
          el("img", { src: this.enemyIcon(k), alt: "" }),
          el("div", {}, el("b", { text: ENEMY_LABEL[k] }), el("div", { class: "meta", text: `特征：${traits.join("、")}` })),
        ),
        el("p", { class: "meta", text: def.blurb }),
        el("p", { text: `见过 ${e.seen} · 打倒 ${e.killed} · 活捉 ${e.captured}${e.firstStage ? `　初遇：${e.firstStage}` : ""}` }),
      );
      if (def.rareName) {
        const rareLine = k === "queen"
          ? (e.rareCaptured > 0 ? `已拾到「${def.rareName}」${e.rareCaptured} 片。${def.rareNote ?? ""}` : "击倒母后会掉下一片甲。")
          : e.rareSeen > 0
            ? `稀有变种「${def.rareName}」：见过 ${e.rareSeen}，活捉 ${e.rareCaptured}。${def.rareNote ?? ""}`
            : "据说存在稀有变种，还没见过。";
        card.append(el("p", { class: `rare-line${e.rareCaptured > 0 ? " got" : ""}`, text: rareLine }));
      }
      card.append(dissected(e, k)
        ? el("p", { class: "dissect", text: def.dissect })
        : el("p", { class: "meta locked", text: k === "tower" ? "拆掉一座，就能写解剖备忘。" : k === "queen" ? "击倒它，才能写解剖备忘。" : "活捉一只，才能写解剖备忘。" }));
      grid.append(card);
    }
    box.append(grid);
    box.append(this.eliteBookBlock());
    return box;
  }

  private wallPanel(): HTMLElement {
    const c = this.campaign;
    const doneN = CHALLENGES.filter((ch) => c.challenges[ch.id]).length;
    const box = el("div", { class: "panel" },
      el("h3", { text: `挑战墙 ${doneN} / ${CHALLENGES.length}` }),
      this.noteFold(
        "终局长线目标 · 达成发奶酪",
        "进度只看存档里真实打出来的记录：潮位、每个节点最好成绩、图鉴、老兵。达成时发奶酪，用来继续刷高潮位。",
      ),
    );
    const grid = el("div", { class: "beast-grid wall" });
    for (const ch of CHALLENGES) {
      const [a, b] = ch.progress(c);
      const done = c.challenges[ch.id];
      grid.append(el("div", { class: `beast${done ? " done" : ""}` },
        el("b", { text: `${done ? "✓ " : ""}${ch.title}` }),
        el("p", { class: "meta", text: ch.goal }),
        el("div", { class: "bar" }, el("i", { style: `width:${Math.round((Math.min(a, b) / b) * 100)}%` })),
        el("p", { text: done ? `达成：${done}` : `${a} / ${b} · 奖励奶酪 ${ch.reward}` }),
      ));
    }
    box.append(grid);
    // Per-node bests, straight from the records.
    const rows = Object.entries(c.records).sort(([x], [y]) => x.localeCompare(y));
    if (rows.length) {
      box.append(el("h3", { style: "font-size:18px;margin-top:16px", text: "节点最好成绩" }));
      const list = el("div", { class: "list" });
      for (const [key, r] of rows) {
        const [id, t] = key.split("@");
        if (!id || !nodeExists(id)) continue;
        list.append(el("div", { class: "list-item" },
          el("div", {}, el("div", { text: `${getStage(id).name} · ${TIDE_LABEL[Number(t) || 1]}` }),
            el("div", { class: "meta", text: `胜 ${r.wins} 场 · 最高存活 ${(r.bestAlive / 10).toFixed(1)}% · 最快 ${r.fastest} 秒 · 零阵亡 ${r.flawless} 次` }))));
      }
      box.append(list);
    }
    return box;
  }

  /** Elite affixes met on tides, and affix combos seen firing. Unknown entries stay as "？？？". */
  private eliteBookBlock(): HTMLElement {
    const c = this.campaign;
    const met = ELITE_IDS.filter((id) => c.eliteBook[id]);
    const wrap = el("div", { class: "elite-book" },
      el("h3", { style: "font-size:18px;margin-top:16px", text: `精英词条 ${met.length} / ${ELITE_IDS.length}` }),
      el("p", { class: "note", text: "潮位 2、3 才会出现。只记遇到过的：出现几只、倒下几只、在哪初遇。" }),
    );
    const grid = el("div", { class: "beast-grid" });
    for (const id of ELITE_IDS) {
      const d = ELITES[id];
      const r = c.eliteBook[id];
      grid.append(r
        ? el("div", { class: "beast" }, el("b", { text: `「${d.name}」`, style: `color:#${d.color.toString(16).padStart(6, "0")};text-shadow:0 1px 1px #0006` }),
            el("p", { class: "meta", text: d.how }), el("p", { text: `出现 ${r.seen} · 倒下 ${r.killed}${r.first ? `　初遇：${r.first}` : ""}` }),
            el("p", { class: "dissect", text: d.counter }))
        : el("div", { class: "beast unknown" }, el("b", { text: "？？？" }), el("p", { class: "meta", text: "尚未遭遇" })));
    }
    wrap.append(grid);
    const found = SYNERGIES.filter((x) => c.combos[x.id]);
    wrap.append(el("h3", { style: "font-size:18px;margin-top:16px", text: `词条组合 ${found.length} / ${SYNERGIES.length}` }),
      el("p", { class: "note", text: "两条词条同时长在一份模板上、并且在实战里真的触发过，才算发现。" }));
    const g2 = el("div", { class: "beast-grid" });
    for (const x of SYNERGIES) {
      const r = c.combos[x.id];
      g2.append(r
        ? el("div", { class: "beast" }, el("b", { text: `「${x.name}」${x.kind === "bad" ? "（坏组合）" : ""}` }),
            el("p", { class: "meta", text: `${AFFIX_BY_ID[x.pair[0]]?.name ?? x.pair[0]} + ${AFFIX_BY_ID[x.pair[1]]?.name ?? x.pair[1]}` }),
            el("p", { text: x.blurb }), el("p", { class: "meta", text: `实战触发 ${r.fired} 次　初见：${r.first}` }))
        : el("div", { class: "beast unknown" }, el("b", { text: "？？？" }), el("p", { class: "meta", text: "还没在实战里触发过" })));
    }
    wrap.append(g2);
    return wrap;
  }

  private enemyIcon(k: EnemyKind): string {
    const key = `enemy-${k}`;
    if (this.iconCache[key]) return this.iconCache[key]!;
    try {
      const tex = this.scene?.textures.get(key);
      const src = tex?.getSourceImage() as HTMLCanvasElement | HTMLImageElement | undefined;
      if (src && "toDataURL" in src) return (this.iconCache[key] = src.toDataURL());
    } catch {
      /* ignore */
    }
    return "";
  }

  /** Underground cross-section: sole base navigation; labels match panel names. */
  private burrow(): HTMLElement {
    const c = this.campaign;
    const hereOf = (tabs: BaseTab[]) => tabs.includes(this.baseTab);
    const go = (tab: BaseTab) => () => { this.baseNote = ""; this.baseTab = tab; this.showBase(); };
    const room = (
      cls: string,
      label: string,
      tab: BaseTab,
      lv: number,
      active: boolean,
      guide: string,
      ...inner: (HTMLElement | null)[]
    ) => {
      const r = el("div", { class: `room ${cls}${active ? " here" : ""}`, "data-guide": guide },
        el("div", { class: "room-label" }, el("span", { text: label }), el("span", { class: "pips" }, ...[1, 2, 3].map((i) => el("i", { class: i <= lv ? "on" : "" })))),
        ...inner,
      );
      r.addEventListener("click", go(tab));
      return r;
    };
    const jars = el("div", { class: "jars" });
    for (const s of c.library.slice(0, 10)) {
      jars.append(el("i", { class: s.rare ? "rare" : "", style: `opacity:${(0.35 + s.quality * 0.65).toFixed(2)}`, title: `${s.label} ×${s.count}` }));
    }
    const shelves = el("div", { class: "shelves" });
    for (let i = 0; i < archiveSize(c); i++) shelves.append(el("i", { class: c.archive[i] ? "on" : "" }));
    const flags = el("div", { class: "flags" }, ...allowedFields(c).map(() => el("i")));
    const flame = el("div", { class: `flame lv${level(c, "furnace")}` });
    const belt = el("div", { class: "belt" }, ...Array.from({ length: 4 + level(c, "workshop") * 2 }, (_, i) => el("i", { style: `animation-delay:${(-i * 0.6).toFixed(1)}s` })));
    const beasts = Object.values(c.bestiary).filter((e) => e.seen > 0).length;
    const wallDone = Object.keys(c.challenges ?? {}).length;
    const runners = el("div", { class: "runners" }, ...Array.from({ length: 6 }, (_, i) => el("i", { style: `animation-delay:${(-i * 1.7).toFixed(1)}s;top:${[14, 48, 82][i % 3]}%` })));
    return el("div", { class: "burrow" },
      el("div", { class: "surface" }),
      runners,
      room("r-samples", "样本库", "samples", level(c, "cold"), hereOf(["samples"]), "nav-samples", jars),
      room("r-furnace", "训练炉", "furnace", level(c, "furnace"), hereOf(["furnace", "reports"]), "nav-furnace", flame),
      room("r-archive", "模板档案", "archive", level(c, "archive"), hereOf(["archive"]), "nav-archive", shelves),
      room("r-workshop", "出征", "workshop", level(c, "workshop"), hereOf(["workshop"]), "nav-workshop", belt),
      room("r-field", "设施", "lab", level(c, "field"), hereOf(["lab"]), "nav-lab", flags),
      room("r-beast", wallDone ? `图鉴 ${beasts}/9` : `图鉴 ${beasts}/9`, "bestiary", Math.min(3, Math.ceil(beasts / 3)), hereOf(["bestiary", "wall"]), "nav-bestiary", null),
    );
  }

  /** Record combos that actually fired; the first time is a discovery. */
  private comboDebrief(sim: BattleSim, stage: StageDef): string[] {
    const out: string[] = [];
    for (const [id, n] of Object.entries(sim.stats.syn)) {
      if (n <= 0) continue;
      const def = SYNERGIES.find((x) => x.id === id);
      if (!def) continue;
      const rec = this.campaign.combos[id];
      if (rec) rec.fired += n;
      else {
        this.campaign.combos[id] = { first: stage.name, fired: n };
        out.push(`发现组合「${def.name}」（${AFFIX_BY_ID[def.pair[0]]?.name ?? def.pair[0]} + ${AFFIX_BY_ID[def.pair[1]]?.name ?? def.pair[1]}）：这场生效 ${n} 次。去图鉴页看记录`);
      }
    }
    return out;
  }

  private tideFor(stage: StageDef): number {
    if (stage.tutorialLoss || stage.id.startsWith("preview")) return 1;
    const want = this.tidePick[stage.id] ?? 1;
    const open = Math.min(MAX_TIDE, (this.campaign.tides[stage.id] ?? 0) + 1);
    return Math.max(1, Math.min(want, open, this.campaign.cleared.includes(stage.id) ? MAX_TIDE : 1));
  }

  /** Tide picker for a cleared node: tier n opens once tier n-1 is won. */
  private tideRow(stage: StageDef): HTMLElement | null {
    const c = this.campaign;
    if (stage.tutorialLoss || !c.cleared.includes(stage.id)) return null;
    const best = c.tides[stage.id] ?? 1;
    const cur = this.tideFor(stage);
    const row = el("div", { class: "posts tides" });
    for (let t = 1; t <= MAX_TIDE; t++) {
      const open = t <= best + 1;
      const b = el("button", { class: `post${t === cur ? " on" : ""}`, text: `${TIDE_LABEL[t]}${t <= best ? " ✓" : ""}` }) as HTMLButtonElement;
      b.disabled = !open;
      b.addEventListener("click", () => { this.tidePick[stage.id] = t; this.showBase(); });
      row.append(b);
    }
    const r = TIDES[cur]!;
    const rw = tideReward(cur);
    const desc = cur === 1 ? "按原设计打。" :
      `敌人 +${Math.round((r.countMul - 1) * 100)}%（车队不加），约 ${Math.round(r.eliteShare * 100)}% 变成精英（随机词条）${r.rockfall ? "，每 22 秒落石一次（先预警 1.6 秒）" : ""}。首次打赢：奶酪 +${rw.cheese}，生物质 +${rw.biomass}；新潮位的战利品从 100% 重新算。`;
    return el("div", { class: "captain-box deploy-pick" }, el("div", { text: "潮位" }), el("div", { class: "meta", text: desc }), row);
  }

  private tideDebrief(sim: BattleSim, stage: StageDef): string[] {
    const c = this.campaign;
    const st = sim.stats;
    const lines: string[] = [];
    for (const [id, [n, down]] of Object.entries(st.elites)) {
      const d = ELITES[id as EliteId];
      if (!d) continue;
      const book = c.eliteBook[id] ?? (c.eliteBook[id] = { seen: 0, killed: 0, first: stage.name });
      const fresh = book.seen === 0;
      book.seen += n;
      book.killed += down;
      let extra = "";
      if (id === "venom" && st.venomClouds) extra = `，留下 ${st.venomClouds} 团毒雾`;
      if (id === "split" && st.splitAnts) extra = `，裂出 ${st.splitAnts} 只工蚁`;
      if (id === "regen" && st.regenHp >= 1) extra = `，一共回了 ${Math.round(st.regenHp)} 血`;
      lines.push(`${fresh ? "新精英 " : ""}「${d.name}」${n} 只，倒下 ${down}${extra}`);
    }
    if (st.rockfalls) lines.push(`落石 ${st.rockfalls} 次，砸中 ${st.rockHits} 只`);
    if (sim.tide > 1 && sim.outcome === "victory" && (c.tides[stage.id] ?? 1) < sim.tide) {
      c.tides[stage.id] = sim.tide;
      const rw = tideReward(sim.tide);
      c.cheese += rw.cheese;
      c.biomass += rw.biomass;
      lines.push(`首次打赢这个潮位：奶酪 +${rw.cheese}，生物质 +${rw.biomass}${sim.tide < MAX_TIDE ? `，${TIDE_LABEL[sim.tide + 1]} 开放` : ""}`);
    }
    return lines;
  }

  /** Fold the captain's battle in and enlist this battle's standout survivor. Returns the debrief lines. */
  private updateVeterans(sim: BattleSim, stage: StageDef): string[] {
    const c = this.campaign;
    const lines: string[] = [];
    if (sim.captainVet) {
      const idx = c.veterans.findIndex((v) => v.id === sim.captainVet);
      if (idx >= 0) {
        const v = foldCaptain(c.veterans[idx]!, sim, stage.name);
        const assist = sim.stats.captainAssists ? `，身边同队咬出 ${fmt(sim.stats.captainAssists)} 口加成` : "";
        if (v.alive) {
          c.veterans[idx] = v;
          lines.push(`队长「${v.title}」回营（${v.log[0]!.replace(/^[^：]*：/, "")}${assist}）`);
        } else {
          c.veterans.splice(idx, 1);
          c.fallen = [v, ...c.fallen].slice(0, MAX_FALLEN);
          if (this.captainPick === v.id) this.captainPick = "";
          lines.push(`队长「${v.title}」没有回来：${v.fell}${assist}。名字留在档案室的纪念墙上`);
        }
      }
    }
    const fresh = pickVeteran(sim, stage.name, (id) => findTemplate(c, id)?.name ?? id, c.serial * 1000 + c.sorties, [...c.veterans, ...c.fallen].map((v) => v.title));
    if (fresh) {
      if (c.veterans.length < MAX_VETERANS) {
        c.veterans.push(fresh);
        lines.push(`新老兵「${fresh.title}」：${fresh.log[0]!.replace(/^[^：]*：/, "")}。可以在出征页让它带队`);
      } else {
        let low = 0;
        c.veterans.forEach((v, i) => { if (vetScore(v) < vetScore(c.veterans[low]!)) low = i; });
        if (vetScore(fresh) > vetScore(c.veterans[low]!)) {
          const old = c.veterans[low]!;
          c.veterans[low] = fresh;
          lines.push(`新老兵「${fresh.title}」顶替了名册里记录最薄的「${old.title}」`);
        }
      }
    }
    return lines;
  }

  /** One line per explicit post, from the real per-mouse outcome. Nothing if every group was on auto. */
  private postLine(sim: BattleSim, deploy: DeployGroup[]): HTMLElement | null {
    const used = [...new Set(deploy.map((g) => g.post ?? "auto"))].filter((k) => k !== "auto");
    if (!used.length) return null;
    const parts: string[] = [];
    for (const k of used) {
      const code = POST_CODE[k];
      let n = 0, alive = 0;
      for (const m of sim.mice) if (m.post === code) { n++; if (m.alive) alive++; }
      if (!n) continue;
      let extra = "";
      if (k === "reserve") extra = sim.stats.reserveAt >= 0 ? `，第 ${sim.stats.reserveAt} 秒投入（${sim.stats.reserveWhy === "lost" ? "前线折了三成" : sim.stats.reserveWhy === "near" ? "敌人摸到后方" : "等满时间"}）` : "，没等到投入";
      parts.push(`${POST_LABEL[k]} ${n} 只回来 ${alive}${extra}`);
    }
    return parts.length ? el("p", { class: "note", text: `阵位：${parts.join("；")}。` }) : null;
  }

  private affixDebrief(deploy: DeployGroup[], counters: Record<string, number>): string[] {
    const ids = new Set<string>();
    for (const g of deploy) for (const m of g.template.mutations) ids.add(m.id);
    const out: string[] = [];
    for (const id of ids) {
      const f = affixFact(id, counters);
      const name = AFFIX_BY_ID[id]?.name ?? id;
      out.push(f ? `「${name}」${f}` : `「${name}」这场没有发作`);
    }
    return out;
  }

  private workshopPanel(): HTMLElement {
    const c = this.campaign;
    const options: Template[] = [...allStock(), ...c.archive.filter((t): t is Template => !!t)];
    if (!this.deployPicks.length) this.deployPicks = this.defaultPicks();
    if (!this.selectedNode || !nodeExists(this.selectedNode)) this.selectedNode = defaultNode(c);

    const box = el("div", { class: "panel" },
      el("h3", { text: "出征" }),
      this.noteFold(
        `最多 ${maxTemplates(c)} 份档案模板 · ${maxMice(c)} 只 · 出征耗奶酪、样本会变质`,
        "库存原模可补足盾、网、记录。阵位只决定开场站位、何时入场和先咬谁，不加数值。预备队最多等 " + String(RESERVE_HOLD) + " 秒。",
      ),
    );

    // Player order: where → tide → roster → go.
    box.append(el("h3", { class: "workshop-section", text: "1. 去哪里" }));
    const map = campaignMap(c, { selected: this.selectedNode, onSelect: (id) => { this.selectedNode = id; this.showBase(); } });
    map.setAttribute("data-guide", "map");
    map.classList.add("workshop-map");
    box.append(map);

    const carry = this.deployPicks.map((p) => findTemplate(c, p.templateId)).filter((x): x is Template => !!x);
    const det = nodeDetail(c, this.selectedNode, carry);
    box.append(det.el);
    const tr = det.open ? this.tideRow(det.stage) : null;
    if (tr) {
      box.append(el("h3", { class: "workshop-section", text: "2. 潮位" }));
      box.append(tr);
    }

    box.append(el("h3", { class: "workshop-section", text: tr ? "3. 配兵" : "2. 配兵" }));
    const list = el("div", { class: "list" });
    this.deployPicks.forEach((p, idx) => {
      const t = findTemplate(c, p.templateId);
      if (!t) return;
      const post = p.post ?? "auto";
      const postSel = el("select", { class: "post-select", title: POST_HOW[post] }) as HTMLSelectElement;
      for (const k of POSTS) {
        const o = el("option", { value: k, text: `${POST_LABEL[k]}` }) as HTMLOptionElement;
        if (k === post) o.selected = true;
        postSel.append(o);
      }
      postSel.addEventListener("change", () => {
        p.post = postSel.value as Post;
        this.showBase();
      });
      const row = el("div", { class: "list-item deploy-pick" },
        el("div", { class: "deploy-row-main" },
          el("div", {},
            el("div", { text: `${ROLE_LABEL[t.role]} · ${t.name}` }),
            el("div", { class: "meta", text: `${t.origin === "stock" ? "库存" : "档案"} · ${POST_LABEL[post]}` }),
          ),
          el("div", { class: "row" },
            postSel,
            qtyBtn("-", () => { p.count = Math.max(0, p.count - 10); this.showBase(); }),
            el("span", { text: String(p.count) }),
            qtyBtn("+", () => { p.count = Math.min(maxMice(c), p.count + 10); this.showBase(); }),
            this.btn("移除", () => { this.deployPicks.splice(idx, 1); this.showBase(); }, "ghost small"),
          ),
        ),
      );
      list.append(row);
    });
    box.append(list);

    if (c.veterans.length) {
      const capSel = el("select", { class: "post-select" }) as HTMLSelectElement;
      const opts: [string, string][] = [["", "不带队长"], ...c.veterans.map((v): [string, string] => [v.id, `「${v.title}」${ROLE_LABEL[v.role]}`])];
      for (const [id, label] of opts) {
        const o = el("option", { value: id, text: label }) as HTMLOptionElement;
        if (id === this.captainPick) o.selected = true;
        capSel.append(o);
      }
      capSel.addEventListener("change", () => { this.captainPick = capSel.value; this.showBase(); });
      const cur = c.veterans.find((v) => v.id === this.captainPick);
      const has = cur && this.deployPicks.some((p) => { const t = findTemplate(c, p.templateId); return p.count > 0 && t && t.role === cur.role; });
      box.append(el("div", { class: "captain-box deploy-pick" },
        el("div", { text: "队长" }),
        el("div", { class: "meta", text: cur
          ? (has ? `「${cur.title}」跟队上场：自身血量随战绩加，同队近距多咬 10%。死了就真死。` : `这次没有带${ROLE_LABEL[cur.role]}，队长留在营里。`)
          : "从老兵里选一只带队。" }),
        capSel));
    }

    const addRow = el("div", { class: "choices", style: "margin-top:10px" });
    for (const t of options) {
      if (this.deployPicks.some((p) => p.templateId === t.id)) continue;
      const archived = t.origin !== "stock";
      const usedArchived = this.deployPicks.filter((p) => {
        const x = findTemplate(c, p.templateId);
        return x && x.origin !== "stock";
      }).length;
      if (archived && usedArchived >= maxTemplates(c)) continue;
      addRow.append(choice(`加入 ${t.name}`, ROLE_LABEL[t.role], false, () => {
        this.deployPicks.push({ templateId: t.id, count: t.role === "sword" ? 200 : 60 });
        this.showBase();
      }));
    }
    if (addRow.childNodes.length) box.append(addRow);

    const total = this.deployPicks.reduce((s, p) => s + p.count, 0);
    const cost = deployCostFor(c, total);
    const over = total > maxMice(c);
    const go = this.btn(det.open ? `出征 · ${det.stage.name}` : "尚未解锁", () => {
      if (!det.open || over || total <= 0 || c.cheese < cost) return;
      this.campaign.cheese -= cost;
      this.startStage(det.stage, this.deployFromPicks(false), false, true);
    });
    go.setAttribute("data-guide", "sortie");
    (go as HTMLButtonElement).disabled = !det.open || over || total <= 0 || c.cheese < cost;
    box.append(el("div", { class: "sortie-bar" },
      el("div", { class: "sum", text: `合计 ${total} 只 · 奶酪 ${cost}（现有 ${c.cheese}）${over ? " · 超出上限" : ""}` }),
      go,
    ));
    return box;
  }

  private reportsPanel(): HTMLElement {
    const box = el("div", { class: "panel" },
      el("h3", { text: "训练报表" }),
      this.noteFold("点开任一炉查看详情与存档", "每一炉的记录都留在这里。报表给负责人看，不是调试面板。"),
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

  private defaultPicks(): DeployPick[] {
    const trained = this.campaign.archive.find((t) => t && t.role === "sword");
    if (trained) return this.mixWith(trained, 460);
    return [
      { templateId: "stock-sword", count: 300 },
      { templateId: "stock-shield", count: 80 },
      { templateId: "stock-net", count: 50 },
      { templateId: "stock-record", count: 30 },
    ];
  }

  private mixWith(sword: Template, total: number): DeployPick[] {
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
      groups.push({ template: t, count: p.count, post: p.post ?? "auto" });
    }
    const cap = this.campaign.veterans.find((v) => v.id === this.captainPick);
    if (cap) {
      const g = groups.find((x) => x.template.id === cap.templateId) ?? groups.find((x) => x.template.role === cap.role);
      if (g) g.captain = { id: cap.id, battles: cap.battles };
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
      fields: allowedFields(this.campaign),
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
    const time = `用时 ${sim.stats.time.toFixed(0)} / ${stage.timeLimit} 秒`;
    if (stage.tutorialLoss || stage.id === "iron-hill-rematch") {
      return `${time}　正面 ${sim.stats.frontHits} / 侧后 ${sim.stats.rearHits}`;
    }
    return time;
  }

  private debugText(sim: BattleSim): string {
    const s = sim.stats;
    return `t=${s.time.toFixed(1)}  outcome=${sim.outcome}\nmice=${s.miceAlive}/${s.miceStart}  enemies=${s.enemiesAlive}\nfront=${s.frontHits}  rear=${s.rearHits}\nnets=${s.netsLanded}  poisonDeaths=${s.poisonDeaths}\nscatterCd=${sim.scatterCd.toFixed(1)} netCd=${sim.netCd.toFixed(1)}`;
  }

  private onKey(e: KeyboardEvent): void {
    if (e.key === "m" || e.key === "M") {
      this.settings.muted = !this.settings.muted;
      this.applySettings();
      return;
    }
    if (this.screen !== "battle" || !this.lastSim || !this.lastStage) return;
    if (this.lastSim.outcome !== "running") {
      if (e.key === " " || e.key === "Enter" || e.key === "Escape") this.scene?.finishFinale();
      return;
    }
    if (e.key === "1") this.useCommand("scatter", this.lastSim, this.lastStage);
    if (e.key === "2") this.useCommand("netFocus", this.lastSim, this.lastStage);
    if (e.key === "3") this.useCommand("retreat", this.lastSim, this.lastStage);
  }

  private btn(label: string, fn: () => void, kind = ""): HTMLButtonElement {
    const cls = `btn hit${kind ? " " + kind : ""}`;
    const b = el("button", { class: cls }, label) as HTMLButtonElement;
    b.addEventListener("click", () => {
      sfx.play("click");
      fn();
    });
    return b;
  }

  private refreshCurrent(): void {
    if (this.screen === "base") this.showBase();
    else if (this.screen === "title") this.showTitle();
    else if (this.screen === "battle" && this.lastSim && this.lastStage) this.renderHud(this.lastSim, this.lastStage);
    else if (this.screen === "report" && this.report) this.showReport(this.report, this.trained, this.asCfg());
    else if (this.screen === "brief") this.showBrief(0);
  }

  private showRecap(): void {
    this.recapFrom = this.screen;
    const back = () => {
      const from = this.recapFrom;
      if (from === "title") this.showTitle();
      else if (from === "base") this.showBase();
      else if (from === "brief") this.showBrief(0);
      else if (from === "battle" && this.lastSim && this.lastStage) {
        this.screen = "battle";
        this.renderHud(this.lastSim, this.lastStage);
      } else if (from === "report" && this.report) this.showReport(this.report, this.trained, this.asCfg());
      else this.showTitle();
    };
    this.render(() =>
      el("div", { class: "shade" },
        el("div", { class: "modal hit recap" },
          el("h2", { text: "怎么玩" }),
          ...RECAP_SECTIONS.flatMap((s) => [el("div", { class: "step", text: s.k }), ...s.lines.map((line) => el("p", { text: line }))]),
          el("div", { class: "row", style: "margin-top:12px" }, this.btn("关闭", back)),
        ),
      ),
    );
  }

  private moodFor(): Mood {
    return this.screen === "battle" ? "battle" : "base";
  }

  private applySettings(): void {
    saveSettings(this.settings);
    sfx.configure(this.settings.volume, this.settings.muted);
    music.setLevel(this.settings.music);
    if (this.scene) {
      this.scene.timeScale = this.settings.speed;
      this.scene.reducedFx = this.settings.reducedFx;
    }
    const b = document.getElementById("settings-btn");
    if (b) b.textContent = this.settings.muted ? "设置 · 静音" : "设置";
  }

  /** A small fixed settings drawer that survives every re-render of the UI root. */
  private mountSettings(): void {
    if (document.getElementById("settings-btn")) return;
    const btn = el("button", { id: "settings-btn", class: "settings-btn" }, "设置");
    const panel = el("div", { id: "settings-panel", class: "settings-panel hidden" });
    const build = () => {
      clear(panel);
      const s = this.settings;
      const vol = el("input", { type: "range", min: "0", max: "100", value: String(Math.round(s.volume * 100)) }) as HTMLInputElement;
      vol.addEventListener("input", () => { s.volume = Number(vol.value) / 100; this.applySettings(); });
      vol.addEventListener("change", () => sfx.play("click"));
      const mus = el("input", { type: "range", min: "0", max: "100", value: String(Math.round(s.music * 100)) }) as HTMLInputElement;
      mus.addEventListener("input", () => { s.music = Number(mus.value) / 100; this.applySettings(); });
      const mute = el("input", { type: "checkbox" }) as HTMLInputElement;
      mute.checked = s.muted;
      mute.addEventListener("change", () => { s.muted = mute.checked; this.applySettings(); });
      const fx = el("input", { type: "checkbox" }) as HTMLInputElement;
      fx.checked = s.reducedFx;
      fx.addEventListener("change", () => { s.reducedFx = fx.checked; this.applySettings(); });
      const speed = el("div", { class: "seg" });
      for (const v of [1, 2] as const) {
        const b = el("button", { class: s.speed === v ? "on" : "" }, `${v}×`);
        b.addEventListener("click", () => { s.speed = v; this.applySettings(); build(); });
        speed.append(b);
      }
      const hints = el("input", { type: "checkbox" }) as HTMLInputElement;
      hints.checked = s.hints;
      hints.addEventListener("change", () => { s.hints = hints.checked; this.applySettings(); this.refreshCurrent(); });
      const recap = el("button", { class: "btn ghost small" }, "重看开场说明");
      recap.addEventListener("click", () => {
        panel.classList.add("hidden");
        this.showRecap();
      });
      panel.append(
        el("b", { text: "设置" }),
        el("label", {}, el("span", { text: "音量" }), vol),
        el("label", {}, el("span", { text: "音乐" }), mus),
        el("label", {}, mute, el("span", { text: "静音（快捷键 M）" })),
        el("label", {}, el("span", { text: "战斗速度" }), speed),
        el("label", {}, fx, el("span", { text: "减少特效（不震屏、少粒子、不飘字）" })),
        el("label", {}, hints, el("span", { text: "流程提示（战场教学、工坊下一步）" })),
        recap,
        el("div", { class: "row", style: "gap:8px;flex-wrap:wrap" },
          this.btn("导出存档", () => this.exportSave(), "ghost small"),
          this.btn("导入存档", () => this.importSave(), "ghost small"),
        ),
        el("p", { class: "meta", text: "音效全部由浏览器现场合成。设置只存在这台浏览器里。关掉流程提示后，战场上随战况出现的短句还在。" }),
      );
    };
    build();
    btn.addEventListener("click", () => {
      sfx.unlock();
      panel.classList.toggle("hidden");
      build();
    });
    document.body.append(btn, panel);
  }

  private render(fn: () => HTMLElement): void {
    document.body.dataset.screen = this.screen;
    music.setMood(this.moodFor());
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
