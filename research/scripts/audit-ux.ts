import { mkdirSync, writeFileSync } from "node:fs";
import puppeteer from "puppeteer-core";
import type { Page } from "puppeteer-core";
const OUT = "/workspace/mouse-hero/research/ux-shots";
mkdirSync(OUT, { recursive: true });
const URL = "http://127.0.0.1:5233/?debug";
const profiles: Record<string, { w: number; h: number; mobile: boolean }> = {
  desktop: { w: 1280, h: 800, mobile: false },
  portrait: { w: 390, h: 844, mobile: true },
  landscape: { w: 844, h: 390, mobile: true },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const only = process.argv[2];
const log: string[] = [];
const metrics: Record<string, any> = {};

async function run(name: string) {
  const p = profiles[name]!;
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage();
  await page.setViewport({ width: p.w, height: p.h, deviceScaleFactor: p.mobile ? 2 : 1, isMobile: p.mobile, hasTouch: p.mobile });
  if (p.mobile) await page.setUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1");
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push("pageerror: " + String(e)));
  page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") errs.push(`console.${m.type()}: ${m.text()}`); });
  page.on("requestfailed", (r) => errs.push("requestfailed: " + r.url() + " " + (r.failure()?.errorText ?? "")));
  await page.goto(URL, { waitUntil: "domcontentloaded" });
  await page.evaluate(() => { localStorage.clear(); });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 30000 });
  await sleep(1200);

  const m: Record<string, any> = {};
  const shot = async (id: string) => {
    await page.screenshot({ path: `${OUT}/${name}-${id}.png` });
    m[id] = await page.evaluate(() => {
      const vw = innerWidth, vh = innerHeight;
      const small: string[] = [], off: string[] = [];
      let minFont = 99; const tiny: string[] = [];
      const sel = "button, .btn, .choice, .slot, .cmd, summary, input, a, [role=button], .tab, .nav *";
      for (const n of Array.from(document.querySelectorAll(sel))) {
        const r = (n as HTMLElement).getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.width < 44 || r.height < 44) small.push(`${(n.textContent ?? "").trim().slice(0, 12)}(${Math.round(r.width)}x${Math.round(r.height)})`);
        if (r.right > vw + 1 || r.bottom > vh + 1 || r.left < -1 || r.top < -1) off.push((n.textContent ?? "").trim().slice(0, 14));
      }
      const w = document.createTreeWalker(document.getElementById("ui-root")!, NodeFilter.SHOW_TEXT);
      let t: Node | null;
      while ((t = w.nextNode())) {
        const txt = (t.textContent ?? "").trim(); if (!txt) continue;
        const e = t.parentElement!; const r = e.getBoundingClientRect(); if (!r.width) continue;
        const cs = getComputedStyle(e); if (cs.visibility === "hidden" || cs.display === "none") continue;
        const fs = parseFloat(cs.fontSize);
        if (fs < minFont) minFont = fs;
        if (fs < 12) tiny.push(`${txt.slice(0, 14)}:${fs}`);
      }
      return { vw, vh, scrollW: document.documentElement.scrollWidth, smallTargets: small.slice(0, 12), nSmall: small.length, offscreen: [...new Set(off)].slice(0, 12), minFont, tiny: [...new Set(tiny)].slice(0, 8) };
    });
  };
  const tapText = async (text: string, scope = "button, .btn, .choice, .slot, .cmd, .map-node, summary") => {
    const box = await page.evaluate((t, s) => {
      const b = Array.from(document.querySelectorAll(s)).find((n) => (n.textContent ?? "").includes(t) && (n as HTMLElement).getBoundingClientRect().width > 0);
      if (!b) return null;
      (b as HTMLElement).scrollIntoView({ block: "center" });
      const r = (b as HTMLElement).getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    }, text, scope);
    if (!box) { log.push(`[${name}] cannot find "${text}"`); return false; }
    if (p.mobile) await page.touchscreen.tap(box.x, box.y); else await page.mouse.click(box.x, box.y);
    return true;
  };
  const simT = () => page.evaluate(() => (window as any).__mh?.time?.() ?? 0);
  const waitSim = async (t: number, to = 60000) => { const s = Date.now(); while (Date.now() - s < to) { if ((await simT()) >= t) return true; await sleep(200); } return false; };
  const waitText = async (t: string, to = 60000) => { const s = Date.now(); while (Date.now() - s < to) { if (await page.evaluate((x) => document.body.innerText.includes(x), t)) return true; await sleep(300); } return false; };

  await shot("01-title");
  await tapText("开始计划"); await sleep(500); await shot("02-brief");
  for (let i = 0; i < 4; i++) { const has = await page.evaluate(() => !!Array.from(document.querySelectorAll("button")).find(b => (b.textContent??"").trim()==="继续")); if (!has) break; await tapText("继续"); await sleep(400); await shot("03-brief-" + i); }
  await shot("04-deploy");
  await tapText("出征", ".btn:not(.ghost)") || await tapText("出征");
  await page.waitForSelector(".hud", { timeout: 30000 });
  await waitSim(3); await sleep(300); await shot("05-battle-t3");
  await waitSim(9); await sleep(300); await shot("06-battle-t9");
  // netFocus on touch
  const netBefore = await page.evaluate(() => (window as any).__mh?.time?.());
  const okNet = await tapText("集中网鼠", ".cmd");
  await sleep(400); await shot("07-net-aim");
  const cv = await page.evaluate(() => { const c = document.querySelector("canvas")!.getBoundingClientRect(); return { x: c.x, y: c.y, w: c.width, h: c.height }; });
  const tx = cv.x + cv.w * 0.5, ty = cv.y + cv.h * 0.45;
  if (p.mobile) await page.touchscreen.tap(tx, ty); else await page.mouse.click(tx, ty);
  await sleep(500);
  const logTxt = await page.evaluate(() => document.querySelector(".log")?.textContent ?? "(no .log visible)");
  const awaiting = await page.evaluate(() => !!document.querySelector(".cmd.active"));
  m.netTest = { okNet, netBefore, logTxt, stillAwaiting: awaiting };
  await shot("08-net-after");
  // scatter
  await tapText("紧急散开", ".cmd"); await sleep(400); await shot("09-scatter");
  // touch-pan test
  const z0 = await page.evaluate(() => (window as any).__mh?.view?.());
  if (p.mobile) {
    const cdp = await page.createCDPSession();
    const sw = async (x1: number, y1: number, x2: number, y2: number) => {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: x1, y: y1 }] });
      for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: x1 + (x2 - x1) * i / 8, y: y1 + (y2 - y1) * i / 8 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const c0 = await page.evaluate(() => { const c = (window as any).__mh; return c.view(); });
    // pan
    await sw(cv.x + cv.w * 0.7, cv.y + cv.h * 0.5, cv.x + cv.w * 0.4, cv.y + cv.h * 0.5);
    await sleep(300);
    // pinch
    const pinch = async () => {
      const cx = cv.x + cv.w / 2, cy = cv.y + cv.h / 2;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: cx - 30, y: cy, id: 1 }, { x: cx + 30, y: cy, id: 2 }] });
      for (let i = 1; i <= 8; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: cx - 30 - i * 12, y: cy, id: 1 }, { x: cx + 30 + i * 12, y: cy, id: 2 }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    const zb = await page.evaluate(() => (window as any).__mh.zoom());
    await pinch(); await sleep(300);
    const za = await page.evaluate(() => (window as any).__mh.zoom());
    m.touchCam = { zoomBefore: zb, zoomAfterPinch: za, viewBefore: c0 };
    await shot("10-after-pan-pinch");
  }
  // wait for debrief
  if (!(await waitText("回炉", 120000))) { await page.keyboard.press("3"); await tapText("提前收兵", ".cmd"); await waitText("回炉", 40000); }
  await sleep(500); await shot("11-debrief");
  await tapText("回炉"); await page.waitForSelector(".base", { timeout: 20000 }); await sleep(500); await shot("12-furnace");
  await tapText("开始批量训练");
  const gotRep = await waitText("批次训练报告", 60000); m.reportShown = gotRep; await sleep(600); await shot("13-report");
  // scroll test for report
  m.reportScroll = await page.evaluate(() => { const e = document.querySelector(".report-body, .report") as HTMLElement | null; return e ? { sh: e.scrollHeight, ch: e.clientHeight } : null; });
  // save first
  const saved = await page.evaluate(() => Array.from(document.querySelectorAll("button")).map((b) => (b.textContent ?? "").trim()).filter(Boolean).slice(0, 20));
  m.reportButtons = saved;
  await page.evaluate(() => { const d = (window as any).__mhDebug; d.unlockAll(); d.base("workshop"); });
  await sleep(600); await shot("14-workshop");
  await page.evaluate(() => (window as any).__mhDebug.base("samples")); await sleep(400); await shot("15-samples-empty");
  await page.evaluate(() => (window as any).__mhDebug.base("archive")); await sleep(400); await shot("16-archive");
  await page.evaluate(() => (window as any).__mhDebug.base("lab")); await sleep(400); await shot("17-lab");
  await page.evaluate(() => (window as any).__mhDebug.base("bestiary")); await sleep(400); await shot("18-bestiary");
  await page.evaluate(() => (window as any).__mhDebug.populate());
  await page.evaluate(() => (window as any).__mhDebug.base("reports")); await sleep(500); await shot("19-reports");
  await page.evaluate(() => (window as any).__mhDebug.base("workshop")); await sleep(500); await shot("20-workshop-populated");
  await page.evaluate(() => { const b = document.getElementById("settings-btn"); (b as HTMLElement | null)?.click(); }); await sleep(400); await shot("21-settings");
  await page.evaluate(() => { const b = document.getElementById("settings-btn"); (b as HTMLElement | null)?.click(); });
  // late battle with boss
  await page.evaluate(() => { const d = (window as any).__mhDebug; d.unlockAll(); d.stage("queen-nest", "armor"); });
  await sleep(6000); await shot("22-boss-battle");
  metrics[name] = m;
  metrics[name].errors = [...new Set(errs)].slice(0, 20);
  await browser.close();
}
(async () => {
  for (const n of Object.keys(profiles)) { if (only && only !== n) continue; try { await run(n); } catch (e) { log.push(`[${n}] FAILED ${e}`); } }
  writeFileSync(`${OUT}/metrics${only ? "-" + only : ""}.json`, JSON.stringify({ metrics, log }, null, 1));
  console.log(JSON.stringify({ log }, null, 1));
})();
