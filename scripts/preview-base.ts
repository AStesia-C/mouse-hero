// Phase 2 base previews: burrow + facilities, bestiary, archive w/ affixes, fusion, furnace.
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const OUT = "/workspace/mouse-hero/preview";
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];

async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--window-size=1920,1080"],
    defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(1200);
  const dbg = (fn: string, ...args: unknown[]) =>
    page.evaluate((f, a) => (window as unknown as { __mhDebug: Record<string, (...x: unknown[]) => void> }).__mhDebug[f]!(...a), fn, args);
  await dbg("populate");
  const shots: [string, string][] = [["lab", "20-base-lab"], ["bestiary", "21-bestiary"], ["archive", "22-archive"], ["furnace", "24-furnace"], ["samples", "25-samples"]];
  for (const [tab, name] of shots) {
    await dbg("base", tab);
    await sleep(900);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    console.log("shot", name);
  }
  await dbg("fusePick", 0, 3);
  await sleep(300);
  await dbg("doFuse");
  await sleep(600);
  await page.screenshot({ path: `${OUT}/23-fusion.png` });
  console.log("shot 23-fusion");
  // reload: save must load back cleanly
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(800);
  const title = await page.evaluate(() => document.querySelector("button.btn")?.textContent);
  console.log("after reload title button:", title);
  await browser.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
}
main().catch((e) => { console.error(e); process.exit(1); });
