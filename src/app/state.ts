import type { StageRecord } from "./challenges";
import { SYNERGIES } from "../sim/affixes";
import { ELITE_IDS, MAX_TIDE } from "../sim/tide";
import { MAX_FALLEN, MAX_VETERANS, type Veteran } from "../sim/veterans";
import type { ReportCard } from "../sim/report";
import type { EnemyKind, MouseRole, SampleKind, SampleStack, Template, TemplateOrigin } from "../sim/types";
import { absorb } from "../sim/samples";
import { allStock, cloneTemplate } from "../sim/templates";
import { normalizeTraits, normalizeWeights } from "../sim/traits";
import { unlockedIds, nodeOf } from "../sim/campaign";
import { refreshMutations } from "../sim/affixes";
import { archiveSize, stackCap, type BestiaryEntry, type Branch, type FacilityId } from "./lab";

export const ARCHIVE_SIZE = 6;
export const MAX_DEPLOY_TEMPLATES = 3;
export const MAX_MICE = 500;

export interface Campaign {
  cheese: number;
  biomass: number;
  library: SampleStack[];
  archive: (Template | null)[];
  reports: ReportCard[];
  lastReport: ReportCard | null;
  lastTemplates: Template[];
  flags: {
    firstBattleDone: boolean;
    firstTrainDone: boolean;
    rematchDone: boolean;
  };
  /** Tip ids the player has dismissed or already passed. Missing on old saves. */
  guideSeen: string[];
  serial: number;
  unlocked: string[];
  /** Stage ids won at least once. */
  cleared: string[];
  /** Stage ids fought at least once. */
  played: string[];
  /** Stage ids whose first-clear reward was paid. */
  rewarded: string[];
  /** Facility levels (1..3). */
  lab: Record<FacilityId, number>;
  /** Direction picked when a branching facility went to level 2 (v5). */
  branch: Partial<Record<FacilityId, Branch>>;
  /** Battles fought per stage (v5) — loot from a node shrinks with every repeat. */
  runs: Record<string, number>;
  bestiary: Record<string, BestiaryEntry>;
  sorties: number;
  /** Named mice picked from real battle records (v6), and the ones that fell. */
  veterans: Veteran[];
  fallen: Veteran[];
  /** Highest tide cleared per stage (v7; 1 = cleared as designed). */
  tides: Record<string, number>;
  /** Elite affixes met: how many showed up, how many went down, where first seen (v7). */
  eliteBook: Record<string, { seen: number; killed: number; first: string }>;
  /** Affix combos seen firing in a real battle (v8): where first, and total times fired. */
  combos: Record<string, { first: string; fired: number }>;
  /** Per stage@tide bests from real wins (v9), and challenge completions (id → when/where). */
  records: Record<string, StageRecord>;
  challenges: Record<string, string>;
}

export const SAVE_KEY = "mouse-hero-save";
export const SAVE_VERSION = 9;

export function newCampaign(): Campaign {
  return {
    cheese: 96,
    biomass: 0,
    library: [],
    archive: Array.from({ length: ARCHIVE_SIZE }, () => null),
    reports: [],
    lastReport: null,
    lastTemplates: [],
    flags: {
      firstBattleDone: false,
      firstTrainDone: false,
      rematchDone: false,
    },
    guideSeen: [],
    serial: 12,
    unlocked: ["iron-hill"],
    cleared: [],
    played: [],
    rewarded: [],
    lab: { furnace: 1, cold: 1, archive: 1, workshop: 1, field: 1 },
    branch: {},
    runs: {},
    veterans: [],
    fallen: [],
    tides: {},
    eliteBook: {},
    combos: {},
    records: {},
    challenges: {},
    bestiary: {},
    sorties: 0,
  };
}

/** Recompute unlocked stages from what was actually cleared. */
export function refreshUnlocks(c: Campaign): void {
  const cleared = new Set(c.cleared);
  const played = new Set(c.played);
  if (c.flags.firstBattleDone) played.add("iron-hill");
  if (c.flags.rematchDone) cleared.add("iron-hill-rematch");
  const ids = unlockedIds(cleared, played);
  // The rematch waits for the first training, as in the tutorial.
  c.unlocked = ids.filter((id) => id !== "iron-hill-rematch" || c.flags.firstTrainDone || c.flags.rematchDone);
}

