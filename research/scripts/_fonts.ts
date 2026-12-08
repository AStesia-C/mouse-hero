import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 800 });
  await page.setRequestInterception(true);
  page.on("request", async (r) => { if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) { await sleep(8000); r.abort("timedout").catch(() => {}); } else r.continue(); });
  const t0 = Date.now();
  await page.goto("http://127.0.0.1:5233/", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 60000 });
  console.log("title interactive after ms (fonts hang 8s):", Date.now() - t0);
  await page.screenshot({ path: "/workspace/mouse-hero/research/ux-shots/desktop-24-fonts-blocked.png" });
  const ff = await page.evaluate(() => getComputedStyle(document.body).fontFamily + " | h1: " + getComputedStyle(document.querySelector("h1")!).fontFamily);
  console.log(ff);
  await browser.close();
})();
