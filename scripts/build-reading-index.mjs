// 자료 팩(saju-kit)의 한문 원전에서 풀이에 쓸 구절만 골라 색인을 만든다.
//   node scripts/build-reading-index.mjs <saju-kit 폴더 경로>
// 결과: server/reading/passages.js (자동 생성 파일, 직접 고치지 않는다)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const kitDir = process.argv[2];
if (!kitDir) {
  console.error("사용법: node scripts/build-reading-index.mjs <saju-kit 폴더 경로>");
  process.exit(1);
}

const MAX_CHARS = 520;
const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"];
const STEM_ELEMENT = { 甲: "木", 乙: "木", 丙: "火", 丁: "火", 戊: "土", 己: "土", 庚: "金", 辛: "金", 壬: "水", 癸: "水" };
const SEASONS = ["春", "夏", "秋", "冬"];
const ELEMENTS = ["木", "火", "土", "金", "水"];

const catalog = JSON.parse(fs.readFileSync(path.join(kitDir, "reference", "catalog.json"), "utf8"));
const readLines = (file) =>
  fs.readFileSync(path.join(kitDir, "reference", file), "utf8").split(/\r?\n/).map((l) => l.trim());
const meta = (sourceId) => {
  const entry = catalog.find((c) => c.sourceId === sourceId);
  return { work: entry.title, url: entry.url, revision: entry.revision, license: entry.license, attribution: entry.attribution };
};
const clip = (text) => (text.length > MAX_CHARS ? text.slice(0, MAX_CHARS) + "…" : text);
// 예시 명조(时日月年 표)와 짧은 머리글은 구절에서 뺀다
const isProse = (line) => line.length > 14 && !line.startsWith("时日月年");

const passages = [];

// 1) 적천수 천간론: 일간별 한 구절(원문 구결 + 첫 주석)
{
  const lines = readLines("ditiansui.txt");
  const start = lines.indexOf("天干論");
  const end = lines.indexOf("地支論");
  for (const stem of STEMS) {
    const heading = stem + STEM_ELEMENT[stem];
    const at = lines.findIndex((l, i) => i > start && i < end && l === heading);
    if (at < 0) throw new Error(`적천수 천간론에서 ${heading} 항목을 찾지 못했습니다`);
    const body = [];
    for (let i = at + 1; i < end && body.length < 2; i++) {
      if (STEMS.some((s) => lines[i] === s + STEM_ELEMENT[s])) break;
      if (lines[i]) body.push(lines[i]);
    }
    passages.push({
      sourceId: `ditiansui:tiangan:${stem}`,
      ...meta("ditiansui"),
      section: `天干論 · ${heading}`,
      match: { dayStem: stem },
      text: clip(body.join("\n")),
    });
  }
}