/** Record the outcome of a stage; returns the first-clear reward if newly earned. */
export function recordResult(c: Campaign, stageId: string, victory: boolean): { cheese: number; biomass: number; note: string } | null {
  if (!c.played.includes(stageId)) c.played.push(stageId);
  let reward: { cheese: number; biomass: number; note: string } | null = null;
  if (victory) {
    if (!c.cleared.includes(stageId)) c.cleared.push(stageId);
    c.tides[stageId] = Math.max(c.tides[stageId] ?? 0, 1);
    const node = nodeOf(stageId);
    if (node && !c.rewarded.includes(stageId) && (node.reward.cheese > 0 || node.reward.biomass > 0)) {
      c.rewarded.push(stageId);
      c.cheese += node.reward.cheese;
      c.biomass += node.reward.biomass;
      reward = node.reward;
    }
  }
  refreshUnlocks(c);
  return reward;
}

// ------------------------------------------------------------- save / load

export const SAVE_BAK_KEY = "mouse-hero-save.bak";

export type LoadResult =
  | { kind: "empty" }
  | { kind: "ok"; campaign: Campaign; from: number; repaired: number }
  | { kind: "corrupt"; reason: string; backedUp: boolean }
  | { kind: "future"; v: number; backedUp: boolean };

/** While a broken or newer save sits in storage, autosave must not overwrite it. */
let writeLock = false;
export function saveLocked(): boolean {
  return writeLock;
}
export function unlockSave(): void {
  writeLock = false;
}

export function saveCampaign(c: Campaign): boolean {
  if (writeLock) return false;
  try {
    localStorage.setItem(SAVE_KEY, serializeCampaign(c));
    return true;
  } catch {
    return false;
  }
}

export function serializeCampaign(c: Campaign): string {
  const slim: Campaign = { ...c, lastTemplates: c.lastTemplates.slice(0, 24), reports: c.reports.slice(-16) };
  return JSON.stringify({ v: SAVE_VERSION, at: Date.now(), c: slim });
}

export function hasSave(): boolean {
  try {
    return !!localStorage.getItem(SAVE_KEY);
  } catch {
    return false;
  }
}

export function clearSave(): void {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch {
    /* ignore */
  }
  writeLock = false;
}

function backup(raw: string): boolean {
  try {
    localStorage.setItem(SAVE_BAK_KEY, raw);
    return true;
  } catch {
    return false;
  }
}

export function readBackup(): string | null {
  try {
    return localStorage.getItem(SAVE_BAK_KEY);
  } catch {
    return null;
  }
}

/** Raw stored string, for export even when it does not parse. */
export function rawSave(): string | null {
  try {
    return localStorage.getItem(SAVE_KEY);
  } catch {
    return null;
  }
}

/** Parse a stored or imported string. Never throws. */
export function parseSave(raw: string): LoadResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { kind: "corrupt", reason: "不是有效的存档文本", backedUp: false };
  }
  if (!isObj(parsed)) return { kind: "corrupt", reason: "存档结构缺失", backedUp: false };
  const v = typeof parsed.v === "number" && Number.isFinite(parsed.v) ? Math.floor(parsed.v) : 1;
  if (v > SAVE_VERSION) return { kind: "future", v, backedUp: false };
  const body = isObj(parsed.c) ? parsed.c : "cheese" in parsed ? parsed : null;
  if (!body) return { kind: "corrupt", reason: "存档里没有计划数据", backedUp: false };
  try {
    const counter = { n: 0 };
    const stepped = migrateSteps(body, v);
    const campaign = sanitize(stepped, counter);
    return { kind: "ok", campaign, from: v, repaired: counter.n };
  } catch (e) {
    return { kind: "corrupt", reason: e instanceof Error ? e.message : String(e), backedUp: false };
  }
}

/**
 * Load from storage. A broken or newer save is copied to the backup key and
 * autosave is locked so the original is never silently replaced.
 */
export function loadSave(): LoadResult {
  const raw = rawSave();
  if (!raw) return { kind: "empty" };
  const r = parseSave(raw);
  if (r.kind === "corrupt" || r.kind === "future") {
    writeLock = true;
    return { ...r, backedUp: backup(raw) };
  }
  return r;
}

export function loadCampaign(): Campaign | null {
  const r = loadSave();
  return r.kind === "ok" ? r.campaign : null;
}

/** Kept for scripts and old callers: full migration of a bare campaign object. */
export function migrate(src: Partial<Campaign>): Campaign {
  return sanitize(migrateSteps(src as Record<string, unknown>, 1), { n: 0 });
}

type Raw = Record<string, unknown>;

function isObj(x: unknown): x is Raw {
  return typeof x === "object" && x !== null && !Array.isArray(x);
}

