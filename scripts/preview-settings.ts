import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function main() {
  const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--disable-gpu", "--autoplay-policy=no-user-gesture-required"], defaultViewport: { width: 1920, height: 1080 } });
  const page = await b.newPage();
  const errs: string[] = [];
  page.on("pageerror", (e) => errs.push(String(e)));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await page.goto("http://127.0.0.1:5173/?debug", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("button.btn"); await sleep(1000);
  await page.click("#settings-btn"); await sleep(200);
  await page.evaluate(`(() => { const d = window.__mhDebug; d.unlockAll(); d.stage("bomb-greenhouse", "blast"); })()`);
  await sleep(9000);
  await page.screenshot({ path: "/workspace/mouse-hero/preview/33-settings-battle.png" });
  await page.keyboard.press("m"); await sleep(200);
  console.log("btn:", await page.$eval("#settings-btn", (e) => e.textContent));
  console.log(errs.length ? errs.join("\n") : "no page errors");
  await b.close();
}
main();
