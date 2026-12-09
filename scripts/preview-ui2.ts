// Batch H2/H3 previews: desktop 1280x800 + phone portrait 390x844 for all base tabs, battle, title.
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
const OUT = process.argv[2] || "/workspace/mouse-hero/preview/ui-after4";
const PORT = process.argv[3] || "5173";
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];
async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage"],
    defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  const dbg = (fn: string, ...args: unknown[]) =>
    page.evaluate((f, a) => (window as any).__mhDebug[f](...a), fn, args);
  const shot = async (n: string) => { await page.screenshot({ path: `${OUT}/${n}.png` }); console.log("shot", n); };

  const views: [number, number, string][] = [[1280, 800, "desk"], [390, 844, "phone"]];
  for (const [w, h, tag] of views) {
    await page.setViewport({ width: w, height: h, deviceScaleFactor: tag === "phone" ? 2 : 1 });
    await page.goto(`http://127.0.0.1:${PORT}/?debug`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("button.btn", { timeout: 20000 });
    await sleep(900);
    await shot(`${tag}-title`);
    await dbg("populate");
    for (const tab of ["samples", "furnace", "archive", "workshop", "lab", "bestiary"]) {
      await dbg("base", tab);
      await sleep(700);
      await shot(`${tag}-${tab}`);
    }
    await dbg("base", "workshop");
    await sleep(300);
    const sc = async () => page.evaluate(() => { for (const sel of [".work", ".base-body"]) { const w = document.querySelector(sel) as HTMLElement | null; if (w) w.scrollTop = w.scrollHeight; } });
    await sc();
    await sleep(1500);
    await shot(`${tag}-workshop-roster`);
    // scroll furnace to bottom to see sticky button
    await dbg("base", "furnace");
    await sleep(300);
    await sc();
    await sleep(300);
    await shot(`${tag}-furnace-bottom`);
    // battle
    await dbg("stage", "iron-hill-rematch");
    await sleep(3000);
    await shot(`${tag}-battle`);
    // debrief: retreat from the battle
    await page.evaluate(`(() => { const b = [...document.querySelectorAll("button")].find((x) => /提前收兵|收兵/.test(x.textContent || "")); if (b) b.click(); })()`);
    for (let i = 0; i < 40; i++) {
      await sleep(250);
      const text = String(await page.evaluate(`document.querySelector(".modal h2, .finale-big")?.textContent || ""`));
      if (text.includes("战报")) break;
      if (text.includes("收兵")) await page.evaluate(`(() => { const f = document.querySelector(".finale"); if (f) f.click(); })()`);
    }
    await sleep(400);
    await shot(`${tag}-debrief`);
  }
  await browser.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
}
main().catch((e) => { console.error(e); process.exit(1); });