/**
 * Stepwise structure changes, one function per version bump. Each step only
 * renames/adds fields; value checking happens once in sanitize().
 */
const STEPS: Record<number, (c: Raw) => Raw> = {
  // v1 -> v2: facilities and bestiary arrived.
  1: (c) => ({ ...c, lab: isObj(c.lab) ? c.lab : {}, bestiary: isObj(c.bestiary) ? c.bestiary : {} }),
  // v2 -> v3: played / rewarded tracking and sortie count.
  2: (c) => ({ ...c, played: Array.isArray(c.played) ? c.played : [], rewarded: Array.isArray(c.rewarded) ? c.rewarded : [], sorties: c.sorties ?? 0 }),
  // v3 -> v4: guide tips. Seeded from progress so veterans skip the first-loop tips.
  3: (c) => ({ ...c, guideSeen: Array.isArray(c.guideSeen) ? c.guideSeen : [] }),
  // v4 -> v5: facility branches and per-stage run counts. Existing level-2+ facilities
  // keep exactly what they had (the "a" direction is the old linear path); every stage
  // already fought counts as one run.
  4: (c) => {
    const lab = isObj(c.lab) ? c.lab : {};
    const branch: Raw = {};
    for (const f of ["furnace", "cold", "workshop"]) if (Number(lab[f]) >= 2) branch[f] = "a";
    const runs: Raw = {};
    if (Array.isArray(c.played)) for (const id of c.played) if (typeof id === "string") runs[id] = 1;
    return { ...c, branch, runs };
  },
  // v5 -> v6: veterans. Nobody has a record yet, so both lists start empty.
  5: (c) => ({ ...c, veterans: Array.isArray(c.veterans) ? c.veterans : [], fallen: Array.isArray(c.fallen) ? c.fallen : [] }),
  // v6 -> v7: tide tiers and the elite book. Every cleared stage counts as tide 1.
  6: (c) => {
    const tides: Raw = {};
    if (Array.isArray(c.cleared)) for (const id of c.cleared) if (typeof id === "string") tides[id] = 1;
    return { ...c, tides, eliteBook: {} };
  },
  // v7 -> v8: combo discoveries; nobody has seen one counted yet.
  7: (c) => ({ ...c, combos: isObj(c.combos) ? c.combos : {} }),
  // v8 -> v9: records and challenge wall start empty (no per-battle history was kept before).
  8: (c) => ({ ...c, records: isObj(c.records) ? c.records : {}, challenges: isObj(c.challenges) ? c.challenges : {} }),
};

function migrateSteps(src: Raw, from: number): Raw {
  let c: Raw = { ...src };
  for (let v = Math.max(1, from); v < SAVE_VERSION; v++) {
    const step = STEPS[v];
    if (step) c = step(c);
  }
  return c;
}

const ROLES: MouseRole[] = ["sword", "shield", "net", "record"];
const ENEMIES: EnemyKind[] = ["beetle", "slime", "frog", "wagon", "bomber", "ant", "crab", "tower", "queen"];
const SAMPLE_KINDS: SampleKind[] = ["live", "combat", "failure", "record"];
const ORIGINS: TemplateOrigin[] = ["stock", "trained", "mutant", "fodder"];
const FAC: FacilityId[] = ["furnace", "cold", "archive", "workshop", "field"];

function fixVets(x: unknown, alive: boolean, k: { n: number }): Veteran[] {
  if (x === undefined) return [];
  if (!Array.isArray(x)) { k.n++; return []; }
  const out: Veteran[] = [];
  for (const r of x) {
    if (!isObj(r) || typeof r.id !== "string" || typeof r.title !== "string") { k.n++; continue; }
    const role = ["sword", "shield", "net", "record"].includes(r.role as string) ? (r.role as Veteran["role"]) : "sword";
    out.push({
      id: r.id, title: r.title.slice(0, 24), role,
      templateId: typeof r.templateId === "string" ? r.templateId : "stock-" + role,
      templateName: typeof r.templateName === "string" ? r.templateName : "",
      origin: typeof r.origin === "string" ? r.origin : "",
      battles: Math.round(num(r.battles, 1, 1, 1e4, k)),
      kills: Math.round(num(r.kills, 0, 0, 1e6, k)), cracks: Math.round(num(r.cracks, 0, 0, 1e6, k)),
      caps: Math.round(num(r.caps, 0, 0, 1e6, k)), rear: Math.round(num(r.rear, 0, 0, 1e7, k)),
      dealt: Math.round(num(r.dealt, 0, 0, 1e9, k)), taken: Math.round(num(r.taken, 0, 0, 1e9, k)),
      log: Array.isArray(r.log) ? r.log.filter((l): l is string => typeof l === "string").slice(0, 6) : [],
      alive,
      fell: typeof r.fell === "string" ? r.fell : undefined,
    });
  }
  return out.slice(0, alive ? MAX_VETERANS : MAX_FALLEN);
}

