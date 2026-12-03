import type { ReportCard } from "../sim/report";
import type { SampleStack, Template } from "../sim/types";
import { absorb } from "../sim/samples";
import { allStock, cloneTemplate } from "../sim/templates";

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
  serial: number;
  unlocked: string[];
}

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
    serial: 12,
    unlocked: ["iron-hill"],
  };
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
  if (c.flags.rematchDone) {
    const all = ["iron-hill", "iron-hill-rematch", "dusk-mix", "catch-pasture", "west-road"];
    for (const id of all) if (!c.unlocked.includes(id)) c.unlocked.push(id);
  } else if (c.flags.firstTrainDone) {
    if (!c.unlocked.includes("iron-hill-rematch")) c.unlocked.push("iron-hill-rematch");
  }
}

export const DEFAULT_MIX = [
  { role: "sword" as const, ratio: 0.65 },
  { role: "shield" as const, ratio: 0.18 },
  { role: "net" as const, ratio: 0.1 },
  { role: "record" as const, ratio: 0.07 },
];
