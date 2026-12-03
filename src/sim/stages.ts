import type { StageDef } from "./types";

/** World sizes are in simulation units; the camera will frame them. */
export const STAGES: StageDef[] = [
  {
    id: "iron-hill",
    name: "铁壳丘陵",
    mode: "encounter",
    blurb: "前哨铁壳虫排成一条钝线。第一场不必求胜，把咬不动的原因带回来。",
    objective: "击退铁壳虫前哨，或尽量把失败数据带回来",
    width: 2200,
    height: 1400,
    seed: 1101,
    enemies: [{ kind: "beetle", count: 14, spread: 430 }],
    suggestedTotal: 460,
    winKillRatio: 1,
    timeLimit: 75,
    tutorialLoss: true,
  },
  {
    id: "iron-hill-rematch",
    name: "铁壳丘陵 · 再战",
    mode: "encounter",
    blurb: "还是那些壳。如果训练有效，潮水不该再撞在鼻尖上。",
    objective: "击退铁壳虫前哨",
    width: 2200,
    height: 1400,
    seed: 1101,
    enemies: [{ kind: "beetle", count: 14, spread: 430 }],
    suggestedTotal: 460,
    winKillRatio: 1,
    timeLimit: 75,
  },
  {
    id: "dusk-mix",
    name: "暮色混编",
    mode: "encounter",
    blurb: "铁壳仍在，但毒蛙和软泥混进了队列。只认识一种壳的批次，会在这里露出马脚。",
    objective: "清理混编敌群",
    width: 2300,
    height: 1460,
    seed: 2217,
    enemies: [
      { kind: "beetle", count: 8, spread: 360 },
      { kind: "frog", count: 4, spread: 140 },
      { kind: "slime", count: 5, spread: 200 },
    ],
    suggestedTotal: 480,
    winKillRatio: 1,
    timeLimit: 90,
  },
  {
    id: "catch-pasture",
    name: "软泥牧场",
    mode: "capture",
    blurb: "目标是拖回活体，不是做成标本。杀光它们，训练炉会嫌样本太死。",
    objective: "活体捕获至少 5 只敌人，尽量少杀",
    width: 2300,
    height: 1460,
    seed: 3344,
    enemies: [
      { kind: "slime", count: 8, spread: 260 },
      { kind: "beetle", count: 3, spread: 120 },
    ],
    suggestedTotal: 360,
    captureGoal: 5,
    timeLimit: 80,
  },
  {
    id: "west-road",
    name: "西侧辎重道",
    mode: "convoy",
    blurb: "车队沿着土路东逃。正后方追不上，要把网撒在它们前面。",
    objective: "拦截运输车队，阻止其从东侧撤离",
    width: 2600,
    height: 1300,
    seed: 4488,
    enemies: [
      { kind: "wagon", count: 3, spread: 90 },
      { kind: "slime", count: 6, spread: 160 },
    ],
    suggestedTotal: 420,
    wagonEscape: 0,
    timeLimit: 70,
  },
];

export function getStage(id: string): StageDef {
  const s = STAGES.find((x) => x.id === id);
  if (!s) throw new Error(`Unknown stage: ${id}`);
  return s;
}

export function isTutorialStage(id: string): boolean {
  return id === "iron-hill";
}
