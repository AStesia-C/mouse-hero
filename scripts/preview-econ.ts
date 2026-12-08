// Batch C previews: branched facilities + cost curve, furnace course picker, report shortlist,
// debrief loot with the repeat discount.
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";

const OUT = "/workspace/mouse-hero/preview";
mkdirSync(OUT, { recursive: true });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];

async function main() {
  const browser = await puppeteer.launch({
    executablePath: "/usr/bin/google-chrome", headless: true,
    args: ["--no-sandbox", "--disable-dev-shm-usage", "--window-size=1600,900"],
    defaultViewport: { width: 1600, height: 900, deviceScaleFactor: 1 },
  });
  const page = await browser.newPage();
  page.on("pageerror", (e) => errors.push("pageerror: " + String(e)));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn", { timeout: 20000 });
  await sleep(1000);
  await page.evaluate(`window.__mhDebug.populate()`);
  await page.evaluate(`window.__mhDebug.base("lab")`);
  await sleep(700);
  await page.screenshot({ path: `${OUT}/C1-lab-branches.png` });
  console.log("lab:", await page.evaluate(`[...document.querySelectorAll(".fork, .facility")].slice(0,6).map(e=>e.innerText.replace(/\\n/g," / ")).join("\\n")`));
  await page.evaluate(`window.__mhDebug.base("furnace")`);
  await sleep(700);
  await page.screenshot({ path: `${OUT}/C2-furnace-course.png` });
  console.log("course:", await page.evaluate(`document.querySelector(".course")?.innerText`));
  await page.evaluate(`window.__mhDebug.report()`);
  await sleep(700);
  await page.screenshot({ path: `${OUT}/C3-report-shortlist.png` });
  console.log("shortlist:", await page.evaluate(`document.querySelector(".shortlist")?.innerText`));
  // Debrief after a repeat of a cleared node (ant-pass was cleared in populate).
  await page.evaluate(`window.__mhDebug.stage("ant-pass", "swarm")`);
  await page.evaluate(`window.__mhDebug.speed(3)`);
  await page.waitForSelector(".finale", { timeout: 200000 });
  await sleep(500);
  await page.click(".finale");
  await page.waitForSelector(".shade.after-battle", { timeout: 5000 });
  await sleep(600);
  await page.screenshot({ path: `${OUT}/C4-debrief-repeat.png` });
  console.log("debrief:", await page.evaluate(`document.querySelector(".shade.after-battle")?.innerText`));
  await browser.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
}
main().catch((e) => { console.error(e); process.exit(1); });
