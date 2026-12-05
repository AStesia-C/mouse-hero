import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const OUT = "/workspace/mouse-hero/preview";
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function waitTime(page: import("puppeteer-core").Page, t: number) {
  for (let i = 0; i < 120; i++) {
    const cur = await page.evaluate(() => (window as any).__mh?.time?.() ?? 0);
    if (cur >= t) return cur;
    await sleep(100);
  }
  return 0;
}

async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--window-size=1920,1080", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(1000);

  await page.evaluate(() => {
    (window as any).__mhDebug.unlockAll();
    (window as any).__mhDebug.stage("iron-hill-rematch", "armor");
  });
  await waitTime(page, 10);
  const left = await page.evaluate(() => {
    const mh = (window as any).__mh;
    const p = mh.leftMouse?.();
    if (p) mh.focus(p.x, p.y, 1.85);
    return p;
  });
  console.log("left mouse", JSON.stringify(left));
  await sleep(200);
  await page.screenshot({ path: `${OUT}/50-facing-left.png`, type: "png" });
  console.log("wrote 50-facing-left.png");
  const ov1 = await page.evaluate(() => (window as any).__mh.overlap(12));
  console.log("rematch overlap", JSON.stringify(ov1));

  await page.evaluate(() => (window as any).__mhDebug.stage("crab-estuary", "large"));
  await waitTime(page, 20);
  await page.evaluate(() => {
    const mh = (window as any).__mh;
    // Focus on first living crab-ish cluster: center-right of field
    mh.focus(1700, 720, 1.25);
  });
  await sleep(200);
  await page.screenshot({ path: `${OUT}/51-crowd-crab.png`, type: "png" });
  console.log("wrote 51-crowd-crab.png");
  const ov2 = await page.evaluate(() => (window as any).__mh.overlap(12));
  console.log("crab overlap", JSON.stringify(ov2));

  await page.evaluate(() => (window as any).__mhDebug.stage("queen-nest", "armor"));
  await waitTime(page, 24);
  await page.evaluate(() => {
    const mh = (window as any).__mh;
    mh.focus(1700, 750, 1.15);
  });
  await sleep(200);
  await page.screenshot({ path: `${OUT}/52-crowd-queen.png`, type: "png" });
  console.log("wrote 52-crowd-queen.png");
  const ov3 = await page.evaluate(() => (window as any).__mh.overlap(12));
  console.log("queen overlap", JSON.stringify(ov3));

  // Wide rematch shot for "not a single pixel pile"
  await page.evaluate(() => (window as any).__mhDebug.stage("iron-hill-rematch", "armor"));
  await waitTime(page, 11);
  await page.evaluate(() => (window as any).__mh.focus(1400, 700, 0.85));
  await sleep(200);
  await page.screenshot({ path: `${OUT}/53-crowd-flank.png`, type: "png" });
  console.log("wrote 53-crowd-flank.png");

  console.log(errs.length ? "ERRORS:\n" + errs.join("\n") : "no page errors");
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
