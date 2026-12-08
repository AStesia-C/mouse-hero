// Batch G1 check: after a click the music runs, switches mood with the screen, and heats up in a fight.
import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"], defaultViewport: { width: 1280, height: 720 } });
  const p = await b.newPage();
  const errs: string[] = [];
  p.on("pageerror", (e) => errs.push(String(e)));
  await p.goto("http://127.0.0.1:5173/?debug"); await p.waitForSelector("button.btn"); await sleep(600);
  await p.mouse.click(5, 5);
  await sleep(1500);
  console.log("title", JSON.stringify(await p.evaluate(`window.__mhDebug.music()`)));
  await p.evaluate(`window.__mhDebug.unlockAll()`);
  await p.evaluate(`window.__mhDebug.stage("ant-pass", "swarm")`);
  await sleep(9000);
  console.log("battle", JSON.stringify(await p.evaluate(`window.__mhDebug.music()`)));
  await p.evaluate(`window.__mhDebug.base("lab")`);
  await sleep(1500);
  console.log("base", JSON.stringify(await p.evaluate(`window.__mhDebug.music()`)));
  await p.click("#settings-btn"); await sleep(400);
  await p.screenshot({ path: "/workspace/mouse-hero/preview/G1-settings-music.png" });
  await b.close();
  console.log(errs.length ? errs.join("\n") : "no page errors");
})();
