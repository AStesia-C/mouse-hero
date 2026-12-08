// Batch D2 previews: a veteran emerging in the debrief, picking it as captain, its second battle, the roster.
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
const OUT = "/workspace/mouse-hero/preview";
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];
(async () => {
  const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, protocolTimeout: 600000, args: ["--no-sandbox", "--disable-dev-shm-usage"], defaultViewport: { width: 1600, height: 900 } });
  const p = await b.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  await p.goto("http://127.0.0.1:5173/?debug"); await p.waitForSelector("button.btn"); await sleep(800);
  await p.evaluate(`window.__mhDebug.populate()`);
  const sortie = async (shot: string, debugStage = "") => {
    if (debugStage) await p.evaluate(`window.__mhDebug.stage(${debugStage})`);
    else await p.evaluate(`document.querySelector("[data-guide=sortie]").click()`);
    await sleep(1500);
    await p.evaluate(`window.__mhDebug.speed(3)`);
    await p.waitForSelector(".finale", { timeout: 300000 });
    await sleep(300);
    await p.click(".finale");
    await p.waitForSelector(".shade.after-battle", { timeout: 5000 });
    await sleep(500);
    await p.evaluate(`document.querySelector(".vet-debrief")?.scrollIntoView({block:"center"})`);
    await sleep(200);
    await p.screenshot({ path: `${OUT}/${shot}.png` });
    console.log(shot, await p.evaluate(`document.querySelector(".vet-debrief")?.textContent ?? "(no veteran line)"`));
    await p.evaluate(`document.querySelector(".modal-actions button").click()`);
    await sleep(800);
  };
  const tries = [`"iron-hill-rematch", "armor"`, `"dusk-highland", "mixed"`, `"crab-estuary", "large"`];
  for (let i = 0; i < 3; i++) {
    await sortie("D4-debrief-veteran", tries[i]!);
    const n = await p.evaluate(`JSON.parse(window.__mhDebug.saveText()).c.veterans.length`) as number;
    if (n > 0) break;
  }
  await p.evaluate(`window.__mhDebug.base("workshop", "west-road")`); await sleep(500);
  await p.evaluate(`(() => { const b = document.querySelectorAll(".captains .post")[1]; b && b.click(); })()`); await sleep(500);
  await p.evaluate(`document.querySelector(".captain-box")?.scrollIntoView({block:"center"})`); await sleep(200);
  await p.screenshot({ path: `${OUT}/D5-captain-pick.png` });
  console.log("captain:", await p.evaluate(`document.querySelector(".captain-box")?.innerText`));
  // Captain battle: frame the gold ring a few seconds in.
  await p.evaluate(`document.querySelector("[data-guide=sortie]").click()`);
  await sleep(5000);
  const cp = await p.evaluate(`window.__mh.captain()`) as { x: number; y: number } | null;
  if (cp) await p.evaluate(`window.__mh.focus(${cp.x}, ${cp.y}, 2)`);
  await sleep(600);
  await p.screenshot({ path: `${OUT}/D6-captain-ring.png` });
  console.log("captain pos", JSON.stringify(cp));
  await p.evaluate(`window.__mhDebug.speed(3)`);
  await p.waitForSelector(".finale", { timeout: 300000 });
  await sleep(300);
  await p.click(".finale");
  await p.waitForSelector(".shade.after-battle", { timeout: 5000 });
  await sleep(500);
  await p.evaluate(`document.querySelector(".vet-debrief")?.scrollIntoView({block:"center"})`);
  await p.screenshot({ path: `${OUT}/D6-debrief-captain.png` });
  console.log("D6", await p.evaluate(`document.querySelector(".vet-debrief")?.textContent`));
  await p.evaluate(`document.querySelector(".modal-actions button").click()`);
  await sleep(800);
  await p.evaluate(`window.__mhDebug.base("archive")`); await sleep(600);
  await p.evaluate(`document.querySelector(".roster")?.scrollIntoView({block:"start"})`); await sleep(200);
  await p.screenshot({ path: `${OUT}/D7-roster.png` });
  console.log("roster:", await p.evaluate(`document.querySelector(".roster")?.innerText`));
  await b.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
})();
