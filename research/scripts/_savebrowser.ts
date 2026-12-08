import puppeteer from "puppeteer-core";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const browser = await puppeteer.launch({ executablePath: "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"] });
  const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 800 });
  const errs: string[] = []; page.on("pageerror", (e) => errs.push(String(e))); page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  await page.goto("http://127.0.0.1:5233/?debug", { waitUntil: "domcontentloaded" }); await page.waitForSelector("button.btn");
  const cases: Record<string, string> = {
    "garbage-json": "{not json",
    "library-null-item": JSON.stringify({ v: 4, c: { library: [null], flags: { firstBattleDone: true } } }),
    "library-string": JSON.stringify({ v: 4, c: { library: "abc" } }),
    "future-version": JSON.stringify({ v: 99, c: { cheese: 7, flags: { firstBattleDone: true, firstTrainDone: true, rematchDone: true } } }),
    "cheese-NaN-string": JSON.stringify({ v: 4, c: { cheese: "abc", flags: { firstBattleDone: true, firstTrainDone: true } } }),
    "v1-minimal": JSON.stringify({ v: 1, c: { cheese: 50, flags: { firstBattleDone: true } } }),
  };
  for (const [k, raw] of Object.entries(cases)) {
    errs.length = 0;
    await page.evaluate((r) => { localStorage.clear(); localStorage.setItem("mouse-hero-save", r); }, raw);
    await page.reload({ waitUntil: "domcontentloaded" }); await page.waitForSelector("button.btn"); await sleep(600);
    const btn = await page.evaluate(() => Array.from(document.querySelectorAll("button.btn")).map((b) => b.textContent).join("|"));
    // click through to base if continue
    let base = "n/a";
    if (/继续计划/.test(btn)) { await page.evaluate(() => (Array.from(document.querySelectorAll("button.btn")).find((b) => /继续计划/.test(b.textContent ?? "")) as HTMLElement).click()); await sleep(600); base = await page.evaluate(() => document.querySelector(".top, header, .base-head")?.textContent?.slice(0, 60) ?? document.body.innerText.slice(0, 80).replace(/\n/g, " ")); }
    const after = await page.evaluate(() => (localStorage.getItem("mouse-hero-save") ?? "").slice(0, 60));
    console.log(k.padEnd(20), "title buttons:", btn, "| base:", base, "| errs:", errs.slice(0, 2).join(" ; ") || "none", "| save-after:", after);
  }
  await browser.close();
})();