// 2) 궁통보감 오행 총론: 일간의 오행 × 태어난 계절
// 3) 궁통보감 일간별 계절론(三春甲木 …): 일간 × 태어난 계절
{
  const lines = readLines("qiongtong.txt");
  for (const element of ELEMENTS) {
    const at = lines.indexOf(`论${element}`);
    const body = [];
    if (at >= 0) {
      for (let i = at + 1; i < lines.length && !(lines[i].length <= 6 && lines[i].startsWith("论")); i++) {
        if (isProse(lines[i])) body.push(lines[i]);
      }
    } else {
      // 전사본에 제목 줄만 빠진 총론이 있다(论金). 본문은 양간 머리글(论庚金) 바로 앞에 이어져 있다.
      const yang = STEMS.find((s) => STEM_ELEMENT[s] === element);
      const next = lines.indexOf(`论${yang}${element}`);
      for (let i = next - 1; i >= 0 && isProse(lines[i]); i--) body.unshift(lines[i]);
      if (body.length === 0) {
        console.warn(`건너뜀: 궁통보감에 论${element} 항목이 없습니다`);
        continue;
      }
    }
    const seasonWord = { 春: ["生于春", "春月", "春"], 夏: ["夏月", "生于夏", "夏"], 秋: ["秋月", "生于秋", "秋"], 冬: ["冬月", "生于冬", "冬"] };
    for (const season of SEASONS) {
      const para = body.find((p) => seasonWord[season].some((w) => p.slice(0, 8).includes(w)));
      if (!para) {
        console.warn(`건너뜀: 궁통보감 论${element}에 ${season} 단락이 없습니다`);
        continue;
      }
      passages.push({
        sourceId: `qiongtong:wuxing:${element}:${season}`,
        ...meta("qiongtong"),
        section: `论${element} · ${season}`,
        match: { dayElement: element, season },
        text: clip(para),
      });
    }
  }
  for (const stem of STEMS) {
    for (const season of SEASONS) {
      const heading = `三${season}${stem}${STEM_ELEMENT[stem]}`;
      const at = lines.indexOf(heading);
      if (at < 0) throw new Error(`궁통보감에서 ${heading} 항목을 찾지 못했습니다`);
      const body = [];
      let size = 0;
      for (let i = at + 1; i < lines.length; i++) {
        // 다음 머리글(三夏甲木, 论乙木 …)을 만나면 끝. 본문도 같은 글자로 시작할 수 있어 길이로 구분한다.
        if (lines[i].length <= 6 && (/^三[春夏秋冬]/.test(lines[i]) || lines[i].startsWith("论"))) break;
        if (!isProse(lines[i])) continue;
        body.push(lines[i]);
        size += lines[i].length;
        if (size >= MAX_CHARS) break;
      }
      if (body.length === 0) throw new Error(`궁통보감 ${heading}의 본문이 비어 있습니다`);
      passages.push({
        sourceId: `qiongtong:${stem}:${season}`,
        ...meta("qiongtong"),
        section: heading,
        match: { dayStem: stem, season },
        text: clip(body.join("\n")),
      });
    }
  }
  // 달마다의 조후(正月甲木 …). 월지 寅=正月 … 丑=十二月
  const MONTHS = [["正月", "寅"], ["二月", "卯"], ["三月", "辰"], ["四月", "巳"], ["五月", "午"], ["六月", "未"],
    ["七月", "申"], ["八月", "酉"], ["九月", "戌"], ["十月", "亥"], ["十一月", "子"], ["十二月", "丑"]];
  const isMonthLine = (l) => /^(正|十[一二]?|[二三四五六七八九])月[甲乙丙丁戊己庚辛壬癸]/.test(l);
  for (const stem of STEMS) {
    for (const [monthName, branch] of MONTHS) {
      const at = lines.findIndex((l) => l.startsWith(monthName + stem));
      if (at < 0) {
        console.warn(`건너뜀: 궁통보감에 ${monthName}${stem}${STEM_ELEMENT[stem]} 단락이 없습니다`);
        continue;
      }
      const body = [lines[at]];
      let size = lines[at].length;
      for (let i = at + 1; i < lines.length && size < MAX_CHARS; i++) {
        if (isMonthLine(lines[i])) break;
        if (lines[i].length <= 6 && (/^三[春夏秋冬]/.test(lines[i]) || lines[i].startsWith("论"))) break;
        if (!isProse(lines[i])) continue;
        body.push(lines[i]);
        size += lines[i].length;
      }
      passages.push({
        sourceId: `qiongtong:${stem}:${branch}月`,
        ...meta("qiongtong"),
        section: `${monthName}${stem}${STEM_ELEMENT[stem]}`,
        match: { dayStem: stem, monthBranch: branch },
        text: clip(body.join("\n")),
      });
    }
  }
}

const out = `// 자동 생성 파일 — scripts/build-reading-index.mjs 로 다시 만든다. 직접 고치지 않는다.
// 원문은 중국어 위키문헌 전사본에서 추출했다(CC BY-SA 4.0). 출처·판본은 각 항목과 ATTRIBUTION.md 참고.
export const PASSAGES = ${JSON.stringify(passages, null, 2)};
`;
fs.writeFileSync(path.join(here, "..", "server", "reading", "passages.js"), out, "utf8");
console.log(`구절 ${passages.length}개를 server/reading/passages.js 에 썼습니다.`);
