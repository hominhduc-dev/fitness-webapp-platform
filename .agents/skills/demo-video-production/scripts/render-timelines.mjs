import { chromium } from "playwright";
import fs from "node:fs";
import path from "node:path";

const BASE = process.env.DEMO_WORK_DIR ?? "./demo-work";
const SYNC_JSON = path.join(BASE, "timeline-synced.json");
const OUT_DIR = path.join(BASE, "frames", "timelines");
fs.mkdirSync(OUT_DIR, { recursive: true });

const plan = JSON.parse(fs.readFileSync(SYNC_JSON, "utf-8"));

function hexToRgba(hex, a) {
  const c = hex.replace("#", "");
  const r = parseInt(c.slice(0, 2), 16);
  const g = parseInt(c.slice(2, 4), 16);
  const b = parseInt(c.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

function renderTimelineHtml(scene, activeIdx) {
  const halo = hexToRgba(scene.accent, 0.28);
  const softBg = hexToRgba(scene.accent, 0.14);
  const borderGlow = hexToRgba(scene.accent, 0.5);

  const itemsHtml = scene.steps
    .map((st, i) => {
      const state = i < activeIdx ? "done" : i === activeIdx ? "active" : "upcoming";
      const isLast = i === scene.steps.length - 1;
      const dotHtml =
        state === "done"
          ? `<span class="tl-dot tl-dot-done" aria-hidden="true"></span>`
          : state === "active"
            ? `<span class="tl-dot tl-dot-loading" aria-hidden="true"></span>`
            : `<span class="tl-dot tl-dot-upcoming" aria-hidden="true"></span>`;
      const connHtml = isLast
        ? ""
        : `<span class="tl-connector ${i < activeIdx ? "tl-conn-done" : ""}" aria-hidden="true"></span>`;

      return `
        <li class="tl-item tl-${state}">
          <div class="tl-opposite"><time datetime="${st.iso_time}">${st.time_label}</time></div>
          <div class="tl-separator">${dotHtml}${connHtml}</div>
          <div class="tl-content ${state === "active" ? "tl-content-active" : ""}">
            <div class="tl-title">${st.label}</div>
            ${state === "active" ? `<div class="tl-detail">${st.detail}</div>` : ""}
          </div>
        </li>
      `;
    })
    .join("");

  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Be Vietnam Pro", "Segoe UI", system-ui, sans-serif; }
  body { width: 580px; height: 390px; background: transparent; display: flex; align-items: flex-end; justify-content: flex-start; }
  .card { width: 560px; padding: 14px 16px 14px 14px; border-radius: 18px; background: #0e1726; border: 1px solid rgba(255,255,255,0.22); box-shadow: 0 22px 52px rgba(0,0,0,0.65); color: #f8fafc; }
  .head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; padding-left: 6px; padding-bottom: 8px; border-bottom: 1px solid rgba(255,255,255,0.1); }
  .head-title { display: flex; align-items: center; gap: 8px; font-size: 12px; font-weight: 800; letter-spacing: 0.06em; color: #e2e8f0; }
  .head-pill { width: 8px; height: 8px; border-radius: 999px; background: ${scene.accent}; box-shadow: 0 0 0 3px ${halo}; }
  .head-step { font-size: 11px; font-weight: 700; color: #cbd5e1; background: rgba(255,255,255,0.08); padding: 2px 8px; border-radius: 999px; font-variant-numeric: tabular-nums; }
  ol.timeline { list-style: none; display: flex; flex-direction: column; }
  li.tl-item { display: grid; grid-template-columns: 48px 24px 1fr; align-items: stretch; }
  .tl-opposite { text-align: right; padding-right: 8px; padding-top: 2px; font-size: 11.5px; font-weight: 600; font-variant-numeric: tabular-nums; color: #64748b; }
  li.tl-done .tl-opposite { color: #94a3b8; }
  li.tl-active .tl-opposite { color: #f8fafc; font-weight: 700; }
  .tl-separator { display: flex; flex-direction: column; align-items: center; padding-top: 4px; }
  .tl-dot { border-radius: 999px; flex-shrink: 0; }
  .tl-dot-done { width: 11px; height: 11px; background: ${scene.accent}; border: 2px solid ${scene.accent}; }
  .tl-dot-loading { width: 13px; height: 13px; background: #0e1726; border: 2.5px solid ${scene.accent}; box-shadow: 0 0 0 4px ${halo}; }
  .tl-dot-upcoming { width: 10px; height: 10px; background: #0e1726; border: 1.5px solid #475569; }
  .tl-connector { width: 2px; flex: 1; min-height: 12px; margin: 3px 0; background: rgba(148,163,184,0.25); border-radius: 2px; }
  .tl-conn-done { background: ${scene.accent}; opacity: 0.75; }
  .tl-content { padding: 0 8px 9px 6px; border-radius: 10px; }
  li.tl-item:last-child .tl-content { padding-bottom: 2px; }
  .tl-content-active { background: ${softBg}; border: 1px solid ${borderGlow}; padding: 4px 10px 6px 10px; margin: -3px 0 6px 2px; }
  .tl-title { font-size: 13px; line-height: 1.3; font-weight: 500; color: #94a3b8; }
  li.tl-done .tl-title { color: #e2e8f0; }
  li.tl-active .tl-title { color: #ffffff; font-weight: 700; font-size: 13.5px; }
  .tl-detail { margin-top: 2px; font-size: 11px; font-weight: 500; color: #cbd5e1; }
</style></head><body>
  <div class="card">
    <div class="head"><div class="head-title"><span class="head-pill"></span><span>${scene.title}</span></div><div class="head-step">${activeIdx + 1}/${scene.steps.length}</div></div>
    <ol class="timeline">${itemsHtml}</ol>
  </div>
</body></html>`;
}

function renderTransitionSlideHtml(scene) {
  const halo = hexToRgba(scene.accent, 0.25);
  const softBg = hexToRgba(scene.accent, 0.16);
  const borderGlow = hexToRgba(scene.accent, 0.45);
  const itemsHtml = scene.steps
    .map((st, i) => {
      const isLast = i === scene.steps.length - 1;
      return `
        <li class="tl-item">
          <div class="tl-opposite"><time datetime="${st.iso_time}">${st.time_label}</time></div>
          <div class="tl-separator">
            <span class="tl-dot tl-dot-preview" aria-hidden="true"></span>
            ${isLast ? "" : `<span class="tl-connector" aria-hidden="true"></span>`}
          </div>
          <div class="tl-content"><div class="tl-title">${st.label}</div><div class="tl-detail">${st.detail}</div></div>
        </li>
      `;
    })
    .join("");

  return `<!doctype html>
<html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; font-family: "Be Vietnam Pro", "Segoe UI", system-ui, sans-serif; }
  body { width: 1920px; height: 1080px; color: #f8fafc; background: radial-gradient(circle at 80% 75%, ${halo} 0%, transparent 45%), radial-gradient(circle at 18% 25%, rgba(37,99,235,0.14) 0%, transparent 48%), linear-gradient(180deg, #0b1220 0%, #0e1726 100%); position: relative; overflow: hidden; display: flex; align-items: center; justify-content: center; }
  .grid { position: absolute; inset: 0; background-image: linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px); background-size: 40px 40px; }
  .wrap { position: relative; z-index: 1; width: 1580px; display: grid; grid-template-columns: 1fr 780px; gap: 72px; align-items: center; }
  .badge { display: inline-flex; align-items: center; gap: 10px; padding: 8px 18px; border-radius: 999px; background: ${softBg}; border: 1px solid ${borderGlow}; color: #fff; font-size: 16px; font-weight: 800; letter-spacing: 0.08em; }
  .dot-b { width: 10px; height: 10px; border-radius: 999px; background: ${scene.accent}; }
  h1 { margin-top: 26px; font-size: 60px; font-weight: 800; line-height: 1.12; letter-spacing: -0.02em; }
  .count-pill { margin-top: 24px; display: inline-flex; align-items: center; gap: 10px; padding: 12px 22px; border-radius: 14px; background: rgba(255,255,255,0.07); border: 1px solid rgba(255,255,255,0.14); font-size: 24px; font-weight: 700; color: #e2e8f0; }
  .card { background: rgba(14,23,38,0.96); border: 1px solid rgba(255,255,255,0.18); border-radius: 26px; padding: 30px 32px; box-shadow: 0 32px 72px rgba(0,0,0,0.55); }
  .card-head { font-size: 15px; font-weight: 800; letter-spacing: 0.08em; color: #94a3b8; margin-bottom: 22px; padding-bottom: 14px; border-bottom: 1px solid rgba(255,255,255,0.1); }
  ol.timeline { list-style: none; display: flex; flex-direction: column; }
  li.tl-item { display: grid; grid-template-columns: 74px 36px 1fr; align-items: stretch; }
  .tl-opposite { text-align: right; padding-right: 12px; padding-top: 3px; font-size: 15px; font-weight: 700; color: #94a3b8; font-variant-numeric: tabular-nums; }
  .tl-separator { display: flex; flex-direction: column; align-items: center; padding-top: 6px; }
  .tl-dot { border-radius: 999px; flex-shrink: 0; }
  .tl-dot-preview { width: 14px; height: 14px; background: #0e1726; border: 2.5px solid ${scene.accent}; }
  .tl-connector { width: 2px; flex: 1; min-height: 22px; margin: 5px 0; background: rgba(148,163,184,0.35); border-radius: 2px; }
  .tl-content { padding: 0 0 18px 10px; }
  li.tl-item:last-child .tl-content { padding-bottom: 0; }
  .tl-title { font-size: 20px; font-weight: 700; color: #f8fafc; line-height: 1.25; }
  .tl-detail { margin-top: 4px; font-size: 14px; color: #94a3b8; }
</style></head><body>
  <div class="grid"></div>
  <div class="wrap">
    <div><div class="badge"><span class="dot-b"></span><span>${scene.role_badge}</span></div><h1>${scene.role_name}</h1><div class="count-pill">${scene.count_label}</div></div>
    <div class="card"><div class="card-head">${scene.title}</div><ol class="timeline">${itemsHtml}</ol></div>
  </div>
</body></html>`;
}

const browser = await chromium.launch({ headless: true });
try {
  const tlPage = await browser.newPage({ viewport: { width: 580, height: 390 } });
  for (const sc of plan.scenes) {
    for (let i = 0; i < sc.steps.length; i++) {
      await tlPage.setContent(renderTimelineHtml(sc, i), { waitUntil: "load" });
      await tlPage.screenshot({ path: path.join(OUT_DIR, `${sc.key}-${i}.png`), omitBackground: true });
    }
  }
  await tlPage.close();

  const trPage = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  for (const sc of plan.scenes) {
    await trPage.setContent(renderTransitionSlideHtml(sc), { waitUntil: "load" });
    await trPage.screenshot({ path: path.join(OUT_DIR, sc.transition.img) });
  }
  await trPage.close();
} finally {
  await browser.close();
}
