import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage(); await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const cdp = await page.createCDPSession();
  await cdp.send("Emulation.setCPUThrottlingRate", { rate: 4 });
  const t0 = Date.now();
  await page.goto("http://127.0.0.1:5233/?debug", { waitUntil: "domcontentloaded" }); await page.waitForSelector("button.btn");
  console.log("4x CPU: title interactive ms", Date.now() - t0);
  await sleep(1000);
  for (const n of [250, 500, 1000]) {
    await page.evaluate((n) => { const x = window as any; x.__mhN = n; x.__mhDebug.unlockAll(); x.__mhDebug.stage("iron-hill"); }, n);
    await sleep(3500);
    await page.evaluate(() => { (window as any).__perf = { sim: 0, sync: 0, haz: 0, n: 0, steps: 0, delta: 0, render: 0, frames: 0, updTotal: 0 }; });
    const r: any = await page.evaluate(`new Promise((res)=>{let n=0;const t0=performance.now();const tick=()=>{n++;if(performance.now()-t0<5000)requestAnimationFrame(tick);else res({fps:n/5,P:window.__perf})};requestAnimationFrame(tick)})`);
    const P = r.P, f = P.n || 1;
    console.log(`4x CPU 844x390@2 n=${n}: fps=${r.fps.toFixed(1)} update=${(P.updTotal / f).toFixed(1)}ms sim=${(P.sim / f).toFixed(1)}ms steps/frame=${(P.steps / f).toFixed(2)} sync=${(P.sync / f).toFixed(1)}ms phaserRender=${(P.render / Math.max(1, P.frames)).toFixed(1)}ms`);
  }
  await browser.close();
})();
