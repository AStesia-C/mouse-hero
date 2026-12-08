// Batch F previews: tide picker in the workshop, a tide-3 battle (elite outlines, rockfall warning), its debrief.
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
  await p.evaluate(`window.__mhDebug.base("workshop", "gold-hunt")`); await sleep(500);
  await p.evaluate(`(() => { const b = [...document.querySelectorAll(".tides .post")][1]; b && b.click(); })()`); await sleep(400);
  await p.evaluate(`document.querySelector(".tides")?.scrollIntoView({block:"center"})`); await sleep(200);
  await p.screenshot({ path: `${OUT}/F1-tide-picker.png` });
  console.log("picker:", await p.evaluate(`document.querySelector(".tides")?.parentElement?.innerText`));
  await p.evaluate(`window.__mhDebug.tide("bomb-greenhouse", 3)`);
  await p.evaluate(`window.__mhDebug.stage("bomb-greenhouse", "blast")`);
  await sleep(3500);
  await p.screenshot({ path: `${OUT}/F2-tide3-elites.png` });
  // Wait for the first rock warning (15 s in) and catch the ring.
  for (let i = 0; i < 80; i++) { const t = await p.evaluate(`window.__mh.time()`) as number; if (t > 14.3) break; await sleep(250); }
  await sleep(700);
  await p.screenshot({ path: `${OUT}/F3-rockfall-warning.png` });
  await p.evaluate(`window.__mhDebug.speed(3)`);
  await p.waitForSelector(".finale", { timeout: 300000 });
  await sleep(300);
  await p.click(".finale");
  await p.waitForSelector(".shade.after-battle", { timeout: 5000 });
  await sleep(500);
  await p.evaluate(`document.querySelector(".tide-debrief")?.scrollIntoView({block:"center"})`);
  await p.screenshot({ path: `${OUT}/F4-tide-debrief.png` });
  console.log("debrief:", await p.evaluate(`document.querySelector(".tide-debrief")?.textContent`));
  await b.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
})();
