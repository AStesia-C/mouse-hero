import puppeteer from "puppeteer-core";
import { writeFileSync } from "node:fs";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1280,800", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    defaultViewport: { width: 1280, height: 800 } });
  const page = await browser.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto("http://127.0.0.1:5233/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn"); await sleep(1000);
  const results: any[] = [];
  const cases: [string, string, number][] = [["iron-hill", "", 100], ["iron-hill", "", 250], ["iron-hill", "", 500], ["iron-hill", "", 1000], ["iron-hill", "", 1500], ["ant-pass", "swarm", 500]];
  for (const [stage, field, n] of cases) {
    await page.evaluate((s, f, n) => { const w = window as any; w.__mhN = n; const d = w.__mhDebug; d.unlockAll(); d.stage(s, f || undefined); }, stage, field, n);
    await sleep(3500);
    await page.evaluate(() => { (window as any).__perf = { sim: 0, sync: 0, haz: 0, n: 0, steps: 0, delta: 0, render: 0, frames: 0, updTotal: 0 }; });
    const r: any = await page.evaluate(`new Promise((res) => {
      let n = 0; const t0 = performance.now(); let worst = 0, last = t0;
      const tick = () => { const now = performance.now(); worst = Math.max(worst, now - last); last = now; n++; if (now - t0 < 6000) requestAnimationFrame(tick); else res({ fps: n / ((now - t0) / 1000), worst, mice: window.__mh.mice(), enemies: window.__mh.enemies(), P: window.__perf }); };
      requestAnimationFrame(tick);
    })`);
    const P = r.P; const f = P.n || 1;
    results.push({ stage, req: n, mice: r.mice, enemies: r.enemies, fps: +r.fps.toFixed(1), worstFrameMs: +r.worst.toFixed(0), perFrameMs: { update: +(P.updTotal / f).toFixed(2), simStep: +(P.sim / f).toFixed(2), stepsPerFrame: +(P.steps / f).toFixed(2), syncUnits: +(P.sync / f).toFixed(2), hazards: +(P.haz / f).toFixed(2), phaserRender: +(P.render / Math.max(1, P.frames)).toFixed(2), avgDelta: +(P.delta / f).toFixed(1) } });
    console.log(JSON.stringify(results[results.length - 1]));
  }
  // CDP CPU profile at 500
  await page.evaluate(() => { const w = window as any; w.__mhN = 500; const d = w.__mhDebug; d.unlockAll(); d.stage("iron-hill"); });
  await sleep(3000);
  const cdp = await page.createCDPSession();
  await cdp.send("Profiler.enable"); await cdp.send("Profiler.setSamplingInterval", { interval: 500 }); await cdp.send("Profiler.start");
  await sleep(6000);
  const { profile } = await cdp.send("Profiler.stop") as any;
  writeFileSync("/tmp/browser.cpuprofile", JSON.stringify(profile));
  await cdp.send("Performance.enable");
  const m = await cdp.send("Performance.getMetrics");
  writeFileSync("/tmp/perf-results.json", JSON.stringify({ results, errs, metrics: m.metrics }, null, 1));
  console.log("errors:", errs);
  await browser.close();
}
main();
