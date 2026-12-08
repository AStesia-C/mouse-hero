/** Shared types for the headless simulation. */

export type MouseRole = "sword" | "shield" | "net" | "record";
export type EnemyKind = "beetle" | "slime" | "frog" | "wagon" | "bomber" | "ant" | "crab" | "tower" | "queen";
export type StageMode = "encounter" | "capture" | "convoy" | "siege" | "boss";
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
  "blast",
  "large",
  "swarm",
  "structure",
] as const;

export type TraitKey = (typeof TRAIT_KEYS)[number];

export interface TraitVec {
  armor: number;
  speed: number;
  soft: number;
  toxic: number;
  mobile: number;
  weakspot: number;
  blast: number;
  large: number;
  swarm: number;
  structure: number;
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
  /** Hit-and-run: back off after a bite (bombers, big sweepers). */
  kite: number;
  /** Take an even ring slot around large targets instead of piling at the face. */
  surround: number;
  /** Close ranks into a tight block against swarms. */
  phalanx: number;
  /** Peel a stream off toward structures. */
  siege: number;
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
  /** Named ancestors, nearest first (stock names excluded). */
  lineage?: string[];
  /** Names of the two parents when this came out of the fusion vat. */
  fusedFrom?: [string, string];
  /** Affix ids gained in this generation (vs inherited). */
  fresh?: string[];
  /** Enemy kinds this template was actually trained against (furnace samples). */
  trainedOn?: EnemyKind[];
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
  /** Captured rare variant: a catalyst sample. */
  rare?: boolean;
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
  terrain?: TerrainPatch[];
  /** Ground color grade for the view. */
  palette?: "earth" | "moss" | "dusk" | "spore" | "nest";
}

export interface WaveEnemy {
  kind: EnemyKind;
  count: number;
  x?: number;
  y?: number;
  /** Spread around the spawn cluster. */
  spread?: number;
  /** Chance (0..1) that each unit is a rare variant. */
  rare?: number;
}

export type TerrainKind = "rock" | "water" | "high" | "bramble";

export interface TerrainPatch {
  kind: TerrainKind;
  /** Circle if r is set, otherwise rect (x,y top-left, w,h). */
  x: number;
  y: number;
  r?: number;
  w?: number;
  h?: number;
}

export interface BattleStats {
  /** Second the reserve joined, and why (lost / near / time); -1 if there was none. */
  reserveAt: number;
  reserveWhy: string;
  /** Elite affix → [spawned, removed]; rockfall count / mice hit; venom clouds; ants split out; hp regenerated. */
  elites: Record<string, [number, number]>;
  /** Synergy id → times its combined effect actually fired. */
  syn: Record<string, number>;
  rockfalls: number;
  rockHits: number;
  venomClouds: number;
  splitAnts: number;
  regenHp: number;
  /** Bites by the captain's group that landed near a living captain (the +10%). */
  captainAssists: number;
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
  blastDeaths: number;
  sweepDeaths: number;
  swarmDeaths: number;
  structuresDestroyed: number;
  structuresTotal: number;
  rareSeen: number;
  rareCaptured: number;
  rockBites: number;
  pauses: number;
  lastMarks: number;
  /** Affix fact counters keyed by affix id (only what really happened). */
  aff: Record<string, number>;
  bossKilled: boolean;
  /** Per enemy kind: [killed, captured]. */
  byKind: Record<string, [number, number]>;
  /** Kinds of rare variants captured (one entry per capture). */
  rareKinds: EnemyKind[];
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
    | "quote"
    | "blast"
    | "sweep"
    | "stomp"
    | "summon"
    | "spore"
    | "structure"
    | "rare"
    | "think"
    | "nibble"
    | "dodge"
    | "scream"
    | "pop"
    | "rock"
    | "rockWarn";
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
  bomber: "爆囊虫",
  ant: "工蚁群",
  crab: "巨钳蟹",
  tower: "孢子哨塔",
  queen: "铁壳母后",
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
  blast: "爆炸",
  large: "大型",
  swarm: "群居",
  structure: "结构目标",
};

export const MODE_LABEL: Record<StageMode, string> = {
  encounter: "遭遇战",
  capture: "捕获战",
  convoy: "收车战",
  siege: "攻城战",
  boss: "首领战",
};
