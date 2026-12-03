/** Shared types for the headless simulation. */

export type MouseRole = "sword" | "shield" | "net" | "record";
export type EnemyKind = "beetle" | "slime" | "frog" | "wagon";
export type StageMode = "encounter" | "capture" | "convoy";
export type TrainGoal = "specialize" | "generalize" | "capture";
export type SampleKind = "live" | "combat" | "failure" | "record";
export type TemplateOrigin = "stock" | "trained" | "mutant" | "fodder";
export type BattleOutcome = "running" | "victory" | "defeat" | "retreated" | "timeout";
export type DisposeAction = "destroy" | "compress" | "archive" | "fodder";

export const TRAIT_KEYS = [
  "armor",
  "speed",
  "soft",
  "toxic",
  "mobile",
  "weakspot",
] as const;

export type TraitKey = (typeof TRAIT_KEYS)[number];

export interface TraitVec {
  armor: number;
  speed: number;
  soft: number;
  toxic: number;
  mobile: number;
  weakspot: number;
}

export interface BoidWeights {
  /** Avoid overlapping nearby mice. */
  separation: number;
  /** Match nearby heading. */
  alignment: number;
  /** Stay with the local flock. */
  cohesion: number;
  /** Move toward the chosen target. */
  seek: number;
  /** Steer away from poison and danger zones. */
  danger: number;
  /** Approach from the sides / rear instead of the front. */
  flank: number;
  /** Lead a moving target (predict intercept). */
  intercept: number;
  /** Prefer exposed weak points when choosing approach. */
  weakspot: number;
  /** Prefer weakening / dragging over finishing blows. */
  capture: number;
  /** Front-line bias: +1 shield forward, -1 record back. */
  frontline: number;
  /** Spread out early when a toxic cloud is ahead. */
  preSpread: number;
}

export interface Mutation {
  id: string;
  name: string;
  kind: "positive" | "weird" | "negative";
  /** Short player-facing description with a strategic hint. */
  blurb: string;
  /** Risk note shown on reports. */
  risk?: string;
}

export interface Template {
  id: string;
  name: string;
  role: MouseRole;
  generation: number;
  parentId?: string;
  adapt: TraitVec;
  weights: BoidWeights;
  mutations: Mutation[];
  origin: TemplateOrigin;
  batchId?: string;
  candidateIndex?: number;
  notes?: string;
  /** Validation scores cached after training. */
  scores?: TemplateScores;
}

export interface TemplateScores {
  specialist: number;
  generalist: number;
  capture: number;
  casualties: number;
  crackTime: number;
  notes: string[];
}

export interface SampleStack {
  id: string;
  enemy: EnemyKind;
  kind: SampleKind;
  count: number;
  quality: number;
  traits: TraitVec;
  label: string;
  sourceStage?: string;
}

export interface DeploySlot {
  templateId: string;
  count: number;
}

export type CommandKind = "scatter" | "netFocus" | "retreat";

export interface BattleCommand {
  kind: CommandKind;
  /** World point for net focus; unused otherwise. */
  x?: number;
  y?: number;
}

export interface StageDef {
  id: string;
  name: string;
  mode: StageMode;
  blurb: string;
  objective: string;
  width: number;
  height: number;
  /** Seed for deterministic layout. */
  seed: number;
  enemies: WaveEnemy[];
  /** Suggested deploy size. */
  suggestedTotal: number;
  winKillRatio?: number;
  captureGoal?: number;
  wagonEscape?: number;
  /** Seconds before timeout. */
  timeLimit: number;
  /** Tutorial first loss is framed as data collection. */
  tutorialLoss?: boolean;
}

export interface WaveEnemy {
  kind: EnemyKind;
  count: number;
  x?: number;
  y?: number;
  /** Spread around the spawn cluster. */
  spread?: number;
}

export interface BattleStats {
  miceStart: number;
  miceAlive: number;
  enemiesStart: number;
  enemiesAlive: number;
  enemiesKilled: number;
  captured: number;
  escaped: number;
  samplesCombat: number;
  samplesFailure: number;
  samplesLive: number;
  samplesRecord: number;
  cheeseLoot: number;
  biomassLoot: number;
  frontHits: number;
  rearHits: number;
  poisonDeaths: number;
  netsLanded: number;
  time: number;
}

export interface BattleEvent {
  t: number;
  kind:
    | "alert"
    | "shellCrack"
    | "capture"
    | "poison"
    | "wipe"
    | "objective"
    | "quote";
  text: string;
  x?: number;
  y?: number;
}

export const ROLE_LABEL: Record<MouseRole, string> = {
  sword: "剑鼠",
  shield: "盾鼠",
  net: "网鼠",
  record: "记录鼠",
};

export const ENEMY_LABEL: Record<EnemyKind, string> = {
  beetle: "铁壳虫",
  slime: "高速软泥",
  frog: "毒蛙",
  wagon: "运输车队",
};

export const GOAL_LABEL: Record<TrainGoal, string> = {
  specialize: "专精击杀",
  generalize: "稳定泛化",
  capture: "捕获辅助",
};

export const SAMPLE_LABEL: Record<SampleKind, string> = {
  live: "活体捕获",
  combat: "战斗样本",
  failure: "失败记录",
  record: "观察记录",
};

export const TRAIT_LABEL: Record<TraitKey, string> = {
  armor: "甲壳",
  speed: "高速",
  soft: "柔体",
  toxic: "毒性",
  mobile: "移动目标",
  weakspot: "弱点暴露",
};

export const MODE_LABEL: Record<StageMode, string> = {
  encounter: "遭遇战",
  capture: "捕获战",
  convoy: "收车战",
};
