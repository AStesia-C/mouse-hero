import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
import type { Page } from "puppeteer-core";

const OUT = "/workspace/mouse-hero/preview";
mkdirSync(OUT, { recursive: true });
const W = 1920;
const H = 1080;
const errors: string[] = [];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function simTime(page: Page): Promise<number> {
  return page.evaluate(() => (window as unknown as { __mh?: { time: () => number } }).__mh?.time() ?? 0);
}
async function waitT(page: Page, t: number, timeout = 90000): Promise<number> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const now = await simTime(page);
    if (now >= t) return now;
    await sleep(120);
  }
  return simTime(page);
}

const SHOTS: [string, string | undefined, number, string][] = (process.env.SHOTS ?? "")
  ? JSON.parse(process.env.SHOTS!)
  : [
      ["bomb-greenhouse", "blast", 11, "10-bomb-kite"],
      ["bomb-greenhouse", undefined, 11, "10b-bomb-stock"],
      ["crab-estuary", "large", 24, "11-crab-ring"],
      ["ant-pass", "swarm", 9, "12-ant-pass"],
      ["spore-watch", "structure", 12, "13-siege"],
      ["queen-nest", "armor", 22, "14-boss"],
      ["dusk-highland", "mixed", 12, "15-highland"],
      ["catch-pasture", undefined, 6, "16-shallows"],
    ];

async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome",
    headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage", `--window-size=${W},${H}`],
    defaultViewport: { width: W, height: H, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push("console: " + m.text());
  });
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(1200);
  if (!process.env.SKIP_MAP) {
    await page.evaluate(() => {
      const d = (window as unknown as { __mhDebug: Record<string, (...a: unknown[]) => void> }).__mhDebug;
      d.unlockAll!();
      d.base!("workshop", "crab-estuary");
    });
    await sleep(800);
    await page.evaluate(() => document.querySelector(".map-board")?.scrollIntoView({ block: "center" }));
    await sleep(300);
    await page.screenshot({ path: `${OUT}/09-map.png` });
    console.log("wrote 09-map.png");
  }
  for (const [id, field, t, name] of SHOTS) {
    await page.evaluate(
      (id, field) => {
        const d = (window as unknown as { __mhDebug: Record<string, (...a: unknown[]) => void> }).__mhDebug;
        d.stage!(id, field);
      },
      id,
      field ?? null,
    );
    await page.waitForSelector(".hud", { timeout: 20000 });
    const got = await waitT(page, t);
    await page.screenshot({ path: `${OUT}/${name}.png` });
    const info = await page.evaluate(() => {
      const mh = (window as unknown as { __mh: { mice: () => number; enemies: () => number; outcome: () => string } }).__mh;
      return `${mh.mice()} mice, ${mh.enemies()} enemies, ${mh.outcome()}`;
    });
    console.log(`wrote ${name}.png at t=${got.toFixed(1)} (${info})`);
  }
  if (errors.length) console.log("ERRORS:\n" + errors.join("\n"));
  else console.log("no page errors");
  await browser.close();
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
