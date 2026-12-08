// Batch B previews: hit feedback close-up, boss intro + bar, finale banners (victory / defeat / timeout).
import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const OUT = "/workspace/mouse-hero/preview";
async function main() {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1600,900", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    defaultViewport: { width: 1600, height: 900 } });
  const page = await browser.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn");
  await sleep(800);
  await page.evaluate(`window.__mhDebug.unlockAll()`);
  const stage = (id: string, field: string) => page.evaluate(`window.__mhDebug.stage(${JSON.stringify(id)}, ${JSON.stringify(field)})`);
  const waitT = async (t: number, max = 60000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < max) {
      const v = await page.evaluate(`window.__mh.time()`) as number;
      if (v >= t) return v;
      await sleep(200);
    }
    return -1;
  };

  // 1. Hit feedback on a crab (sparks, white blink, bar jolt).
  await stage("crab-estuary", "large");
  await waitT(9);
  for (let i = 0; i < 40; i++) {
    // Frame the crab that is taking bites (its health is dropping).
    const c = await page.evaluate(`window.__mh.enemyAt("crab")`) as { x: number; y: number; hp: number } | null;
    if (c) await page.evaluate(`window.__mh.focus(${c.x}, ${c.y}, 1.7)`);
    await sleep(250);
    if (c && c.hp < 0.92) break;
  }
  await page.screenshot({ path: `${OUT}/B1-hit-crab.png` });

  // 2. Boss intro (camera opens on the queen) and the boss bar.
  await stage("queen-nest", "armor");
  await sleep(700);
  await page.screenshot({ path: `${OUT}/B2-boss-intro.png` });
  await waitT(20);
  await page.screenshot({ path: `${OUT}/B3-boss-bar.png` });
  const phase = await page.evaluate(`document.querySelector("[data-hud=boss-phase]")?.textContent`);

  // 3. Victory finale.
  await stage("west-road", "mixed");
  await page.evaluate(`window.__mhDebug.speed(3)`);
  await page.waitForSelector(".finale", { timeout: 120000 });
  await sleep(900);
  await page.screenshot({ path: `${OUT}/B4-finale-victory.png` });
  const v = await page.evaluate(`document.querySelector(".finale")?.className + " | " + document.querySelector(".finale")?.innerText`);
  // Tap skips to the debrief.
  await page.click(".finale");
  await page.waitForSelector(".shade.after-battle", { timeout: 5000 });
  await sleep(500);
  await page.screenshot({ path: `${OUT}/B5-debrief-after.png` });

  // 4. Defeat finale (queen with a plain sword swarm usually falls).
  await stage("queen-nest", "armor");
  await page.evaluate(`window.__mhDebug.speed(3)`);
  await page.waitForSelector(".finale", { timeout: 240000 });
  await sleep(900);
  await page.screenshot({ path: `${OUT}/B6-finale-queen.png` });
  const q = await page.evaluate(`document.querySelector(".finale")?.className + " | " + document.querySelector(".finale")?.innerText`);

  // 5. Timeout finale (a sword swarm usually can't finish the estuary crabs in 100 s).
  await page.evaluate(`window.__mhDebug.speed(1)`);
  await stage("crab-estuary", "armor");
  await page.evaluate(`window.__mhDebug.speed(4)`);
  await page.waitForSelector(".finale", { timeout: 300000 });
  await sleep(900);
  await page.screenshot({ path: `${OUT}/B7-finale-timeout.png` });
  const t = await page.evaluate(`document.querySelector(".finale")?.className + " | " + document.querySelector(".finale")?.innerText`);
  await page.evaluate(`window.__mhDebug.speed(1)`);
  console.log({ phase, v, q, t });
  console.log(errs.length ? errs.join("\n") : "no page errors");
  await browser.close();
}
main();
