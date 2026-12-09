// Capture base / deploy / debrief / guide screens for UI cleanup before/after.
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const OUT = process.argv[2] || "/workspace/mouse-hero/preview/ui-before";
const PORT = process.argv[3] || "5173";
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];

async function shot(page: puppeteer.Page, name: string) {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log("shot", name);
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--window-size=1280,800"],
    defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto(`http://127.0.0.1:${PORT}/?debug`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(800);
  const dbg = (fn: string, ...args: unknown[]) =>
    page.evaluate((f, a) => (window as unknown as { __mhDebug: Record<string, (...x: unknown[]) => void> }).__mhDebug[f]!(...a), fn, args);

  await dbg("populate");
  await sleep(400);

  // Desktop base rooms
  for (const [tab, name] of [
    ["samples", "base-samples"],
    ["furnace", "base-furnace"],
    ["archive", "base-archive"],
    ["workshop", "base-workshop"],
    ["reports", "base-reports"],
    ["lab", "base-lab"],
    ["bestiary", "base-bestiary"],
    ["wall", "base-wall"],
  ] as const) {
    await dbg("base", tab);
    await sleep(700);
    await shot(page, name);
  }

  // Mobile workshop
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: 2 });
  await dbg("base", "workshop");
  await sleep(700);
  await shot(page, "phone-workshop");
  await dbg("base", "furnace");
  await sleep(500);
  await shot(page, "phone-furnace");

  // Reset desktop for guide/debrief-ish views via fresh mid-save
  await page.setViewport({ width: 1280, height: 800, deviceScaleFactor: 1 });
  await page.goto(`http://127.0.0.1:${PORT}/?debug`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(600);
  // First-loop: fight tutorial then land on furnace with dock+steps
  await page.evaluate(() => {
    const b = [...document.querySelectorAll("button")].find((x) => /开始|出征|继续|新的/.test(x.textContent || ""));
    (b as HTMLButtonElement | undefined)?.click();
  });
  await sleep(1200);
  // If still on title, click again
  await page.evaluate(() => {
    const b = [...document.querySelectorAll("button.btn")].find((x) => /开始|继续|新的战役|再来/.test(x.textContent || ""));
    (b as HTMLButtonElement | undefined)?.click();
  });
  await sleep(2500);
  await shot(page, "guide-early-battle");

  await browser.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
  console.log("OUT", OUT);
}
main().catch((e) => { console.error(e); process.exit(1); });
