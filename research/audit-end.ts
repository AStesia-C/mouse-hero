import puppeteer from "puppeteer-core";
const OUT = "/workspace/mouse-hero/research/shots";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox","--disable-gpu","--disable-dev-shm-usage","--window-size=1920,1080","--use-angle=swiftshader","--enable-unsafe-swiftshader"],
    defaultViewport: { width: 1920, height: 1080, deviceScaleFactor: 1 } });
  const page = await browser.newPage();
  await page.goto("http://127.0.0.1:5231/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn"); await sleep(1500);
  await page.evaluate(() => { (window as any).__mhDebug.unlockAll(); (window as any).__mhDebug.stage("iron-hill-rematch","armor"); });
  await page.waitForSelector(".hud");
  const mh = (f: string) => page.evaluate((f) => (window as any).__mh[f](), f);
  // fast-forward via 3x speed key if exists
  for (;;) { if ((await mh("outcome")) !== "running") break; await sleep(100); }
  const t0 = Date.now();
  for (let k = 0; k < 14; k++) { await page.screenshot({ path: `${OUT}/endseq-iron-${String(k).padStart(2,"0")}.png` }); console.log(k, Date.now()-t0, await page.evaluate(()=>!!document.querySelector(".overlay, .modal, .debrief, .report")), await mh("mice")); await sleep(120); }
  await browser.close();
}
main();
