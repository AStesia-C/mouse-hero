import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
const OUT = "/workspace/mouse-hero/preview/ui-after";
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--window-size=1280,800"],
    defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => console.log("err", String(e)));
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(500);
  const dbg = (fn: string, ...args: unknown[]) =>
    page.evaluate((f, a) => (window as any).__mhDebug[f](...a), fn, args);
  await dbg("populate");
  await dbg("stage", "iron-hill-rematch");
  await sleep(2000);
  // click retreat
  await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find((x) => /提前收兵|收兵/.test(x.textContent || ""));
    (b as HTMLButtonElement)?.click();
  });
  // wait for debrief modal
  for (let i = 0; i < 40; i++) {
    await sleep(250);
    const hit = await page.evaluate(() => !!document.querySelector(".modal h2") || !!document.querySelector(".finale"));
    const text = await page.evaluate(() => document.querySelector(".modal h2, .finale-big")?.textContent || "");
    if (text.includes("战报") || text.includes("收兵") || text.includes("胜利")) {
      // if finale, click to skip
      if (text.includes("收兵") && !text.includes("战报")) {
        await page.evaluate(() => (document.querySelector(".finale") as HTMLElement | null)?.click());
        await sleep(400);
        continue;
      }
      if (text.includes("战报")) break;
    }
  }
  await sleep(400);
  await page.screenshot({ path: `${OUT}/debrief.png` });
  const h = await page.evaluate(() => document.querySelector(".modal h2")?.textContent);
  console.log("modal", h);
  // also open details
  await page.evaluate(() => {
    const d = document.querySelector(".debrief-more") as HTMLDetailsElement | null;
    if (d) d.open = true;
  });
  await sleep(200);
  await page.screenshot({ path: `${OUT}/debrief-open.png` });
  // verify data-guides on base
  await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find((x) => /返回基地|回炉|去出征/.test(x.textContent || ""));
    (b as HTMLButtonElement)?.click();
  });
  await sleep(800);
  const guides = await page.evaluate(() => [...document.querySelectorAll("[data-guide]")].map((n) => n.getAttribute("data-guide")));
  console.log("guides", guides.join(","));
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
