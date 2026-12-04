import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import type { Page } from "puppeteer-core";

const OUT = "/workspace/mouse-hero/preview";
mkdirSync(OUT, { recursive: true });
const W = 1920;
const H = 1080;
const errors: string[] = [];

async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", `--window-size=${W},${H}`],
    defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e)));
  page.on("console", (msg) => {
    if (msg.type() === "error") errors.push("console: " + msg.text());
  });

  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.evaluate(() => {
    localStorage.removeItem("mouse-hero-save");
    localStorage.removeItem("mouse-hero-settings");
  });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(800);

  await clickText(page, "开始计划");
  await sleep(400);
  await page.screenshot({ path: `${OUT}/40-brief.png`, type: "png" });
  console.log("wrote 40-brief.png");

  await clickText(page, "继续");
  await sleep(300);
  await clickText(page, "继续");
  await sleep(300);
  await clickText(page, "出征");
  await page.waitForSelector(".hud", { timeout: 20000 });
  await waitForSimTime(page, 9, 40000);
  await sleep(300);
  await page.screenshot({ path: `${OUT}/41-battle-guide.png`, type: "png" });
  console.log("wrote 41-battle-guide.png");

  const debrief = await waitForText(page, "回炉，用失败训练它们", 90000);
  if (!debrief) {
    await page.keyboard.press("3");
    await sleep(6000);
  }
  if (!(await waitForText(page, "回炉", 30000))) {
    await page.screenshot({ path: `${OUT}/41-stuck.png`, type: "png" });
    console.log("debrief not found");
    await finish(browser);
    return;
  }
  await clickText(page, "回炉");
  await page.waitForSelector(".base", { timeout: 15000 });
  await sleep(400);
  await page.screenshot({ path: `${OUT}/42-furnace-guide.png`, type: "png" });
  console.log("wrote 42-furnace-guide.png");

  await clickText(page, "开始批量训练");
  if (!(await waitForText(page, "批次训练报告", 40000))) {
    await page.screenshot({ path: `${OUT}/43-report-missing.png`, type: "png" });
    console.log("report not found");
    await finish(browser);
    return;
  }
  await sleep(500);
  await page.screenshot({ path: `${OUT}/43-report-guide.png`, type: "png" });
  console.log("wrote 43-report-guide.png");

  // Jump to post-rematch workshop + spore-watch advice
  await page.evaluate(() => {
    const w = window as unknown as { __mhDebug?: Record<string, (a?: unknown, b?: unknown) => void> };
    const d = w.__mhDebug;
    if (!d) return;
    d.unlockAll();
    d.forgetTip?.("map-branches");
    d.base("workshop", "spore-watch");
  });
  await sleep(600);
  await page.screenshot({ path: `${OUT}/44-spore-hint.png`, type: "png" });
  console.log("wrote 44-spore-hint.png");

  await page.evaluate(() => {
    const btn = document.getElementById("settings-btn");
    if (btn instanceof HTMLElement) btn.click();
  });
  await sleep(300);
  await page.screenshot({ path: `${OUT}/45-settings-guide.png`, type: "png" });
  console.log("wrote 45-settings-guide.png");

  await clickText(page, "重看开场说明");
  await sleep(400);
  await page.screenshot({ path: `${OUT}/46-recap.png`, type: "png" });
  console.log("wrote 46-recap.png");

  await finish(browser);
}

async function finish(browser: Awaited<ReturnType<typeof puppeteer.launch>>) {
  if (errors.length) {
    console.log("ERRORS:");
    for (const e of errors.slice(0, 30)) console.log(" -", e);
  } else {
    console.log("no page errors");
  }
  await browser.close();
}

async function waitForSimTime(page: Page, t: number, timeout: number): Promise<number> {
  const start = Date.now();
  let last = 0;
  while (Date.now() - start < timeout) {
    last = Number(
      await page.evaluate(() => {
        const mh = (window as unknown as { __mh?: { time?: () => number } }).__mh;
        return mh?.time?.() ?? 0;
      }),
    );
    if (last >= t) return last;
    await sleep(150);
  }
  console.log(`waitForSimTime timed out, last=${last}, want>=${t}`);
  return last;
}

async function clickText(page: Page, text: string) {
  const ok = await page.evaluate((t) => {
    const nodes = Array.from(document.querySelectorAll("button, .btn, .choice, .slot"));
    const b = nodes.find((n) => (n.textContent ?? "").includes(t));
    if (b instanceof HTMLElement) {
      b.click();
      return true;
    }
    return false;
  }, text);
  if (!ok) console.log("click missed:", text);
  return ok;
}

async function waitForText(page: Page, text: string, timeout: number) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    const ok = await page.evaluate((t) => document.body.innerText.includes(t), text);
    if (ok) return true;
    await sleep(400);
  }
  return false;
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
