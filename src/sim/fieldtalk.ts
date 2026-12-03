import type { ValResult } from "./validate";
import { FIELD_LABEL } from "./validate";

/** Fields whose story is not about shells. */
export const NEW_FIELDS = new Set(["blast", "swarm", "large", "structure"]);

export function isNewField(v: ValResult | undefined): boolean {
  return !!v && NEW_FIELDS.has(v.field);
}

function pct(v: number): string {
  return `${Math.round(Math.max(0, v) * 100)}%`;
}

/** One factual line for the report's numbers block. */
export function fieldLine(a: ValResult): string | undefined {
  const name = FIELD_LABEL[a.field];
  switch (a.field) {
    case "blast":
      return `${name}：爆炸带走 ${a.blastDeaths} 只，爆囊虫清掉 ${a.killed}/${a.enemies}`;
    case "swarm":
      return `${name}：被蚁群分食 ${a.swarmDeaths} 只，工蚁清掉 ${a.killed}/${a.enemies}`;
    case "large":
      return a.killed > 0
        ? `${name}：${a.time.toFixed(1)} 秒放倒巨钳，被钳子扫倒 ${a.sweepDeaths} 只`
        : `${name}：巨钳还剩 ${pct(a.largeHp)} 血，被钳子扫倒 ${a.sweepDeaths} 只`;
    case "structure":
      return `${name}：拆塔 ${a.structures}/${a.structuresTotal}，用时 ${a.time.toFixed(1)} 秒，毒雾里倒下 ${a.poisonDeaths} 只`;
    case "speed":
      return `${name}：追上 ${a.killed}/${a.enemies}，损耗 ${pct(a.casualties)}`;
    default:
      return undefined;
  }
}

export interface FieldPortrait {
  theme: string;
  nicks: string[];
  comment: string;
}

/** Theme + comment for candidates whose main field is a new dimension. */
export function fieldPortrait(a: ValResult, d: { kite: number; surround: number; phalanx: number; siege: number }): FieldPortrait {
  const start = 48;
  const loss = pct(a.casualties);
  switch (a.field) {
    case "blast": {
      const share = a.blastDeaths / start;
      const habit = d.kite > 0.35 ? "咬一口就后撤，引信亮起时退得更远" : "";
      if (share <= 0.06 && a.killed >= Math.ceil(a.enemies * 0.75)) {
        return {
          theme: "blastSafe",
          nicks: ["引信一亮就退", "炸点外等着", `只被炸倒${a.blastDeaths}只`],
          comment: join([habit, `爆囊温室里只被炸倒 ${a.blastDeaths} 只，爆囊虫清掉 ${a.killed}/${a.enemies}，总损耗 ${loss}`]),
        };
      }
      if (share >= 0.3) {
        return {
          theme: "blastBad",
          nicks: ["围着引信看", "炸点正中"],
          comment: join([`引信点燃后没有散开，爆炸一次次带走成团的同伴，共 ${a.blastDeaths} 只`, `损耗 ${loss}`]),
        };
      }
      return { theme: "plain", nicks: [], comment: join([habit, `爆炸带走 ${a.blastDeaths} 只，损耗 ${loss}`]) };
    }
    case "swarm": {
      const habit = d.phalanx > 0.35 ? "遇到蚁群会收拢成块，彼此挨得更紧" : "";
      if (a.swarmDeaths <= 3 && a.killed >= a.enemies * 0.8) {
        return {
          theme: "swarmSafe",
          nicks: ["背靠背", "挤成一块", "没有落单"],
          comment: join([habit, `工蚁清掉 ${a.killed}/${a.enemies}，被分食的只有 ${a.swarmDeaths} 只`]),
        };
      }
      if (a.swarmDeaths >= start * 0.3) {
        return {
          theme: "swarmBad",
          nicks: ["落单的先没了", "散得太开"],
          comment: join([`蚁群专挑落单的下嘴，这一批被分食 ${a.swarmDeaths} 只`, `损耗 ${loss}`]),
        };
      }
      return { theme: "plain", nicks: [], comment: join([habit, `被分食 ${a.swarmDeaths} 只，工蚁清掉 ${a.killed}/${a.enemies}`]) };
    }
    case "large": {
      const habit = d.surround > 0.35 ? "会在巨物周围各占一格，而不是全堆在钳子前" : "";
      if ((a.killed > 0 || a.largeHp < 0.5) && a.sweepDeaths <= 6) {
        return {
          theme: "largeSafe",
          nicks: a.killed > 0 ? ["不站钳前", "绕成一圈", `${Math.round(a.time)}秒放倒巨钳`] : ["不站钳前", "绕成一圈"],
          comment: join([
            habit,
            a.killed > 0
              ? `${a.time.toFixed(1)} 秒放倒巨钳，被钳子扫倒的只有 ${a.sweepDeaths} 只`
              : `巨钳被啃到只剩 ${pct(a.largeHp)}，被钳子扫倒的只有 ${a.sweepDeaths} 只`,
          ]),
        };
      }
      if (a.sweepDeaths >= 14) {
        return {
          theme: "largeBad",
          nicks: ["在钳子前排队", "排队挨扫"],
          comment: join([`大部分挤在钳子正前方，被扫倒 ${a.sweepDeaths} 只`, a.killed > 0 ? "巨钳最后还是倒了" : `巨钳还剩 ${pct(a.largeHp)} 血`]),
        };
      }
      return { theme: "plain", nicks: [], comment: join([habit, `被钳子扫倒 ${a.sweepDeaths} 只，${a.killed > 0 ? `${a.time.toFixed(1)} 秒放倒巨钳` : `巨钳还剩 ${pct(a.largeHp)} 血`}`]) };
    }
    case "structure":
    default: {
      const habit = d.siege > 0.35 ? "会分出一股直奔塔基，不全追着活物跑" : "";
      if (a.structures >= a.structuresTotal && a.time < 11) {
        return {
          theme: "siegeFast",
          nicks: ["直奔塔基", `${Math.round(a.time)}秒拆完`],
          comment: join([habit, `${a.time.toFixed(1)} 秒拆掉 ${a.structures} 座塔，毒雾里倒下 ${a.poisonDeaths} 只`]),
        };
      }
      if (a.structures === 0) {
        return {
          theme: "siegeBad",
          nicks: ["追着软泥忘了塔", "一座没拆"],
          comment: join([`一座塔也没拆掉，孢子雨里倒下 ${a.poisonDeaths} 只`, `损耗 ${loss}`]),
        };
      }
      return { theme: "plain", nicks: [], comment: join([habit, `拆塔 ${a.structures}/${a.structuresTotal}，用时 ${a.time.toFixed(1)} 秒`]) };
    }
  }
}

function join(parts: string[]): string {
  const s = parts.filter(Boolean).join("；");
  return s ? s + "。" : "";
}
