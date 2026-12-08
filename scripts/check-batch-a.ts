// Batch A checks in a real browser: save protection, export/import round trip, debug gating,
// short-screen report/debrief, background pause, crash page, prod build hygiene.
// Needs dev server on 5173 and `vite preview` of a fresh build on 5175.
import puppeteer, { type Page } from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const DEV = "http://127.0.0.1:5173/";
const PROD = "http://127.0.0.1:5175/";
const OUT = "/workspace/mouse-hero/preview";
const results: string[] = [];
const ok = (name: string, pass: boolean, info = "") => results.push(`${pass ? "PASS" : "FAIL"} ${name}${info ? " — " + info : ""}`);

async function fresh(page: Page, url: string, save?: string) {
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.evaluate((s) => { localStorage.clear(); if (s !== null) localStorage.setItem("mouse-hero-save", s); }, save ?? null);
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.waitForSelector(".overlay");
  await sleep(600);
}

async function main() {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.setViewport({ width: 1280, height: 800 });

  // 1. Broken JSON: backed up, alert shown, original untouched, no start button.
  const broken = '{"v":4,"c":{"cheese":120,"library":[';
  await fresh(page, DEV, broken);
  let st = await page.evaluate(() => ({ alert: !!document.querySelector(".save-alert:not(.soft)"), bak: localStorage.getItem("mouse-hero-save.bak"), main: localStorage.getItem("mouse-hero-save"), start: [...document.querySelectorAll("button")].some((b) => /开始计划|继续计划/.test(b.textContent ?? "")) }));
  await page.screenshot({ path: `${OUT}/A1-save-corrupt.png` });
  ok("corrupt save: alert", st.alert);
  ok("corrupt save: backup equals original", st.bak === broken);
  ok("corrupt save: original not overwritten", st.main === broken);
  ok("corrupt save: no start/continue until resolved", !st.start);

  // 2. Future version.
  await fresh(page, DEV, JSON.stringify({ v: 99, c: { cheese: 5 } }));
  st = await page.evaluate(() => ({ alert: document.querySelector(".save-alert")?.textContent ?? "", main: localStorage.getItem("mouse-hero-save") })) as never;
  ok("future save: refused", /更新的版本/.test((st as unknown as { alert: string }).alert));

  // 3. Repairable values.
  await fresh(page, DEV, JSON.stringify({ v: 4, c: { cheese: "abc", library: [null], flags: { firstBattleDone: true } } }));
  const soft = await page.evaluate(() => document.querySelector(".save-alert.soft")?.textContent ?? "");
  ok("repairable save: soft note", /已按默认值修复/.test(soft), soft);

  // 4. Mid-campaign save: round trip through serialize/parse is lossless.
  await fresh(page, DEV + "?debug");
  await page.evaluate(() => (window as any).__mhDebug.populate());
  const rt = await page.evaluate(`(async () => {
    const mod = await import("/src/app/state.ts");
    const text = window.__mhDebug.saveText();
    const r = mod.parseSave(text);
    if (r.kind !== "ok") return { kind: r.kind };
    // Nothing the save had may disappear (normalisation may only add), and a second pass changes nothing.
    const lost = [];
    const walk = (a, b, path) => {
      if (a === b || a === undefined) return;
      if (b === undefined) { lost.push(path); return; }
      if (a && typeof a === "object") { for (const k of Object.keys(a)) walk(a[k], b[k], path + "." + k); return; }
      if (a !== b) lost.push(path);
    };
    const p1 = JSON.parse(JSON.stringify(r.campaign));
    const orig = JSON.parse(text).c;
    for (const k of Object.keys(orig)) if (!Array.isArray(orig[k])) walk(orig[k], p1[k], k);
    for (const k of Object.keys(orig)) if (Array.isArray(orig[k])) for (const v of orig[k]) if (!JSON.stringify(p1[k]).includes(JSON.stringify(v).slice(0, 60))) lost.push(k);
    const r2 = mod.parseSave(mod.serializeCampaign(r.campaign));
    const canon = (x) => JSON.stringify(x, (k, v) => v && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).filter(([, y]) => y !== undefined).sort(([a], [b]) => a < b ? -1 : 1)) : v);
    return { kind: r.kind, lost: lost.slice(0, 5), stable: r2.kind === "ok" && canon(r2.campaign) === canon(r.campaign), repaired: r.repaired, len: text.length };
  })()`) as { kind: string; lost?: string[]; stable?: boolean; repaired?: number; len?: number };
  ok("round trip of populated save", rt.kind === "ok" && rt.lost!.length === 0 && rt.stable === true && rt.repaired === 0, JSON.stringify(rt));

  // 5. Report on a landscape phone: scrollable, buttons visible.
  await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.evaluate(() => (window as any).__mhDebug.report());
  await sleep(500);
  const rep = await page.evaluate(() => {
    const b = document.querySelector(".report-body") as HTMLElement;
    const act = document.querySelector(".report-actions button") as HTMLElement;
    const r = act?.getBoundingClientRect();
    b.scrollTop = b.scrollHeight;
    return { sh: b.scrollHeight, ch: b.clientHeight, scrollable: getComputedStyle(b).overflowY, btnBottom: r ? r.bottom : -1, vh: innerHeight };
  });
  await page.evaluate(() => { (document.querySelector(".report-body") as HTMLElement).scrollTop = 0; });
  await page.screenshot({ path: `${OUT}/A2-report-landscape.png` });
  ok("landscape report: body scrolls", rep.scrollable === "auto" && rep.sh > rep.ch, `${rep.sh}/${rep.ch}`);
  ok("landscape report: action button on screen", rep.btnBottom > 0 && rep.btnBottom <= rep.vh, `bottom ${rep.btnBottom} / ${rep.vh}`);

  // 6. Debrief on landscape: decision button reachable without scrolling.
  await page.evaluate(() => { const d = (window as any).__mhDebug; d.stage("west-road", "mixed"); d.speed(4); });
  await page.waitForSelector(".modal-actions", { timeout: 90000 });
  await sleep(600);
  const deb = await page.evaluate(() => {
    const m = document.querySelector(".modal") as HTMLElement;
    const b = document.querySelector(".modal-actions button") as HTMLElement;
    return { sh: m.scrollHeight, ch: m.clientHeight, btnBottom: b.getBoundingClientRect().bottom, vh: innerHeight };
  });
  await page.screenshot({ path: `${OUT}/A3-debrief-landscape.png` });
  ok("landscape debrief: button on screen", deb.btnBottom > 0 && deb.btnBottom <= deb.vh, JSON.stringify(deb));

  // 7. Battle: no debug panel without ?debug, background pause, no right strip.
  await page.setViewport({ width: 1600, height: 900 });
  await page.evaluate(() => (window as any).__mhDebug.stage("spore-watch", "mixed"));
  await sleep(2500);
  const hasDbgWithFlag = await page.evaluate(() => !!document.querySelector(".debug"));
  ok("debug panel present with ?debug", hasDbgWithFlag);
  const t0 = await page.evaluate(() => (window as any).__mh.time());
  await page.evaluate(`Object.defineProperty(document, "hidden", { configurable: true, get() { return true; } }); document.dispatchEvent(new Event("visibilitychange"));`);
  await sleep(1500);
  const t1 = await page.evaluate(() => (window as any).__mh.time());
  await page.evaluate(`Object.defineProperty(document, "hidden", { configurable: true, get() { return false; } }); document.dispatchEvent(new Event("visibilitychange"));`);
  await sleep(1200);
  const t2 = await page.evaluate(() => (window as any).__mh.time());
  ok("hidden tab freezes the battle", Math.abs(t1 - t0) < 0.3 && t2 > t1 + 0.1, `t ${t0.toFixed(2)} → ${t1.toFixed(2)} → ${t2.toFixed(2)}`);
  const v = await page.evaluate(() => (window as any).__mh.view());
  await page.screenshot({ path: `${OUT}/A4-battle-fullbleed.png` });
  // Right edge strip: sample the right-most canvas column; bare background is #1a1410.
  const strip = await page.evaluate(() => {
    const c = document.querySelector("canvas") as HTMLCanvasElement;
    const g = document.createElement("canvas"); g.width = c.width; g.height = c.height;
    const x = g.getContext("2d")!; x.drawImage(c, 0, 0);
    let bare = 0;
    for (let y = 0; y < c.height; y += 20) {
      const d = x.getImageData(c.width - 3, y, 1, 1).data;
      if (Math.abs(d[0]! - 0x1a) < 6 && Math.abs(d[1]! - 0x14) < 6 && Math.abs(d[2]! - 0x10) < 6) bare++;
    }
    return { bare, samples: Math.ceil(c.height / 20) };
  });
  ok("no bare strip at right edge", strip.bare === 0, `${strip.bare}/${strip.samples} bare samples, zoom ${v.zoom}`);

  // 8. Crash page.
  await page.evaluate(() => (window as any).__mhCrash("测试：手动触发的错误"));
  await sleep(300);
  const crash = await page.evaluate(() => !!document.querySelector(".crash"));
  await page.screenshot({ path: `${OUT}/A5-crash-page.png` });
  ok("crash page shows", crash);
  await page.evaluate(() => { document.querySelector(".crash")?.remove(); });

  // 9. Production build: no __mh, no debug panel, no Google Fonts, no sourcemap link.
  const reqs: string[] = [];
  const p2 = await browser.newPage();
  p2.on("request", (r) => reqs.push(r.url()));
  await p2.setViewport({ width: 1280, height: 800 });
  await p2.goto(PROD, { waitUntil: "networkidle0" });
  await p2.evaluate(() => localStorage.clear());
  await p2.goto(PROD, { waitUntil: "networkidle0" });
  await sleep(800);
  await p2.screenshot({ path: `${OUT}/A6-title-prod.png` });
  const clickText = async (re: string) => p2.evaluate((r) => { const b = [...document.querySelectorAll("button")].find((x) => new RegExp(r).test(x.textContent ?? "")); (b as HTMLElement | undefined)?.click(); return !!b; }, re);
  await clickText("开始计划");
  await sleep(400);
  await clickText("跳过说明");
  await sleep(3000);
  const prod = await p2.evaluate(() => ({ mh: typeof (window as any).__mh, dbg: !!document.querySelector(".debug"), hud: !!document.querySelector(".hud") }));
  await p2.screenshot({ path: `${OUT}/A7-first-battle-prod.png` });
  ok("prod: in battle", prod.hud);
  ok("prod: window.__mh absent", prod.mh === "undefined", prod.mh);
  ok("prod: no debug panel", !prod.dbg);
  ok("prod: no Google Fonts request", !reqs.some((u) => /fonts\.(googleapis|gstatic)/.test(u)));
  ok("prod: no .map request", !reqs.some((u) => u.endsWith(".map")));
  ok("prod: title font self-hosted", reqs.some((u) => u.includes("zcool-xiaowei-subset.woff2")));

  ok("no page errors", errs.length === 0, errs.join(" | "));
  console.log(results.join("\n"));
  await browser.close();
}
main();
