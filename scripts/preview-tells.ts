// Batch G2 previews: crab sweep tell and queen stomp tell, caught while they are on screen.
import puppeteer from "puppeteer-core";
const OUT = "/workspace/mouse-hero/preview";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];
(async () => {
  const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, protocolTimeout: 300000, args: ["--no-sandbox", "--disable-dev-shm-usage"], defaultViewport: { width: 1600, height: 900 } });
  const p = await b.newPage();
  p.on("pageerror", (e) => errors.push(String(e)));
  await p.goto("http://127.0.0.1:5173/?debug"); await p.waitForSelector("button.btn"); await sleep(800);
  await p.evaluate(`window.__mhDebug.unlockAll()`);
  for (const [stage, field, kind, shot] of [["crab-estuary", "large", "crab", "G2-crab-tell"], ["queen-nest", "armor", "queen", "G3-queen-tell"]]) {
    await p.evaluate(`window.__mhDebug.stage("${stage}", "${field}")`);
    let got = false;
    for (let i = 0; i < 600 && !got; i++) {
      const t = await p.evaluate(`window.__mh.tell()`) as { kind: string; x: number; y: number } | null;
      if (t && t.kind === kind) {
        await p.evaluate(`window.__mh.focus(${t.x}, ${t.y}, 1.5)`);
        await sleep(30);
        const t2 = await p.evaluate(`window.__mh.tell()`);
        if (t2) { await p.screenshot({ path: `${OUT}/${shot}.png` }); got = true; }
      }
      await sleep(40);
    }
    console.log(shot, got ? "captured" : "not seen");
  }
  await b.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
})();
