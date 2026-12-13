// 당근 이미지 소재를 PNG 로 뽑는다: node ads/daangn-image/build.mjs
// card.html 을 크롬(화면 없이)으로 열어 1080×1080 으로 찍는다. CHROME_PATH 로 크롬 위치를 바꿀 수 있다.
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const DIR = path.dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe";
const page = pathToFileURL(path.join(DIR, "card.html")).href;

for (const v of ["a", "b", "c"]) {
  const out = path.join(DIR, `daangn-${v}.png`);
  execFileSync(CHROME, ["--headless=new", "--hide-scrollbars", "--force-device-scale-factor=1", "--window-size=1080,1080", `--screenshot=${out}`, `${page}?v=${v}`], { stdio: "ignore" });
  console.log(out);
}
