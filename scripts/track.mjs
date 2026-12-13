// 유입 측정 결과를 본다(운영자용).
//   npm run track                 최근 7일
//   npm run track -- --days 30    최근 30일
// 광고 주소에는 표시값을 붙인다: https://saju.dolparo.com/?utm_source=instagram&utm_medium=reels&utm_campaign=open&utm_content=v1
// 기록 폴더는 서버와 같은 TRACK_STORE_DIR(.env.local), 신청·입금은 PASS_STORE_DIR 의 주문 기록에서 센다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createTracker, summarize } from "../server/track.js";
import { createPassStore } from "../server/pass/store.js";
import { createOrderStore } from "../server/pass/orders.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

// 서버(server/index.mjs)와 같은 순서: 환경 변수 > .env.local > .env
function envDir(name) {
  if (process.env[name]) return path.resolve(ROOT, process.env[name]);
  for (const file of [".env.local", ".env"]) {
    let text;
    try {
      text = fs.readFileSync(path.join(ROOT, file), "utf8");
    } catch {
      continue;
    }
    const m = text.split(/\r?\n/).map((l) => l.match(new RegExp(`^\\s*${name}\\s*=\\s*(.*?)\\s*$`))).find(Boolean);
    if (m && m[1]) return path.resolve(ROOT, m[1].replace(/^(['"])(.*)\1$/, "$2"));
  }
  return null;
}

const args = process.argv.slice(2);
const at = args.indexOf("--days");
const days = at >= 0 ? Number(args[at + 1]) : 7;
if (!Number.isInteger(days) || days < 1 || days > 366 || args.length > (at >= 0 ? 2 : 0)) {
  console.error("쓰는 법: npm run track [-- --days N]");
  process.exit(1);
}

const trackDir = envDir("TRACK_STORE_DIR");
if (!trackDir) {
  console.error("TRACK_STORE_DIR 이 정해져 있지 않습니다. .env.local 에 TRACK_STORE_DIR=.data/track 을 적고 서버를 다시 켜 주세요.");
  process.exit(1);
}
const records = createTracker(trackDir).read(days);

// 같은 기간(한국 날짜 기준)에 신청한 주문만 센다
const passDir = envDir("PASS_STORE_DIR");
const kstDay = (t) => new Date(t + 9 * 3600 * 1000).toISOString().slice(0, 10);
const from = kstDay(Date.now() - (days - 1) * 86_400_000);
const orders = passDir
  ? createOrderStore(passDir, { passes: createPassStore(passDir) })
      .list()
      .filter((o) => o.createdAt && kstDay(Date.parse(o.createdAt)) >= from)
  : [];

const rows = summarize(records, orders);
const width = (s) => [...String(s)].reduce((n, ch) => n + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0);
const pad = (s, n) => String(s) + " ".repeat(Math.max(0, n - width(s)));
const cols = [
  ["visit", "방문"],
  ["chart", "명식"],
  ["reading", "풀이"],
  ["consult", "상담"],
  ["buy", "안내"],
  ["order", "신청"],
  ["paid", "입금"],
];
const labelWidth = Math.max(30, ...rows.map((r) => width(r.label)));
console.log(`최근 ${days}일 (${from} ~ ${kstDay(Date.now())}, 한국 날짜)`);
console.log(`${pad("source / medium / campaign / content", labelWidth)}  ${cols.map(([, h]) => `  ${h}`).join("  ")}  ${"      매출"}`);
for (const r of rows)
  console.log(`${pad(r.label, labelWidth)}  ${cols.map(([k]) => String(r[k]).padStart(6)).join("  ")}  ${`${r.revenue.toLocaleString("ko-KR")}원`.padStart(10)}`);
if (!rows.length) console.log("기록이 없습니다.");
console.log("\n방문~안내는 탭 하나에서 한 번씩만 센 횟수, 신청·입금·매출은 주문 기록입니다." + (passDir ? "" : " (PASS_STORE_DIR 이 없어 신청·입금은 세지 못했습니다.)"));
