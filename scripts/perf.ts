// Rendered FPS with a full swarm on screen (headless Chrome, software GL: a lower bound).
import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
// MH_URL picks the server (default dev on 5173); MH_MOBILE=1 measures an 844×390 @2x phone viewport.
const BASE = process.env.MH_URL ?? "http://127.0.0.1:5173/";
const MOBILE = process.env.MH_MOBILE === "1";
async function main() {
  const vp = MOBILE ? { width: 844, height: 390, deviceScaleFactor: 2, isMobile: true, hasTouch: true } : { width: 1600, height: 900 };
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--autoplay-policy=no-user-gesture-required", "--no-sandbox", "--disable-dev-shm-usage", `--window-size=${vp.width},${vp.height}`, "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    defaultViewport: vp });
  const page = await browser.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto(`${BASE}?debug`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn");
  await sleep(1000);
  // A real gesture so audio (and, from G1 on, the music scheduler) is running during the measurement.
  await page.mouse.click(4, 4);
  await sleep(300);
  for (const [stage, field] of [["queen-nest", "armor"], ["dusk-highland", "mixed"], ["ant-pass", "swarm"]] as const) {
    await page.evaluate((s, f) => { const d = (window as any).__mhDebug; d.unlockAll(); d.stage(s, f); }, stage, field);
    await sleep(4000);
    const r = await page.evaluate(`new Promise((res) => {
      let n = 0; const t0 = performance.now();
      const tick = () => { n++; if (performance.now() - t0 < 3000) requestAnimationFrame(tick); else res({ fps: n / 3, mice: window.__mh.mice(), enemies: window.__mh.enemies() }); };
      requestAnimationFrame(tick);
    })`);
    console.log(stage, JSON.stringify(r));
    if (stage === "queen-nest" && !process.env.MH_URL && !MOBILE) await page.screenshot({ path: "/workspace/mouse-hero/preview/30-anim-boss.png" });
  }
  console.log(errs.length ? errs.join("\n") : "no page errors");
  await browser.close();
}
main();
