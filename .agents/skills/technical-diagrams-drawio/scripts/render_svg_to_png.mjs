/**
 * Kết xuất file SVG (hoặc toàn bộ *.svg trong thư mục) sang PNG sắc nét bằng Playwright.
 * Cách dùng:
 *   node render_svg_to_png.mjs <file_hoac_thu_muc_svg> <thu_muc_png_ra> [--scale=1.5]
 */

import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

function findPlaywrightCandidates() {
  const cwd = process.cwd();
  const scriptDir = path.dirname(fileURLToPath(import.meta.url));
  const candidates = ["playwright", path.resolve(cwd, "node_modules/playwright")];

  // Hỗ trợ monorepo (apps/*, packages/*) ở thư mục hiện tại
  for (const parent of ["apps", "packages"]) {
    const dir = path.join(cwd, parent);
    if (fs.existsSync(dir)) {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) {
          candidates.push(path.join(dir, entry.name, "node_modules/playwright"));
        }
      }
    }
  }

  // Duyệt ngược từ vị trí script lên gốc repo nếu chạy từ thư mục con
  let cur = scriptDir;
  for (let i = 0; i < 6; i++) {
    candidates.push(path.join(cur, "node_modules/playwright"));
    const next = path.dirname(cur);
    if (next === cur) break;
    cur = next;
  }

  return candidates;
}

function loadPlaywright() {
  for (const modPath of findPlaywrightCandidates()) {
    try {
      return require(modPath);
    } catch {
      // thử đường dẫn kế tiếp
    }
  }
  throw new Error("Không tìm thấy thư viện 'playwright' trong workspace hoặc môi trường Node hiện tại.");
}

async function launchBrowser(chromium) {
  for (const channel of ["msedge", "chrome", undefined]) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch {
      // thử trình duyệt kế tiếp
    }
  }
  throw new Error("Không thể khởi chạy Edge/Chrome hoặc Chromium của Playwright.");
}

async function main() {
  const args = process.argv.slice(2);
  const scaleArg = args.find((a) => a.startsWith("--scale="));
  const scale = scaleArg ? Number(scaleArg.split("=")[1]) : 1.5;
  const positional = args.filter((a) => !a.startsWith("--"));

  if (positional.length < 2) {
    console.error("Cách dùng: node render_svg_to_png.mjs <file_hoac_thu_muc_svg> <thu_muc_png_ra> [--scale=1.5]");
    process.exit(2);
  }

  const inputPath = path.resolve(positional[0]);
  const outDir = path.resolve(positional[1]);
  fs.mkdirSync(outDir, { recursive: true });

  const svgFiles = fs.statSync(inputPath).isDirectory()
    ? fs.readdirSync(inputPath).filter((f) => f.endsWith(".svg")).map((f) => path.join(inputPath, f))
    : [inputPath];

  if (!svgFiles.length) {
    console.error("Không tìm thấy file .svg nào.");
    process.exit(2);
  }

  const { chromium } = loadPlaywright();
  const browser = await launchBrowser(chromium);

  try {
    for (const svgFile of svgFiles) {
      const content = fs.readFileSync(svgFile, "utf8");
      const wMatch = content.match(/width="(\d+(?:\.\d+)?)"/);
      const hMatch = content.match(/height="(\d+(?:\.\d+)?)"/);
      const width = wMatch ? Math.ceil(Number(wMatch[1])) : 1400;
      const height = hMatch ? Math.ceil(Number(hMatch[1])) : 850;

      const page = await browser.newPage({
        viewport: { width, height },
        deviceScaleFactor: Number.isFinite(scale) && scale > 0 ? scale : 1.5,
      });
      await page.goto(pathToFileURL(svgFile).href);
      const outPng = path.join(outDir, `${path.basename(svgFile, ".svg")}.png`);
      await page.screenshot({ path: outPng });
      await page.close();
      console.log(`PNG_OK: ${outPng} (${width}x${height})`);
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
