// 배너 이미지를 뽑는다: node ads/free-saju/shot.mjs   (PLAYWRIGHT_PATH=playwright 패키지 폴더 — 이 저장소에 없을 때)
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || "playwright");
const browser = await chromium.launch();
for (const [s, w, h] of [["wide", 1200, 628], ["square", 1080, 1080]]) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 2 });
  await page.goto(`${pathToFileURL(path.join(HERE, "banner.html")).href}?s=${s}`);
  await page.evaluate(() => document.fonts.ready);
  const out = path.join(HERE, `free-saju-${w}x${h}.png`);
  await page.locator("#stage").screenshot({ path: out });
  console.log(out);
  await page.close();
}
await browser.close();
