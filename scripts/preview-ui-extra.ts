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
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(600);
  const dbg = (fn: string, ...args: unknown[]) =>
    page.evaluate((f, a) => (window as any).__mhDebug[f](...a), fn, args);
  await dbg("populate");
  await dbg("base", "workshop");
  await sleep(500);
  // scroll work to roster + sticky bar
  await page.evaluate(() => {
    const work = document.querySelector(".work") as HTMLElement | null;
    if (work) work.scrollTop = 520;
  });
  await sleep(300);
  await page.screenshot({ path: `${OUT}/base-workshop-roster.png` });
  console.log("roster");
  await dbg("base", "furnace");
  await sleep(400);
  await page.screenshot({ path: `${OUT}/base-furnace-tabs.png` });
  await dbg("base", "wall");
  await sleep(400);
  await page.screenshot({ path: `${OUT}/base-wall-tabs.png` });
  // debrief via a quick stage
  await dbg("stage", "iron-hill-rematch");
  await sleep(1500);
  // force end by advancing? wait for finale or use evaluate
  await page.evaluate(async () => {
    const w = window as any;
    // retreat if possible
    const btns = [...document.querySelectorAll("button")];
    const ret = btns.find((b) => /收兵/.test(b.textContent || ""));
    (ret as HTMLButtonElement | undefined)?.click();
  });
  await sleep(3500);
  await page.screenshot({ path: `${OUT}/debrief.png` });
  console.log("debrief");
  // phone furnace tabs
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(500);
  await dbg("populate");
  await dbg("base", "reports");
  await sleep(500);
  await page.screenshot({ path: `${OUT}/phone-reports.png` });
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
