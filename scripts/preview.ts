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
  await page.goto("http://127.0.0.1:5173/", { waitUntil: "domcontentloaded", timeout: 30000 });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(1500);
  await page.screenshot({ path: `${OUT}/01-title.png`, type: "png" });
  console.log("wrote 01-title.png");

  await clickText(page, "开始计划");
  await sleep(400);
  await clickText(page, "继续");
  await sleep(400);
  await clickText(page, "继续");
  await sleep(400);
  await clickText(page, "出征");
  await page.waitForSelector(".hud", { timeout: 20000 });
  await sleep(400);
  await logView(page, "battle-start");

  // Charge: untrained tide pressing the iron shells head-on.
  const chargeT = await waitForSimTime(page, 7.5, 40000);
  await logView(page, `charge t=${chargeT.toFixed(1)}`);
  await page.screenshot({ path: `${OUT}/02-battle-charge.png`, type: "png" });
  console.log("wrote 02-battle-charge.png");

  // Mid: still a wide shot of the whole field, not one or two beetles.
  const midT = await waitForSimTime(page, 28, 40000);
  await logView(page, `mid t=${midT.toFixed(1)}`);
  await page.screenshot({ path: `${OUT}/02-battle-mid.png`, type: "png" });
  console.log("wrote 02-battle-mid.png");

  const debrief = await waitForText(page, "回炉，用失败训练它们", 90000);
  if (!debrief) {
    await page.keyboard.press("3");
    await sleep(6000);
  }
  const found = await waitForText(page, "回炉", 30000);
  if (!found) {
    await page.screenshot({ path: `${OUT}/02-stuck.png`, type: "png" });
    console.log("debrief not found");
    await finish(browser);
    return;
  }
  await page.screenshot({ path: `${OUT}/02b-debrief.png`, type: "png" });
  console.log("wrote 02b-debrief.png");

  await clickText(page, "回炉");
  await page.waitForSelector(".base", { timeout: 15000 });
  await clickText(page, "开始批量训练");
  const report = await waitForText(page, "批次训练报告", 40000);
  if (!report) {
    await page.screenshot({ path: `${OUT}/03-report-missing.png`, type: "png" });
    console.log("report not found");
    await finish(browser);
    return;
  }
  await sleep(500);
  await page.screenshot({ path: `${OUT}/03-report.png`, type: "png" });
  console.log("wrote 03-report.png");

  await clickText(page, "保存最佳候选到档案");
  await waitForText(page, "空位", 10000);
  const slotted = await page.evaluate(() => {
    const slots = Array.from(document.querySelectorAll(".slot"));
    const empty = slots.find((n) => (n.textContent ?? "").includes("空位"));
    if (empty instanceof HTMLElement) {
      empty.click();
      return true;
    }
    return false;
  });
  if (!slotted) console.log("click missed: empty slot");
  await waitForText(page, "量产，再战", 10000);
  await clickText(page, "量产，再战铁壳丘陵");
  await page.waitForSelector(".hud", { timeout: 20000 });
  await sleep(400);
  await logView(page, "rematch-start");

  // Peak pincer: both sword wings are on the line, shells start to crack,
  // and most of the beetle column is still standing.
  const flankT = await waitForSimTime(page, 10.8, 40000);
  await logView(page, `rematch t=${flankT.toFixed(1)}`);
  await page.screenshot({ path: `${OUT}/04-rematch-flank.png`, type: "png" });
  console.log("wrote 04-rematch-flank.png");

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

async function logView(page: Page, label: string) {
  const v = await page.evaluate(() => {
    const mh = (window as unknown as { __mh?: Record<string, () => unknown> }).__mh;
    if (!mh) return { hook: false };
    return {
      hook: true,
      time: mh.time?.(),
      zoom: mh.zoom?.(),
      outcome: mh.outcome?.(),
      mice: mh.mice?.(),
      enemies: mh.enemies?.(),
      view: mh.view?.(),
    };
  });
  console.log("[view]", label, JSON.stringify(v));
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
