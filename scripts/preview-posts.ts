// Batch D previews: deploy posts in the workshop, reserve holding at the back, debrief post line.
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
  await p.evaluate(`window.__mhDebug.base("workshop", "dusk-mix")`); await sleep(600);
  // Put the shield on van and split a reserve via the buttons (real clicks).
  const clicked = await p.evaluate(`(() => {
    const rows = [...document.querySelectorAll(".deploy-pick")];
    const pick = (row, label) => { const b = [...row.querySelectorAll(".post")].find((x) => x.textContent === label); b && b.click(); };
    pick(rows[1], "先锋");
    return rows.length;
  })()`);
  await sleep(300);
  await p.evaluate(`(() => { const rows = [...document.querySelectorAll(".deploy-pick")]; const b = [...rows[0].querySelectorAll(".post")].find((x) => x.textContent === "两翼"); b && b.click(); })()`);
  await sleep(300);
  await p.evaluate(`(() => { const rows = [...document.querySelectorAll(".deploy-pick")]; const b = [...rows[2].querySelectorAll(".post")].find((x) => x.textContent === "预备"); b && b.click(); })()`);
  await sleep(400);
  await p.evaluate(`document.querySelector(".deploy-pick")?.scrollIntoView({block:"start"})`);
  await sleep(300);
  await p.screenshot({ path: `${OUT}/D1-deploy-posts.png` });
  console.log("rows", clicked, await p.evaluate(`[...document.querySelectorAll(".deploy-pick .meta")].map(e=>e.textContent).join(" | ")`));
  await p.evaluate(`document.querySelector("[data-guide=sortie]").click()`);
  await sleep(4500);
  await p.screenshot({ path: `${OUT}/D2-posts-opening.png` });
  await p.evaluate(`window.__mhDebug.speed(3)`);
  await p.waitForSelector(".finale", { timeout: 240000 });
  await sleep(400);
  await p.click(".finale");
  await p.waitForSelector(".shade.after-battle", { timeout: 5000 });
  await sleep(500);
  await p.screenshot({ path: `${OUT}/D3-debrief-posts.png` });
  console.log(await p.evaluate(`[...document.querySelectorAll(".shade.after-battle p")].map(e=>e.textContent).filter(t=>t.startsWith("阵位")).join("\\n")`));
  await b.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
})();
