// Batch E previews: phone landscape + portrait battle HUD, pinch zoom, base screen on a phone.
// MH_TAG picks the file prefix (E-before / E1 / E2 ...).
import { mkdirSync } from "node:fs";
import puppeteer from "puppeteer-core";
const OUT = "/workspace/mouse-hero/preview";
mkdirSync(OUT, { recursive: true });
const TAG = process.env.MH_TAG ?? "E";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errors: string[] = [];
(async () => {
  const b = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, protocolTimeout: 300000, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
  for (const [name, vp] of [["land", { width: 844, height: 390 }], ["port", { width: 390, height: 844 }]] as const) {
    const p = await b.newPage();
    p.on("pageerror", (e) => errors.push(String(e)));
    await p.setViewport({ ...vp, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
    await p.goto("http://127.0.0.1:5173/?debug"); await p.waitForSelector("button.btn"); await sleep(800);
    await p.evaluate(`window.__mhDebug.unlockAll()`);
    await p.evaluate(`window.__mhDebug.stage("dusk-highland", "mixed")`);
    await sleep(2500);
    await p.screenshot({ path: `${OUT}/${TAG}-${name}-battle-early.png` });
    const z0 = await p.evaluate(`window.__mh.zoom()`);
    await p.evaluate(`window.__mhDebug.speed(2)`);
    await sleep(9000);
    await p.screenshot({ path: `${OUT}/${TAG}-${name}-battle-mid.png` });
    const z1 = await p.evaluate(`window.__mh.zoom()`);
    // Touch targets: smallest interactive control in the HUD.
    const small = await p.evaluate(`(() => [...document.querySelectorAll(".hud button, .settings-btn")].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return [e.className || e.tagName, Math.round(r.width), Math.round(r.height)]; }))()`);
    console.log(name, "zoom early", z0, "mid", z1, "controls", JSON.stringify(small));
    // Pinch out with two touch points around the centre.
    const cdp = await p.target().createCDPSession();
    const cx = vp.width / 2, cy = vp.height / 2;
    const tp = (d: number) => [{ x: cx - d, y: cy, id: 1 }, { x: cx + d, y: cy, id: 2 }];
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: tp(30) });
    for (let d = 30; d <= 120; d += 10) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: tp(d) }); await sleep(30); }
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await sleep(400);
    const z2 = await p.evaluate(`window.__mh.zoom()`);
    await p.screenshot({ path: `${OUT}/${TAG}-${name}-pinched.png` });
    console.log(name, "after pinch zoom", z2);
    await p.close();
  }
  await b.close();
  console.log(errors.length ? errors.join("\n") : "no page errors");
})();
