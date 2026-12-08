import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const [w, h, dpr] = [Number(process.argv[2] ?? 1280), Number(process.argv[3] ?? 800), Number(process.argv[4] ?? 1)];
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage(); await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr });
  await page.goto("http://127.0.0.1:5233/?debug", { waitUntil: "domcontentloaded" }); await page.waitForSelector("button.btn"); await sleep(800);
  await page.evaluate(() => { const x = window as any; x.__mhN = 500; x.__mhDebug.unlockAll(); x.__mhDebug.stage("iron-hill"); });
  await sleep(3000);
  const fps = async (label: string) => { await sleep(500); const r: any = await page.evaluate(`new Promise((res)=>{let n=0;const t0=performance.now();const tick=()=>{n++;if(performance.now()-t0<4000)requestAnimationFrame(tick);else res(n/4)};requestAnimationFrame(tick)})`); console.log(w + "x" + h + "@" + dpr, label.padEnd(34), r.toFixed(1), "fps"); };
  await fps("baseline");
  await page.addStyleTag({ content: "*{backdrop-filter:none !important}" }); await fps("no backdrop-filter");
  await page.addStyleTag({ content: "#ui-root{display:none !important}" }); await fps("ui-root hidden (canvas only)");
  await page.evaluate(() => { document.querySelector("canvas")!.style.visibility = "hidden"; }); await fps("canvas hidden (sim+JS only)");
  await browser.close();
})();
