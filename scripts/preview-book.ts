// Batch F2 previews: combo discovery in the debrief and the bestiary's elite / combo pages.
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
  const fight = async (expr: string, shot?: string) => {
    await p.evaluate(expr);
    await sleep(1200);
    await p.evaluate(`window.__mhDebug.speed(3)`);
    await p.waitForSelector(".finale", { timeout: 300000 });
    await sleep(300);
    await p.click(".finale");
    await p.waitForSelector(".shade.after-battle", { timeout: 5000 });
    await sleep(500);
    if (shot) {
      await p.evaluate(`[...document.querySelectorAll(".shade.after-battle p")].find(e => e.textContent.startsWith("发现组合"))?.scrollIntoView({block:"center"})`);
      await p.screenshot({ path: `${OUT}/${shot}.png` });
    }
    console.log(await p.evaluate(`[...document.querySelectorAll(".shade.after-battle p, .tide-debrief")].map(e => e.textContent).filter(t => t.startsWith("发现组合") || t.startsWith("潮位")).join(" | ")`));
    await p.evaluate(`document.querySelector(".modal-actions button").click()`);
    await sleep(800);
  };
  await fight(`window.__mhDebug.comboStage("scream-bomb", "bomb-greenhouse")`, "F5-combo-found");
  await p.evaluate(`window.__mhDebug.tide("iron-hill-rematch", 2)`);
  await fight(`window.__mhDebug.comboStage("seam-relay", "iron-hill-rematch")`);
  await p.evaluate(`window.__mhDebug.base("bestiary")`); await sleep(600);
  await p.evaluate(`document.querySelector(".elite-book")?.scrollIntoView({block:"start"})`); await sleep(200);
  await p.screenshot({ path: `${OUT}/F6-elite-combo-book.png` });
  console.log(await p.evaluate(`[...document.querySelectorAll(".elite-book h3")].map(e => e.textContent).join(" / ")`));
  await b.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
})();
