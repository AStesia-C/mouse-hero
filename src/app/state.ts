import type { ReportCard } from "../sim/report";
import type { SampleStack, Template } from "../sim/types";
import { absorb } from "../sim/samples";
import { allStock, cloneTemplate } from "../sim/templates";
import { normalizeTraits, normalizeWeights } from "../sim/traits";
import { unlockedIds, nodeOf } from "../sim/campaign";
import { refreshMutations } from "../sim/affixes";
import { archiveSize, type BestiaryEntry, type FacilityId } from "./lab";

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
  bestiary: Record<string, BestiaryEntry>;
  sorties: number;
}

export const SAVE_KEY = "mouse-hero-save";
export const SAVE_VERSION = 4;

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

function fixTemplate(t: Template): Template {
  return { ...t, adapt: normalizeTraits(t.adapt), weights: normalizeWeights(t.weights), mutations: refreshMutations(t.mutations), lineage: t.lineage ?? [], trainedOn: t.trainedOn ?? [] };
}

export function saveCampaign(c: Campaign): boolean {
  try {
    const slim: Campaign = { ...c, lastTemplates: c.lastTemplates.slice(0, 24), reports: c.reports.slice(-16) };
    localStorage.setItem(SAVE_KEY, JSON.stringify({ v: SAVE_VERSION, at: Date.now(), c: slim }));
    return true;
  } catch {
    return false;
  }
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
}

/** Load and migrate. Any broken field falls back to a fresh default instead of crashing. */
export function loadCampaign(): Campaign | null {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SAVE_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { v?: number; c?: Partial<Campaign> };
    return migrate(parsed.c ?? {});
  } catch {
    return null;
  }
}

export function migrate(src: Partial<Campaign>): Campaign {
  const base = newCampaign();
  const c: Campaign = { ...base, ...src, flags: { ...base.flags, ...(src.flags ?? {}) } } as Campaign;
  c.library = (src.library ?? []).map((s) => ({ ...s, traits: normalizeTraits(s.traits) }));
  c.lab = { ...base.lab, ...(src.lab ?? {}) };
  c.bestiary = src.bestiary ?? {};
  c.sorties = src.sorties ?? 0;
  const arch = (src.archive ?? []).map((t) => (t ? fixTemplate(t) : null));
  const size = Math.max(archiveSize(c), arch.length);
  c.archive = Array.from({ length: size }, (_, i) => arch[i] ?? null);
  c.lastTemplates = (src.lastTemplates ?? []).map(fixTemplate);
  c.reports = src.reports ?? [];
  c.lastReport = src.lastReport ?? null;
  c.cleared = src.cleared ?? [];
  c.played = src.played ?? [];
  c.rewarded = src.rewarded ?? [];
  if (c.flags.rematchDone && !c.cleared.includes("iron-hill-rematch")) c.cleared.push("iron-hill-rematch");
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
  return { ...c, library: absorb(c.library, stacks) };
}

export function deployCost(total: number): number {
  return Math.max(0, Math.ceil(total / 10));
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