function num(x: unknown, def: number, min: number, max: number, k: { n: number }): number {
  if (x === undefined) return def;
  const v = typeof x === "number" ? x : typeof x === "string" && x.trim() !== "" ? Number(x) : NaN;
  if (!Number.isFinite(v)) {
    k.n++;
    return def;
  }
  const out = Math.max(min, Math.min(max, v));
  if (out !== v) k.n++;
  return out;
}

function strList(x: unknown, k: { n: number }): string[] {
  if (x === undefined) return [];
  if (!Array.isArray(x)) {
    k.n++;
    return [];
  }
  const out = x.filter((s): s is string => typeof s === "string");
  if (out.length !== x.length) k.n++;
  return [...new Set(out)];
}

function numRecord<T extends object>(x: unknown, base: T, k: { n: number }): T {
  const out = { ...base } as Record<string, number>;
  if (!isObj(x)) return out as T;
  for (const key of Object.keys(out)) {
    if (key in x) out[key] = num(x[key], out[key]!, -1e6, 1e6, k);
  }
  return out as T;
}

function fixTemplate(t: unknown, k: { n: number }): Template | null {
  if (!isObj(t) || typeof t.id !== "string" || !t.id) {
    if (t !== null) k.n++;
    return null;
  }
  const role = ROLES.includes(t.role as MouseRole) ? (t.role as MouseRole) : "sword";
  if (role !== t.role) k.n++;
  const origin = ORIGINS.includes(t.origin as TemplateOrigin) ? (t.origin as TemplateOrigin) : "trained";
  const tpl = { ...t } as unknown as Template;
  return {
    ...tpl,
    name: typeof t.name === "string" && t.name ? t.name : t.id,
    role,
    origin,
    generation: Math.round(num(t.generation, 1, 0, 999, k)),
    adapt: numRecord(t.adapt, normalizeTraits(undefined), k),
    weights: normalizeWeights(numRecord(t.weights, normalizeWeights(undefined), k)),
    mutations: refreshMutations(Array.isArray(t.mutations) ? t.mutations.filter(isObj) as unknown as Template["mutations"] : []),
    lineage: strList(t.lineage, k),
    trainedOn: strList(t.trainedOn, k).filter((e): e is EnemyKind => ENEMIES.includes(e as EnemyKind)),
    fresh: t.fresh === undefined ? undefined : strList(t.fresh, k),
  };
}

function fixStack(s: unknown, k: { n: number }): SampleStack | null {
  if (!isObj(s) || !ENEMIES.includes(s.enemy as EnemyKind) || !SAMPLE_KINDS.includes(s.kind as SampleKind)) {
    k.n++;
    return null;
  }
  const count = Math.round(num(s.count, 0, 0, 1e6, k));
  if (count <= 0) return null;
  return {
    ...(s as unknown as SampleStack),
    id: typeof s.id === "string" ? s.id : `${s.enemy}-${s.kind}`,
    label: typeof s.label === "string" ? s.label : String(s.enemy),
    count,
    quality: num(s.quality, 0.5, 0, 1, k),
    traits: numRecord(s.traits, normalizeTraits(undefined), k),
  };
}

function fixBestiary(x: unknown, k: { n: number }): Record<string, BestiaryEntry> {
  const out: Record<string, BestiaryEntry> = {};
  if (!isObj(x)) return out;
  for (const [key, e] of Object.entries(x)) {
    if (!ENEMIES.includes(key as EnemyKind) || !isObj(e)) {
      k.n++;
      continue;
    }
    out[key] = {
      seen: Math.round(num(e.seen, 0, 0, 1e9, k)),
      killed: Math.round(num(e.killed, 0, 0, 1e9, k)),
      captured: Math.round(num(e.captured, 0, 0, 1e9, k)),
      rareSeen: Math.round(num(e.rareSeen, 0, 0, 1e9, k)),
      rareCaptured: Math.round(num(e.rareCaptured, 0, 0, 1e9, k)),
      firstStage: typeof e.firstStage === "string" ? e.firstStage : undefined,
      firstCaptureStage: typeof e.firstCaptureStage === "string" ? e.firstCaptureStage : undefined,
    };
  }
  return out;
}

