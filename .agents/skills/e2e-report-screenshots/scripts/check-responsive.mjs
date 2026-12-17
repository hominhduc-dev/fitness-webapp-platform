/**
 * Kiểm tra tràn ngang mọi route ở nhiều khổ màn hình (360, 768, 1024, 1440 px).
 * Chạy: APP_URL=http://localhost:3000 node check-responsive.mjs
 * Tuỳ chọn: SIZES=360,768 SHOTS=1 SHOT_DIR=./screenshots
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const W = process.env.APP_URL ?? "http://localhost:3000";
const ROUTES = (process.env.ROUTES ?? "/").split(",").map((s) => s.trim()).filter(Boolean);
const SIZES = (process.env.SIZES ?? "360,768,1024,1440").split(",").map(Number);
const shots = process.env.SHOTS === "1";
const shotDir = process.env.SHOT_DIR ?? "./tmp-shots";
if (shots) fs.mkdirSync(shotDir, { recursive: true });

const b = await chromium.launch();
const report = [];
for (const w of SIZES) {
  const ctx = await b.newContext({ viewport: { width: w, height: w < 500 ? 780 : 900 } });
  const p = await ctx.newPage();
  for (const r of ROUTES) {
    await p.goto(W + r, { waitUntil: "networkidle" }).catch(() => {});
    await p.waitForTimeout(250);
    const res = await p.evaluate(() => {
      const vw = document.documentElement.clientWidth;
      const sw = document.documentElement.scrollWidth;
      const off = [];
      for (const el of document.querySelectorAll("body *")) {
        const rc = el.getBoundingClientRect();
        if (rc.width === 0) continue;
        let q = el.parentElement;
        let scroller = false;
        while (q && q !== document.body) {
          const o = getComputedStyle(q).overflowX;
          if (o === "auto" || o === "scroll" || o === "hidden") {
            scroller = true;
            break;
          }
          q = q.parentElement;
        }
        if (!scroller && rc.right > vw + 1) off.push(`${el.tagName.toLowerCase()}.${String(el.className).slice(0, 60)} -> ${Math.round(rc.right)}`);
      }
      return { vw, sw, off: off.slice(0, 4), n: off.length };
    });
    const bad = res.sw > res.vw + 1 || res.n > 0;
    if (bad) report.push(`${w}px ${r}: scrollWidth ${res.sw}/${res.vw}, ${res.n} overflowing\n    ${res.off.join("\n    ")}`);
    if (shots) await p.screenshot({ path: path.join(shotDir, `${w}${r.replaceAll("/", "_") || "_root"}.png`), fullPage: false });
  }
  await ctx.close();
}
console.log(report.length ? report.join("\n") : "No horizontal overflow detected");
await b.close();
