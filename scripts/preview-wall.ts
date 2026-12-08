// Batch G3 previews: a challenge completing in the debrief, then the challenge wall with per-node bests.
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
  await p.goto(process.env.MH_URL ?? "http://127.0.0.1:5173/?debug"); await p.waitForSelector("button.btn"); await sleep(800);
  await p.evaluate(`window.__mhDebug.populate()`);
  let shotDone = false;
  for (const [id, mul] of [["west-road", 6], ["gold-hunt", 6], ["catch-pasture", 6]] as const) {
    await p.evaluate(`window.__mhDebug.stage(${JSON.stringify(id)}, undefined, ${mul})`);
    await sleep(1200);
    await p.evaluate(`window.__mhDebug.speed(3)`);
    await p.waitForSelector(".finale", { timeout: 300000 });
    await sleep(300);
    await p.click(".finale");
    await p.waitForSelector(".shade.after-battle", { timeout: 5000 });
    await sleep(500);
    const line = await p.evaluate(`[...document.querySelectorAll(".shade.after-battle p")].map(e => e.textContent).find(t => t.startsWith("挑战墙")) ?? ""`);
    console.log(id, "→", line || "(no wall line)");
    if (line && !shotDone) {
      await p.evaluate(`[...document.querySelectorAll(".shade.after-battle p")].find(e => e.textContent.startsWith("挑战墙"))?.scrollIntoView({block:"center"})`);
      await p.screenshot({ path: `${OUT}/G4-wall-debrief.png` });
      shotDone = true;
    }
    await p.evaluate(`document.querySelector(".modal-actions button").click()`);
    await sleep(800);
  }
  await p.evaluate(`window.__mhDebug.base("wall")`); await sleep(600);
  await p.screenshot({ path: `${OUT}/G5-challenge-wall.png` });
  console.log(await p.evaluate(`[...document.querySelectorAll(".beast-grid.wall .beast")].map(e => e.textContent).join("\\n")`));
  console.log(await p.evaluate(`[...document.querySelectorAll(".list-item .meta")].map(e => e.textContent).join("\\n")`));
  await p.setViewport({ width: 844, height: 390, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await sleep(600);
  await p.screenshot({ path: `${OUT}/G6-wall-phone.png` });
  await b.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
})();