function isReport(r: unknown): r is ReportCard {
  return isObj(r) && typeof r.batchId === "string" && isObj(r.best) && Array.isArray(r.mutants);
}

/** Type- and range-check every field. Bad pieces fall back to defaults; counts how many were fixed. */
function sanitize(src: Raw, k: { n: number }): Campaign {
  const base = newCampaign();
  const flagsIn = isObj(src.flags) ? src.flags : {};
  const c: Campaign = {
    ...base,
    cheese: Math.round(num(src.cheese, base.cheese, 0, 1e7, k)),
    biomass: Math.round(num(src.biomass, base.biomass, 0, 1e7, k)),
    serial: Math.round(num(src.serial, base.serial, 0, 1e9, k)),
    sorties: Math.round(num(src.sorties, 0, 0, 1e9, k)),
    flags: {
      firstBattleDone: flagsIn.firstBattleDone === true,
      firstTrainDone: flagsIn.firstTrainDone === true,
      rematchDone: flagsIn.rematchDone === true,
    },
    library: Array.isArray(src.library) ? src.library.map((s) => fixStack(s, k)).filter((s): s is SampleStack => !!s) : [],
    lastTemplates: Array.isArray(src.lastTemplates) ? src.lastTemplates.map((t) => fixTemplate(t, k)).filter((t): t is Template => !!t) : [],
    reports: Array.isArray(src.reports) ? src.reports.filter(isReport) : [],
    lastReport: isReport(src.lastReport) ? src.lastReport : null,
    guideSeen: strList(src.guideSeen, k),
    cleared: strList(src.cleared, k),
    played: strList(src.played, k),
    rewarded: strList(src.rewarded, k),
    unlocked: [],
    bestiary: fixBestiary(src.bestiary, k),
    lab: { ...base.lab },
    branch: {},
    runs: {},
    tides: {},
    eliteBook: {},
    combos: {},
    records: {},
    challenges: {},
    veterans: fixVets(src.veterans, true, k),
    fallen: fixVets(src.fallen, false, k),
    archive: [],
  };
  if (src.library !== undefined && !Array.isArray(src.library)) k.n++;
  const labIn = isObj(src.lab) ? src.lab : {};
  for (const f of FAC) c.lab[f] = Math.round(num(labIn[f], 1, 1, 3, k));
  const brIn = isObj(src.branch) ? src.branch : {};
  for (const f of ["furnace", "cold", "workshop"] as FacilityId[]) {
    if (c.lab[f] < 2) continue;
    const b = brIn[f];
    if (b !== "a" && b !== "b" && b !== undefined) k.n++;
    c.branch[f] = b === "b" ? "b" : "a";
  }
  const runsIn = isObj(src.runs) ? src.runs : {};
  for (const [id, n] of Object.entries(runsIn)) c.runs[id] = Math.round(num(n, 0, 0, 1e6, k));
  const arch = Array.isArray(src.archive) ? src.archive.map((t) => fixTemplate(t, k)) : [];
  const size = Math.max(archiveSize(c), arch.length);
  c.archive = Array.from({ length: size }, (_, i) => arch[i] ?? null);
  const tidesIn = isObj(src.tides) ? src.tides : {};
  if (src.tides !== undefined && !isObj(src.tides)) k.n++;
  for (const [id, n] of Object.entries(tidesIn)) c.tides[id] = Math.round(num(n, 1, 1, MAX_TIDE, k));
  const bookIn = isObj(src.eliteBook) ? src.eliteBook : {};
  for (const [id, r] of Object.entries(bookIn)) {
    if (!(ELITE_IDS as string[]).includes(id) || !isObj(r)) { k.n++; continue; }
    c.eliteBook[id] = { seen: Math.round(num(r.seen, 0, 0, 1e7, k)), killed: Math.round(num(r.killed, 0, 0, 1e7, k)), first: typeof r.first === "string" ? r.first : "" };
  }
  const combIn = isObj(src.combos) ? src.combos : {};
  for (const [id, r] of Object.entries(combIn)) {
    if (!SYNERGIES.some((x) => x.id === id) || !isObj(r)) { k.n++; continue; }
    c.combos[id] = { first: typeof r.first === "string" ? r.first : "", fired: Math.round(num(r.fired, 0, 0, 1e9, k)) };
  }
  const recIn = isObj(src.records) ? src.records : {};
  for (const [key, r] of Object.entries(recIn)) {
    if (!isObj(r)) { k.n++; continue; }
    c.records[key] = { wins: Math.round(num(r.wins, 0, 0, 1e7, k)), bestAlive: Math.round(num(r.bestAlive, 0, 0, 1000, k)), fastest: Math.round(num(r.fastest, 0, 0, 1e5, k)), flawless: Math.round(num(r.flawless, 0, 0, 1e7, k)) };
  }
  const chIn = isObj(src.challenges) ? src.challenges : {};
  for (const [id, v] of Object.entries(chIn)) if (typeof v === "string") c.challenges[id] = v.slice(0, 80); else k.n++;
  if (c.flags.rematchDone && !c.cleared.includes("iron-hill-rematch")) c.cleared.push("iron-hill-rematch");
  for (const id of c.cleared) if (!c.tides[id]) c.tides[id] = 1;
  if (c.flags.firstBattleDone && !c.played.includes("iron-hill")) c.played.push("iron-hill");
  c.guideSeen = seedGuideSeen(c);
  refreshUnlocks(c);
  return c;
}

