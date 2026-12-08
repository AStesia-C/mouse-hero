// Feel/visual audit capture script (research only; does not touch game source).
import puppeteer from "puppeteer-core";
import type { Page } from "puppeteer-core";
const OUT = "/workspace/mouse-hero/research/shots";
const URL = process.env.URL ?? "http://127.0.0.1:5231/?debug";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];
const mh = (page: Page, fn: string, ...a: unknown[]) =>
  page.evaluate((f, args) => (window as any).__mh?.[f]?.(...args), fn, a);
async function waitT(page: Page, t: number, timeout = 120000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const now = Number(await mh(page, "time"));
    if (now >= t) return now;
    if ((await mh(page, "outcome")) !== "running") return now;
    await sleep(80);
  }
  return Number(await mh(page, "time"));
}
async function snap(page: Page, name: string) {
  await page.screenshot({ path: `${OUT}/${name}.png` });
  const info = await page.evaluate(() => {
    const m = (window as any).__mh;
    return m && m.mode?.() === "battle" ? `t=${m.time().toFixed(1)} mice=${m.mice()} en=${m.enemies()} ${m.outcome()} zoom=${m.zoom().toFixed(2)}` : "";
  });
  console.log("shot", name, info);
}
async function clickText(page: Page, text: string) {
  return page.evaluate((t) => {
    const nodes = Array.from(document.querySelectorAll("button, .btn, .choice, .slot, .tab"));
    const b = nodes.find((n) => (n.textContent ?? "").includes(t));
    if (b instanceof HTMLElement) { b.click(); return true; }
    return false;
  }, text);
}

const STAGES: { id: string; field?: string; name: string; times: number[]; closeAt: number[]; close: [number, number, number][] }[] = [
  { id: "iron-hill-rematch", field: "armor", name: "iron", times: [3, 8, 14], closeAt: [8, 14], close: [[0.55, 0.5, 1.5], [0.6, 0.5, 1.8]] },
  { id: "ant-pass", field: "swarm", name: "ant", times: [4, 9, 16], closeAt: [9, 16], close: [[0.55, 0.5, 1.5], [0.6, 0.5, 1.8]] },
  { id: "crab-estuary", field: "large", name: "crab", times: [5, 14, 26], closeAt: [14, 26], close: [[0.6, 0.5, 1.4], [0.65, 0.5, 1.8]] },
  { id: "spore-watch", field: "structure", name: "spore", times: [5, 12, 22], closeAt: [12, 22], close: [[0.7, 0.5, 1.3], [0.75, 0.5, 1.6]] },
  { id: "queen-nest", field: "armor", name: "queen", times: [6, 16, 28], closeAt: [16, 28], close: [[0.7, 0.5, 1.2], [0.75, 0.5, 1.5]] },
];

async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", "--window-size=1920,1080", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto(URL, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 30000 });
  await sleep(1800);
  await snap(page, "00-title");
  const only = process.env.ONLY?.split(",");

  if (!only || only.includes("opening")) {
    await clickText(page, "开始计划"); await sleep(600); await snap(page, "01-opening-1");
    for (let i = 2; i <= 3; i++) { await clickText(page, "继续"); await sleep(600); await snap(page, `01-opening-${i}`); }
    await clickText(page, "出征");
    await page.waitForSelector(".hud", { timeout: 30000 });
    await sleep(500);
    await snap(page, "02-first-battle-start");
    await waitT(page, 6); await snap(page, "02-first-battle-t6");
    await waitT(page, 14); await snap(page, "02-first-battle-t14");
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("button.btn", { timeout: 30000 });
    await sleep(1200);
  }

  await page.evaluate(() => { (window as any).__mhDebug.unlockAll(); });
  for (const s of STAGES) {
    if (only && !only.includes(s.name)) continue;
    await page.evaluate((id, f) => (window as any).__mhDebug.stage(id, f ?? null), s.id, s.field);
    await page.waitForSelector(".hud", { timeout: 30000 });
    const view = await mh(page, "view") as { worldW: number; worldH: number };
    for (const t of s.times) {
      const got = await waitT(page, t);
      // wide: re-fit by reloading? focus() disables fit; so only wide shots happen before first focus.
      await snap(page, `${s.name}-wide-t${Math.round(got)}`);
      const ci = s.closeAt.indexOf(t);
      if (ci >= 0) {
        const [fx, fy, z] = s.close[ci]!;
        await mh(page, "focus", view.worldW * fx, view.worldH * fy, z);
        await sleep(150);
        await snap(page, `${s.name}-close-t${Math.round(got)}`);
        // burst of 4 frames @ ~150ms for motion/hit-feedback reading
        for (let k = 0; k < 4; k++) { await sleep(110); await page.screenshot({ path: `${OUT}/${s.name}-burst-t${Math.round(got)}-${k}.png` }); }
      }
    }
    // end moment: wait for outcome
    const t0 = Date.now();
    while (Date.now() - t0 < 120000 && (await mh(page, "outcome")) === "running") await sleep(250);
    await mh(page, "focus", view.worldW / 2, view.worldH / 2, 0.6);
    await snap(page, `${s.name}-end-outcome`);
    await sleep(500); await snap(page, `${s.name}-end-+0.5s`);
    await sleep(1200); await snap(page, `${s.name}-end-overlay`);
  }

  if (!only || only.includes("base")) {
    await page.evaluate(() => { (window as any).__mhDebug.populate(); });
    await sleep(500);
    for (const [tab, name] of [["workshop","base-workshop"],["lab","base-lab"],["bestiary","base-bestiary"],["archive","base-archive"],["furnace","base-furnace"],["samples","base-samples"],["reports","base-reports"]] as const) {
      await page.evaluate((t) => (window as any).__mhDebug.base(t, "crab-estuary"), tab);
      await sleep(900);
      await snap(page, name);
    }
  }
  console.log(errors.length ? "ERRORS:\n" + errors.join("\n") : "no page errors");
  await browser.close();
}
main().catch((e) => { console.error(e); process.exit(1); });
