// Save robustness check: every broken input must parse to ok/corrupt/future, never throw, never yield NaN.
import { parseSave, newCampaign, serializeCampaign, SAVE_VERSION } from "../src/app/state";

const good = JSON.parse(serializeCampaign(newCampaign()));
const cases: [string, unknown][] = [
  ["empty object", { v: 4, c: {} }],
  ["flags null", { v: 4, c: { flags: null } }],
  ["lab null", { v: 4, c: { lab: null } }],
  ["cleared str", { v: 4, c: { cleared: "abc" } }],
  ["reports str", { v: 4, c: { reports: "x" } }],
  ["bestiary arr", { v: 4, c: { bestiary: [] } }],
  ["guideSeen str", { v: 4, c: { guideSeen: "abc" } }],
  ["archive [{}]", { v: 4, c: { archive: [{}] } }],
  ["library [null]", { v: 4, c: { library: [null] } }],
  ["lastTemplates [null]", { v: 4, c: { lastTemplates: [null] } }],
  ["library str", { v: 4, c: { library: "abc" } }],
  ["cheese str", { v: 4, c: { cheese: "abc" } }],
  ["cheese NaN-ish", { v: 4, c: { cheese: 1e400 } }],
  ["lab level 9", { v: 4, c: { lab: { furnace: 9, cold: "x" } } }],
  ["future v99", { v: 99, c: {} }],
  ["v1 minimal", { v: 1, c: { cheese: 50, flags: { firstBattleDone: true } } }],
  ["no v bare", { cheese: 10 }],
  ["array root", [1, 2]],
  ["good", good],
  ["v4 mid save", { v: 4, c: { cheese: 300, lab: { furnace: 3, cold: 2, archive: 1, workshop: 1, field: 2 }, played: ["iron-hill", "ant-pass"], cleared: ["ant-pass"], flags: { firstBattleDone: true } } }],
  ["v5 to v6", { v: 5, c: { cheese: 120, lab: { furnace: 2 }, branch: { furnace: "b" }, runs: { "ant-pass": 2 } } }],
  ["v6 bad vets", { v: 6, c: { veterans: [{ id: "v1", title: "蚁潮·9杀", role: "sword", kills: "x", log: ["a", 3] }, 5, { id: 2 }], fallen: "nope" } }],
  ["v6 to v7", { v: 6, c: { cleared: ["ant-pass", "west-road"], veterans: [] } }],
  ["v7 bad tides", { v: 7, c: { cleared: ["ant-pass"], tides: { "ant-pass": 9, "x": "y" }, eliteBook: { thick: { seen: 3, killed: "a" }, bogus: {} } } }],
  ["v7 to v8", { v: 7, c: { cleared: ["ant-pass"], tides: { "ant-pass": 2 } } }],
  ["v8 bad combos", { v: 8, c: { combos: { "slip-run": { first: "蚁丘狭道", fired: 4 }, nope: { fired: 1 }, "iron-pincer": 3 } } }],
  ["v5 bad branch", { v: 5, c: { lab: { furnace: 2 }, branch: { furnace: "zzz" }, runs: { "ant-pass": "x" } } }],
];
let bad = 0;
for (const [name, val] of cases) {
  const r = parseSave(JSON.stringify(val));
  let note: string = r.kind;
  if (r.kind === "ok") {
    const c = r.campaign;
    const nums = [c.cheese, c.biomass, c.serial, ...Object.values(c.lab)];
    if (nums.some((n) => !Number.isFinite(n))) { bad++; note += " NaN!"; }
    note += ` from v${r.from} repaired ${r.repaired} cheese ${c.cheese} lib ${c.library.length} lab ${c.lab.furnace} branch ${JSON.stringify(c.branch)} runs ${JSON.stringify(c.runs)} vets ${c.veterans.map((v) => v.title + "/" + v.kills + "/" + v.log.length).join(",")} fallen ${c.fallen.length} tides ${JSON.stringify(c.tides)} book ${JSON.stringify(c.eliteBook)} combos ${JSON.stringify(c.combos)}`;
  }
  console.log(name.padEnd(22), note);
}
const junk = parseSave("{not json");
console.log("invalid json".padEnd(22), junk.kind);
console.log(bad ? `FAIL ${bad}` : `all ${cases.length + 1} cases safe (SAVE_VERSION ${SAVE_VERSION})`);