/** Fill guideSeen for a migrated save. Veterans are not pulled back into the first-loop tips. */
function seedGuideSeen(c: Campaign): string[] {
  const seen = new Set(c.guideSeen ?? []);
  const early = [
    "battle-watch", "battle-front", "battle-retreat", "debrief-first",
    "base-furnace", "report-save", "after-save", "battle-rematch",
    "map-branches", "workshop-deploy", "autosave", "settings-speed",
    "lab-intro", "bestiary-intro", "fusion-intro", "cmd-net",
    "stage-capture", "stage-convoy",
  ];
  if (c.flags.rematchDone) {
    for (const id of early) seen.add(id);
  } else {
    if (c.flags.firstBattleDone) {
      for (const id of ["battle-watch", "battle-front", "battle-retreat", "debrief-first", "autosave", "settings-speed"]) seen.add(id);
    }
    if (c.flags.firstTrainDone) {
      for (const id of ["base-furnace", "report-save", "after-save"]) seen.add(id);
    }
  }
  return [...seen];
}

export function stockById(id: string): Template | undefined {
  return allStock().find((t) => t.id === id);
}

export function findTemplate(c: Campaign, id: string): Template | undefined {
  const a = c.archive.find((t) => t && t.id === id);
  if (a) return a;
  return stockById(id);
}

export function saveToSlot(c: Campaign, slot: number, template: Template): Campaign {
  const archive = c.archive.slice();
  archive[slot] = cloneTemplate(template, { id: template.id, name: template.name });
  return { ...c, archive };
}

export function addSamples(c: Campaign, stacks: SampleStack[]): Campaign {
  return addSamplesCapped(c, stacks).campaign;
}

/** Merge new samples; each stack is capped by the cold store, the overflow is discarded. */
export function addSamplesCapped(c: Campaign, stacks: SampleStack[]): { campaign: Campaign; dropped: number } {
  const cap = stackCap(c);
  let dropped = 0;
  const library = absorb(c.library, stacks).map((s) => {
    if (s.rare || s.count <= cap) return s;
    dropped += s.count - cap;
    return { ...s, count: cap };
  });
  return { campaign: { ...c, library }, dropped };
}

export function deployCost(total: number): number {
  return Math.max(0, Math.ceil(total / 10));
}

/** Loot share by how many times this stage was fought before: 100% / 70% / 50% / then 30%. */
export function lootShare(c: Campaign, stageId: string): number {
  const n = c.runs[stageId] ?? 0;
  return [1, 0.7, 0.5][n] ?? 0.3;
}

/**
 * Bank a battle's loot with the repeat discount, and count the run.
 * Returns what was actually paid and the share used.
 */
export function bankLoot(c: Campaign, stageId: string, cheese: number, biomass: number): { cheese: number; biomass: number; share: number } {
  const share = lootShare(c, stageId);
  const paid = { cheese: Math.round(cheese * share), biomass: Math.round(biomass * share), share };
  c.cheese += paid.cheese;
  c.biomass += paid.biomass;
  c.runs[stageId] = (c.runs[stageId] ?? 0) + 1;
  return paid;
}

export function openStages(c: Campaign): void {
  refreshUnlocks(c);
}

export const DEFAULT_MIX = [
  { role: "sword" as const, ratio: 0.65 },
  { role: "shield" as const, ratio: 0.18 },
  { role: "net" as const, ratio: 0.1 },
  { role: "record" as const, ratio: 0.07 },
];
