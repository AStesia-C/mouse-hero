import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage(); await page.setViewport({ width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  await page.goto("http://127.0.0.1:5233/?debug", { waitUntil: "domcontentloaded" }); await page.waitForSelector("button.btn"); await sleep(800);
  await page.evaluate(() => { const x = window as any; x.__mhDebug.unlockAll(); x.__mhDebug.stage("iron-hill"); });
  await sleep(3000);
  await page.evaluate(() => (window as any).__mh.focus(600, 500, 1.0));
  const cdp = await page.createCDPSession();
  const view = () => page.evaluate(() => (window as any).__mh.view());
  console.log("start", JSON.stringify(await view()));
  // One-finger drag
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 600, y: 200, id: 0 }] });
  for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 600 - i * 20, y: 200, id: 0 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(300); console.log("after 1-finger drag -200px:", JSON.stringify(await view()));
  // pinch out
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 400, y: 200, id: 1 }, { x: 460, y: 200, id: 2 }] });
  for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 400 - i * 15, y: 200, id: 1 }, { x: 460 + i * 15, y: 200, id: 2 }] });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await sleep(300); console.log("after pinch-out:", JSON.stringify(await view()));
  await page.screenshot({ path: "/workspace/mouse-hero/research/ux-shots/landscape-23-after-pinch.png" });
  // also double-tap-zoom/ page scale check
  console.log("visualViewport.scale", await page.evaluate(() => (window as any).visualViewport?.scale));
  console.log("touch-action body:", await page.evaluate(() => getComputedStyle(document.querySelector("canvas")!).touchAction + " / " + getComputedStyle(document.body).touchAction));
  await browser.close();
})();
