// 한 해 리포트를 실제 모델로 한 번 만들어 내용과 토큰 수를 본다(유료 호출 1회).
//   node scripts/sample-year-report.mjs [양력 YYYY-MM-DD] [HH:MM|모름] [male|female] [리포트 해]
// 결과는 화면에 찍고, .data/samples/ 에 JSON 으로도 남긴다. 저장 폴더(READING_STORE_DIR)는 쓰지 않는다.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { computeChart } from "../src/saju/chart.js";
import { toReadingRequest } from "../src/saju/readingRequest.js";
import { todayKst } from "../src/saju/report.js";
import { createYearReportService, reportYears } from "../server/reading/yearReport.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const env = { ...process.env };
for (const name of [".env", ".env.local"]) {
  let text = "";
  try {
    text = fs.readFileSync(path.join(ROOT, name), "utf8");
  } catch {
    continue;
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && !line.trimStart().startsWith("#")) env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
}
delete env.READING_STORE_DIR;

const [date = "1990-05-15", time = "12:30", gender = "male", yearArg] = process.argv.slice(2);
const [year, month, day] = date.split("-").map(Number);
const [hour, minute] = time === "모름" ? [null, null] : time.split(":").map(Number);
const result = computeChart({ calendar: "solar", year, month, day, hour, minute, gender });
if (!result.ok) {
  console.error(result.error.message);
  process.exit(1);
}
const reportYear = Number(yearArg) || reportYears()[1];
const started = Date.now();
const out = await createYearReportService({ getEnv: () => env })({ chart: toReadingRequest(result.chart, todayKst()), year: reportYear });
const seconds = ((Date.now() - started) / 1000).toFixed(1);
if (out.status !== 200) {
  console.error(`실패 ${out.status} ${out.body.error.code}: ${out.body.error.message} (${seconds}초)`, out.usage ?? "");
  process.exit(1);
}

const { flow, report, model } = out.body;
const p = result.chart.pillars;
console.log(`명식: ${[p.year, p.month, p.day, p.hour].map((x) => (x ? x.stem + x.branch : "미상")).join(" ")}`);
console.log(`\n[${flow.year}년 ${flow.stem}${flow.branch}] ${report.overview.headline}\n${report.overview.text}\n  근거: ${report.overview.basis}`);
for (const m of report.months) {
  const f = flow.months[m.index - 1];
  console.log(`\n${m.index}. ${f.from.slice(5)}~${f.until.slice(5)} ${f.stem}${f.branch}월 [${m.tone}] ${m.headline}\n${m.text}\n  근거: ${m.basis}${m.sourceIds.length ? `\n  출처: ${m.sourceIds.join(", ")}` : ""}`);
}
if (report.uncertainty.length) console.log(`\n유의: ${report.uncertainty.join(" / ")}`);
console.log(`\n인용한 대목: ${report.sources.map((s) => `${s.work} ${s.section}`).join(", ") || "없음"}`);
console.log(`\n${model} · ${seconds}초 · 입력 ${out.usage.input} 토큰 · 출력 ${out.usage.output} 토큰`);

const dir = path.join(ROOT, ".data", "samples");
fs.mkdirSync(dir, { recursive: true });
const file = path.join(dir, `year-report-${date}-${reportYear}.json`);
fs.writeFileSync(file, JSON.stringify({ model, seconds: Number(seconds), usage: out.usage, flow, report }, null, 1), "utf8");
console.log(`저장: ${file}`);
