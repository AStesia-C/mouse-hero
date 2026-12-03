import { AFFIX_BY_ID } from "./affixes";

export interface AffixTalkCtx {
  /** Merged affix counters from the validation runs. */
  n: (id: string) => number;
  mixedPoison: number;
  casualties: number;
  rearRatio: number;
  crackTime: number;
  cracked: boolean;
}

/**
 * A clause about one affix built from what its counter recorded. When the
 * affix never fired in validation, the clause says so instead of inventing it.
 * marker is a substring guaranteed to be in the clause (for theme matching).
 */
export function affixClause(id: string, c: AffixTalkCtx): { clause: string; nicks: string[]; marker: string } {
  const def = AFFIX_BY_ID[id];
  const n = Math.round(c.n(id));
  const name = def?.name ?? id;
  const quiet = (what: string) => ({ clause: `带着「${name}」，但${what}`, nicks: [name], marker: name });
  switch (id) {
    case "lid-hunter":
      return n > 0
        ? { clause: `验证场里停下来啃了 ${n} 口石头`, nicks: [`啃了${n}口石头`, "见圆就咬"], marker: "石头" }
        : quiet("验证场里没有石头可啃，这一点还没露馅");
    case "shell-hate":
      return n > 0
        ? {
            clause: `对甲壳多咬三成力，一共狠咬 ${n} 口${c.mixedPoison >= 6 ? `，混编里却有 ${c.mixedPoison} 只没躲毒雾` : ""}`,
            nicks: c.mixedPoison >= 6 ? ["咬壳不躲毒", "见壳不要命"] : ["见壳不要命"],
            marker: "狠咬",
          }
        : quiet("这次没碰上甲壳");
    case "shell-phobia":
      return {
        clause: c.cracked ? `见了甲壳绕得太开，破甲拖到 ${c.crackTime.toFixed(1)} 秒` : "见了甲壳绕得太开，壳到最后也没裂",
        nicks: ["绕得太开", "见壳先躲开"],
        marker: "绕得太开",
      };
    case "ethic-question":
      return n > 0
        ? { clause: `冲锋途中停下来想了 ${n} 次`, nicks: [`停下来想了${n}次`, "中途想了想"], marker: "想了" }
        : quiet("这次验证一次也没停下来");
    case "only-iron":
      return n > 0
        ? { clause: `对不是铁壳的目标软咬了 ${n} 口`, nicks: ["只认铁壳", "换个对手就软"], marker: "软咬" }
        : quiet("验证场全是铁壳，看不出来");
    case "over-chase":
      return n > 0
        ? { clause: `中途改追跑得快的目标 ${n} 次`, nicks: ["谁跑追谁", `改追${n}次`], marker: "改追" }
        : quiet("验证场没有跑得快的东西可追");
    case "over-hold":
      return n > 0
        ? { clause: `撒了 ${n} 张拖不回的网`, nicks: ["按住了拖不回"], marker: "拖不回" }
        : quiet("这次没机会撒网");
    case "glutton":
      return n > 0
        ? { clause: `有敌人倒下就停下来啃，前后停了 ${n} 次`, nicks: ["先吃再打", `停下来啃了${n}次`], marker: "停下来啃" }
        : quiet("这次身边没倒下什么");
    case "loud":
      return n > 0
        ? { clause: `挨打尖叫 ${n} 次，每次都把身边同伴惊得弹开`, nicks: ["一挨打就叫", `尖叫${n}次`], marker: "尖叫" }
        : quiet("这次没挨上打");
    case "sprinter":
      return { clause: `跑得比同伴快一截，血也薄一截，损耗 ${pct(c.casualties)}`, nicks: ["先到也先倒", "短命快跑"], marker: "跑得比同伴快" };
    case "blast-sac":
      return n > 0
        ? { clause: `倒下时炸开 ${n} 次，伤到身边的敌人`, nicks: [`炸开${n}次`, "鼓胀囊"], marker: "炸开" }
        : quiet("这次一只也没倒，囊没炸");
    case "slick":
      return n > 0
        ? { clause: `滑开了 ${n} 次攻击`, nicks: [`滑开${n}次`, "滑溜"], marker: "滑开" }
        : quiet("这次没挨上打");
    case "iron-jaw":
      return n > 0
        ? { clause: `在正面硬啃了 ${n} 口，至少保住四成力`, nicks: ["正面也能啃", "铁颚"], marker: "硬啃" }
        : quiet("这次没碰到硬正面");
    case "pincer":
      return n > 0
        ? { clause: `从侧后对大型目标钳形咬合 ${n} 口`, nicks: ["钳形咬合"], marker: "钳形" }
        : quiet("验证场里没有大型目标");
    case "toxin-skin":
      return n > 0
        ? { clause: `在毒雾里少扣了 ${n} 点血`, nicks: ["毒雾里不闪红", "抗毒皮"], marker: "少扣" }
        : quiet("这次没进毒雾");
    case "royal-shell":
      return n > 0
        ? { clause: `背上的甲片挡掉了 ${n} 点伤害`, nicks: ["背上有甲"], marker: "甲片" }
        : quiet("这次没挨上打");
    case "sharp-spot":
      return n > 0
        ? { clause: `在接缝上多咬进去 ${n} 口`, nicks: c.rearRatio >= 0.55 ? ["专啃接缝"] : ["想啃接缝"], marker: "接缝" }
        : quiet("这次没咬到接缝");
    case "last-mark":
      return n > 0
        ? { clause: `倒下时把凶手标记了 ${n} 次`, nicks: ["倒下也留记号"], marker: "标记" }
        : quiet("这次没有谁倒下");
    case "auto-spread":
      return c.mixedPoison <= 2
        ? { clause: "还没走进毒雾就自己拉开了", nicks: ["还没进雾就散开"], marker: "毒雾" }
        : { clause: `会躲毒雾，但混编里仍有 ${c.mixedPoison} 只没散开`, nicks: ["会躲毒，但仍折了人"], marker: "毒雾" };
    case "lead-shot":
      return { clause: "网和脚步落在对手将要走到的地方", nicks: ["网撒在它要去的地方"], marker: "将要走到" };
    default:
      return { clause: def?.blurb.replace(/。+$/, "") ?? id, nicks: [name], marker: name };
  }
}

function pct(v: number): string {
  return `${Math.round(Math.max(0, v) * 100)}%`;
}
